"""Dataset version publishing service powered by plugin ExporterRegistry."""

from __future__ import annotations

import io
import json
import random
import shutil
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

from PIL import Image

from ...core.config import Config
from ...exporters import EXPORTER_REGISTRY, ExportContext
from ...repositories.flywheel_repository import FlywheelRepository
from ..interfaces.repository import IProjectRepository, ISampleRepository, IVersionRepository
from ..models.presets import DEFAULT_DRIVING_CLASSES
from ..models.project import Project
from ..models.sample import Sample


def _stratified_split(
    samples: list[Sample],
    num_classes: int,
    train_ratio: float,
    val_ratio: float,
    test_ratio: float,
) -> dict[str, list[Sample]]:
    groups: dict[int, list[Sample]] = {i: [] for i in range(max(num_classes, 1))}
    for sample in samples:
        cat = sample.label_data.bboxes[0].category if sample.label_data.bboxes else 0
        groups[cat if 0 <= cat < len(groups) else 0].append(sample)

    splits: dict[str, list[Sample]] = {"train": [], "val": [], "test": []}
    for bucket in groups.values():
        random.shuffle(bucket)
        n = len(bucket)
        if n == 0:
            continue
        n_train = int(round(n * train_ratio))
        n_val = int(round(n * val_ratio))
        if n_train + n_val > n:
            if n_val > 0:
                n_val = n - n_train
            else:
                n_train = n
        if test_ratio <= 0:
            n_test = 0
            if n_train + n_val < n:
                n_train = n - n_val
        else:
            n_test = n - n_train - n_val

        splits["train"].extend(bucket[:n_train])
        splits["val"].extend(bucket[n_train : n_train + n_val])
        splits["test"].extend(bucket[n_train + n_val : n_train + n_val + n_test])
    return splits


