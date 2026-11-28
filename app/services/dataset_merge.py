"""Dataset merge service: merge zip archives into a project with (image, command) dedup & 33-pt B-Splines."""

from __future__ import annotations

import argparse
import json
import sqlite3
from collections import defaultdict
from pathlib import Path
from typing import Any

from ..core.config import Config
from ..core.storage.storage_provider import MinioStorageProvider, StorageProvider
from ..domain.models.label import BBox, LabelData, Waypoint
from ..domain.models.sample import Sample
from ..repositories.project_repository import ProjectRepository
from ..repositories.sample_repository import SampleRepository
from ..utils.dataset_dedup import (
    IMAGE_EXTENSIONS,
    MergeCandidate,
    compute_image_signature,
    deduplicate_candidates,
    extract_zip_candidates,
    is_zebra_crosswalk_box,
    normalize_trajectory,
    safe_sample_name,
)

__all__ = ["DatasetMergeService", "is_zebra_crosswalk_box"]


class DatasetMergeService:
    """Merge zip archives into an existing project with strict (image, command) dedup & 33-pt B-Splines."""

    def __init__(
        self,
        sample_repo: SampleRepository,
        project_repo: ProjectRepository,
        storage: StorageProvider,
    ):
        self.sample_repo = sample_repo
        self.project_repo = project_repo
        self.storage = storage

    def _read_existing_bytes(self, sample: Sample) -> bytes | None:
        uri = sample.image_path or ""
        cands = [uri.split("/", 3)[-1]] if uri.startswith("minio://") else []
        cands.append(sample.filename)
        for obj in cands:
            try:
                data = self.storage.get_object(obj)  # type: ignore[attr-defined]
                if data:
                    return data
            except Exception:
                pass
        if uri and Path(uri).exists():
            return Path(uri).read_bytes()
        return None

    def _load_existing_candidates(self, project_id: int) -> list[MergeCandidate]:
        out: list[MergeCandidate] = []
        with sqlite3.connect(self.sample_repo.db_path) as conn:
            conn.row_factory = sqlite3.Row
            rows = conn.execute(
                "SELECT image_name, image_path, project_id, data, is_labeled FROM samples WHERE project_id = ?",
                (project_id,),
            ).fetchall()
        for r in rows:
            sample = Sample.from_row(dict(r))
            raw = self._read_existing_bytes(sample)
            pix_sha, vec32, w, h = (
                compute_image_signature(raw)
                if raw is not None
                else (f"MISSING:{sample.filename}", None, 0, 0)
            )
            ld = sample.label_data.to_dict()
            out.append(
                MergeCandidate(
                    source=f"DB:project_{project_id}",
                    filename=sample.filename,
                    command=int(sample.label_data.command),
                    bboxes=ld.get("bboxes") or [],
                    waypoints=ld.get("waypoints") or [],
                    control_points=ld.get("control_points") or [],
                    raw_bytes=raw,
                    existing_image_path=sample.image_path,
                    is_existing=True,
                    is_labeled=sample.is_labeled,
                    extra_label_data={
                        k: ld[k]
                        for k in (
                            "trajectory_3d",
                            "camera_calibration",
                            "polylines",
                            "polygons",
                            "scene_attributes",
                        )
                        if k in ld
                    },
                    pixel_sha=pix_sha,
                    vec32=vec32,
                    width=w,
                    height=h,
                )
            )
        return out

    def merge_zips_into_project(
        self,
        project_id: int,
        zip_specs: list[tuple[Path, bool]],
        num_waypoints: int = 33,
        l1_threshold: float = 0.25,
    ) -> dict[str, Any]:
        """Merge `(zip_path, filter_zebra_stopline)` specs into `project_id`."""
        project = self.project_repo.get_project(project_id)
        if not project:
            raise ValueError(f"Project {project_id} not found")

        stopline_cls_id = next(
            (i for i, c in enumerate(project.classes) if c.strip().lower() == "stop-line"), None
        )
        existing_cands = self._load_existing_candidates(project_id)
        all_cands: list[MergeCandidate] = list(existing_cands)
        per_source_raw: dict[str, int] = {f"DB:{project.name}": len(existing_cands)}
        total_dropped_zebra = 0

        for zip_path, filter_zebra in zip_specs:
            cands, dropped_z = extract_zip_candidates(
                zip_path,
                zip_path.name,
                project.classes,
                filter_zebra_stopline_class=stopline_cls_id if filter_zebra else None,
            )
            per_source_raw[zip_path.name] = len(cands)
            total_dropped_zebra += dropped_z
            all_cands.extend(cands)

        winners, dropped_existing = deduplicate_candidates(all_cands, l1_threshold=l1_threshold)

        with sqlite3.connect(self.sample_repo.db_path) as conn:
            used_names = {r[0] for r in conn.execute("SELECT image_name FROM samples").fetchall()}

        sha_to_uri: dict[str, str] = {}
        for w in winners:
            if w.is_existing and w.existing_image_path:
                sha_to_uri.setdefault(w.pixel_sha, w.existing_image_path)

        deleted_internal_dups = 0
        for loser in dropped_existing:
            self.sample_repo.delete_sample(loser.filename)
            used_names.discard(loser.filename)
            deleted_internal_dups += 1

        added_count = updated_existing = flipped_count = uploaded_blobs = 0
        for w in winners:
            new_wps, new_cps, flipped = normalize_trajectory(
                w.waypoints, w.control_points, num_waypoints=num_waypoints
            )
            if flipped:
                flipped_count += 1

            label_data = LabelData(
                command=w.command,
                bboxes=[BBox(**b) if isinstance(b, dict) else b for b in w.bboxes],
                waypoints=[Waypoint(**p) for p in new_wps],
                control_points=[Waypoint(**p) for p in new_cps],
                **w.extra_label_data,
            )
            is_labeled = bool(w.is_labeled or label_data.has_annotations())

            if w.is_existing:
                if (
                    flipped
                    or len(w.waypoints) != len(new_wps)
                    or len(w.control_points) != len(new_cps)
                ):
                    self.sample_repo.save_label(
                        Sample(
                            filename=w.filename,
                            image_path=w.existing_image_path or "",
                            project_id=project_id,
                            label_data=label_data,
                            is_labeled=is_labeled,
                        )
                    )
                    updated_existing += 1
                continue

            uri = sha_to_uri.get(w.pixel_sha)
            if uri is None:
                if w.raw_bytes is None:
                    raise ValueError(f"Missing image bytes for new sample {w.filename}")
                ext = Path(w.filename).suffix.lower()
                ext = ext if ext in IMAGE_EXTENSIONS else ".jpg"
                uri = self.storage.save_file(w.raw_bytes, f"img_{w.pixel_sha[:16]}{ext}")
                sha_to_uri[w.pixel_sha] = uri
                uploaded_blobs += 1

            new_name = safe_sample_name(w.pixel_sha, w.command, w.filename, used_names)
            used_names.add(new_name)
            self.sample_repo.add_sample(
                Sample(
                    filename=new_name,
                    image_path=uri,
                    project_id=project_id,
                    label_data=label_data,
                    is_labeled=is_labeled,
                )
            )
            added_count += 1

        img_cmds: dict[str, set[int]] = defaultdict(set)
        for w in winners:
            img_cmds[w.pixel_sha].add(w.command)

        return {
            "project_id": project_id,
            "project_name": project.name,
            "per_source_raw": per_source_raw,
            "total_raw_candidates": len(all_cands),
            "final_unique_samples": len(winners),
            "unique_images": len(img_cmds),
            "multi_command_images": sum(1 for cmds in img_cmds.values() if len(cmds) > 1),
            "multi_command_samples": sum(len(cmds) for cmds in img_cmds.values() if len(cmds) > 1),
            "duplicates_removed_total": len(all_cands) - len(winners),
            "internal_db_duplicates_deleted": deleted_internal_dups,
            "new_samples_added": added_count,
            "existing_samples_updated": updated_existing,
            "uploaded_unique_blobs": uploaded_blobs,
            "reversed_trajectories_fixed": flipped_count,
            "zebra_stopline_boxes_dropped": total_dropped_zebra,
            "num_waypoints": num_waypoints,
        }