class VersionService:
    def __init__(
        self,
        version_repo: IVersionRepository,
        sample_repo: ISampleRepository,
        project_repo: IProjectRepository,
        storage: Any,
    ) -> None:
        self.version_repo = version_repo
        self.sample_repo = sample_repo
        self.project_repo = project_repo
        self.storage = storage

    @staticmethod
    def list_formats() -> list[dict[str, str]]:
        return EXPORTER_REGISTRY.describe_all()

    def list_versions(self, project_id: int | None = None) -> list[dict[str, Any]]:
        return self.version_repo.list_versions(project_id)

    def delete_version(self, version_id: int) -> dict[str, str]:
        version = self.version_repo.get_version(version_id)
        if not version:
            raise ValueError("Version not found")
        path_str = version.get("path") or ""
        export_path = Path(path_str)
        if len(path_str) > 5 and export_path.exists() and export_path.is_dir():
            shutil.rmtree(export_path, ignore_errors=True)
        self.version_repo.delete_version(version_id)
        return {"status": "deleted"}

    def _export_image(
        self,
        sample: Sample,
        dest_img: Path,
        resize_w: int | None,
        resize_h: int | None,
    ) -> tuple[int, int] | None:
        img_path = sample.image_path
        raw_bytes: bytes | None = None
        src_path: Path | None = None

        if img_path and (img_path.startswith("minio://") or not Path(img_path).exists()):
            resolved = self.storage.resolve_file_path(sample.filename, img_path)
            if isinstance(resolved, bytes):
                raw_bytes = resolved
            elif isinstance(resolved, Path):
                src_path = resolved
            else:
                return None
        elif img_path:
            src_path = Path(img_path)

        if raw_bytes is not None:
            img = Image.open(io.BytesIO(raw_bytes))
            if resize_w and resize_h:
                img = img.resize((resize_w, resize_h), Image.Resampling.LANCZOS)
            img.save(dest_img, quality=95)
            return img.size

        if src_path is None or not src_path.exists():
            return None

        if resize_w and resize_h:
            img = Image.open(src_path).resize((resize_w, resize_h), Image.Resampling.LANCZOS)
            img.save(dest_img, quality=95)
            return img.size

        shutil.copy2(src_path, dest_img)
        try:
            with Image.open(dest_img) as img:
                return img.size
        except Exception:
            return (0, 0)

    def publish_version(
        self,
        name: str,
        description: str,
        project_id: int,
        train_ratio: float = 0.8,
        val_ratio: float = 0.1,
        test_ratio: float = 0.1,
        resize_width: int | None = None,
        resize_height: int | None = None,
        export_format: str = "yolo_e2e",
    ) -> dict[str, Any]:
        all_samples = self.sample_repo.get_all_samples(
            limit=1_000_000, is_labeled=True, project_id=project_id
        )
        if not all_samples:
            raise ValueError("No labeled samples found for this project")

        project = self.project_repo.get_project(project_id) or Project(name=f"project_{project_id}")
        classes = project.classes or list(DEFAULT_DRIVING_CLASSES)

        exporter = EXPORTER_REGISTRY.create(export_format)
        version_dir = Config.EXPORT_DIR / f"project_{project_id}" / name
        version_dir.mkdir(parents=True, exist_ok=True)
        exporter.prepare_dirs(version_dir)

        fw_meta: dict[str, dict[str, Any]] = {}
        db_path = getattr(self.sample_repo, "db_path", None)
        if isinstance(db_path, str) and db_path:
            try:
                fw_meta = FlywheelRepository(db_path).get_export_metadata_map(project_id)
            except Exception:
                fw_meta = {}

        # Pin Frozen Gold Validation samples strictly into `val/` (zero train leakage)
        gold_val = [s for s in all_samples if fw_meta.get(s.filename, {}).get("is_gold_val")]
        flexible = [s for s in all_samples if not fw_meta.get(s.filename, {}).get("is_gold_val")]
        if gold_val and flexible:
            rem_val = max(0.0, val_ratio - len(gold_val) / max(len(all_samples), 1))
            rem_total = max(train_ratio + rem_val + test_ratio, 1e-6)
            splits = _stratified_split(
                flexible,
                len(classes),
                train_ratio / rem_total,
                rem_val / rem_total,
                test_ratio / rem_total,
            )
            splits["val"].extend(gold_val)
        elif gold_val:
            splits = {"train": [], "val": gold_val, "test": []}
        else:
            splits = _stratified_split(all_samples, len(classes), train_ratio, val_ratio, test_ratio)

        ctx = ExportContext(version_dir=version_dir, project=project, classes=classes, splits=splits)

        try:
            version_id = self.version_repo.create_version(
                name, description, project_id, str(version_dir), export_format
            )
        except TypeError:
            version_id = self.version_repo.create_version(name, description, project_id, str(version_dir))

        tasks = [(split, s) for split, items in splits.items() for s in items]

        def _process(item: tuple[str, Sample]) -> bool:
            split, sample = item
            dest_img = version_dir / split / "images" / sample.filename
            size = self._export_image(sample, dest_img, resize_width, resize_height)
            if size is None:
                return False
            exporter.write_sample_label(ctx, split, sample, size)
            self.version_repo.add_item_to_version(
                version_id, sample.filename, sample.label_data.to_json_str(), split
            )
            return True

        with ThreadPoolExecutor(max_workers=8) as pool:
            total_count = sum(1 for ok in pool.map(_process, tasks) if ok)

        meta = exporter.finalize(ctx)

        # Write training sample weights & flywheel audit manifest for v3+ WeightedRandomSampler
        weights_out: dict[str, float] = {}
        manifest_samples: dict[str, dict[str, Any]] = {}
        for split_name, items in splits.items():
            for sample in items:
                info = fw_meta.get(sample.filename) or {}
                w = float(info.get("weight", 1.0))
                if split_name == "train":
                    weights_out[sample.filename] = w
                if info:
                    manifest_samples[sample.filename] = {"split": split_name, **info}

        if weights_out:
            (version_dir / "sample_weights.json").write_text(
                json.dumps(weights_out, indent=2), encoding="utf-8"
            )
        if manifest_samples:
            (version_dir / "flywheel_manifest.json").write_text(
                json.dumps(
                    {
                        "gold_val_locked": len(gold_val),
                        "dagger_count": sum(1 for v in manifest_samples.values() if v.get("is_dagger")),
                        "pseudo_count": sum(1 for v in manifest_samples.values() if v.get("is_pseudo")),
                        "weighted_train_count": sum(1 for w in weights_out.values() if w > 1.05),
                        "samples": manifest_samples,
                    },
                    indent=2,
                ),
                encoding="utf-8",
            )

        self.version_repo.update_sample_count(version_id, total_count)
        return {
            "status": "published",
            "version_id": version_id,
            "path": str(version_dir),
            "export_format": export_format,
            "sample_count": total_count,
            "gold_val_locked": len(gold_val),
            **meta,
        }

    def create_zip(self, version_id: int) -> str:
        version = self.version_repo.get_version(version_id)
        if not version:
            raise ValueError("Version not found")
        version_dir = Path(version["path"])
        if not version_dir.exists():
            raise FileNotFoundError(f"Version directory {version_dir} not found")
        zip_path = version_dir.parent / f"{version['name']}.zip"
        shutil.make_archive(str(version_dir), "zip", version_dir)
        return str(zip_path)