def _main() -> None:
    parser = argparse.ArgumentParser(description="Merge YOLO-E2E zip datasets with (image, command) dedup.")
    parser.add_argument("--project-id", type=int, required=True)
    parser.add_argument("--zip", dest="zips", action="append", default=[])
    parser.add_argument("--zip-filter-zebra", dest="zebra_zips", action="append", default=[])
    parser.add_argument("--num-waypoints", type=int, default=33)
    parser.add_argument("--l1-threshold", type=float, default=0.25)
    args = parser.parse_args()

    specs = [(Path(p), False) for p in args.zips] + [(Path(p), True) for p in args.zebra_zips]
    svc = DatasetMergeService(
        SampleRepository(Config.DB_PATH),
        ProjectRepository(Config.DB_PATH),
        MinioStorageProvider(
            endpoint=Config.MINIO_ENDPOINT,
            access_key=Config.MINIO_ACCESS_KEY,
            secret_key=Config.MINIO_SECRET_KEY,
            bucket_name=Config.MINIO_BUCKET_NAME,
            secure=Config.MINIO_SECURE,
        ),
    )
    report = svc.merge_zips_into_project(
        project_id=args.project_id,
        zip_specs=specs,
        num_waypoints=args.num_waypoints,
        l1_threshold=args.l1_threshold,
    )
    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    _main()
