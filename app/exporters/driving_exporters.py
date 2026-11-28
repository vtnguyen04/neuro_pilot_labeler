"""Self-driving native exporters (NeuroPilot E2E JSONL, COCO JSON, Lane CULane)."""

from __future__ import annotations

import json
import threading
from pathlib import Path
from typing import Any

import numpy as np
import yaml

from ..domain.models.sample import Sample
from ..services.hindsight_odometry import OPENPILOT_T_IDXS
from .base import EXPORTER_REGISTRY, DatasetExporter, ExportContext


@EXPORTER_REGISTRY.register("neuropilot_e2e")
class NeuroPilotE2EExporter(DatasetExporter):
    """Full self-driving bundle preserving boxes, lanes, polygons, path, command & scene."""

    display_name = "NeuroPilot Self-Driving E2E (JSONL)"
    description = "Full multi-task JSONL: objects + CIPO/track, lanes, polygons, path, scene."

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._records: dict[str, list[dict[str, Any]]] = {"train": [], "val": [], "test": []}

    def write_sample_label(
        self, ctx: ExportContext, split: str, sample: Sample, img_size: tuple[int, int]
    ) -> None:
        width, height = img_size
        record = {
            "filename": sample.filename,
            "image": f"{split}/images/{sample.filename}",
            "width": width,
            "height": height,
            **sample.label_data.to_dict(),
        }
        out_json = ctx.version_dir / split / "labels" / Path(sample.filename).with_suffix(".json").name
        out_json.write_text(json.dumps(record, indent=2), encoding="utf-8")
        with self._lock:
            self._records[split].append(record)

    def finalize(self, ctx: ExportContext) -> dict[str, Any]:
        for split, rows in self._records.items():
            if rows:
                jsonl_path = ctx.version_dir / f"{split}.jsonl"
                jsonl_path.write_text(
                    "\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8"
                )
        manifest = {
            "format": "neuropilot_e2e",
            "project": ctx.project.name,
            "preset": ctx.project.preset,
            "modes": ctx.project.modes,
            "classes": ctx.classes,
            "commands": ctx.project.commands,
            "lane_types": ctx.project.lane_types,
            "polygon_classes": ctx.project.polygon_classes,
            "splits": {k: len(v) for k, v in self._records.items()},
        }
        manifest_path = ctx.version_dir / "manifest.yaml"
        manifest_path.write_text(yaml.safe_dump(manifest, sort_keys=False), encoding="utf-8")
        return {"manifest": str(manifest_path)}


@EXPORTER_REGISTRY.register("coco_json")
class CocoJsonExporter(DatasetExporter):
    """Standard COCO JSON export supporting both 2D boxes and polygon segmentations."""

    display_name = "COCO JSON (Det + Seg)"
    description = "Standard COCO `annotations/instances_{split}.json` with attributes."

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._split_items: dict[str, list[tuple[Sample, tuple[int, int]]]] = {
            "train": [],
            "val": [],
            "test": [],
        }

    def prepare_dirs(self, version_dir: Path) -> None:
        super().prepare_dirs(version_dir)
        (version_dir / "annotations").mkdir(parents=True, exist_ok=True)

    def write_sample_label(
        self, ctx: ExportContext, split: str, sample: Sample, img_size: tuple[int, int]
    ) -> None:
        with self._lock:
            self._split_items[split].append((sample, img_size))

    def finalize(self, ctx: ExportContext) -> dict[str, Any]:
        categories = [{"id": idx, "name": name, "supercategory": "object"} for idx, name in enumerate(ctx.classes)]
        poly_offset = len(categories)
        for p_idx, p_name in enumerate(ctx.project.polygon_classes):
            categories.append({"id": poly_offset + p_idx, "name": p_name, "supercategory": "region"})
        written: list[str] = []
        for split, entries in self._split_items.items():
            if not entries:
                continue
            images: list[dict[str, Any]] = []
            annotations: list[dict[str, Any]] = []
            ann_id = 1
            for img_id, (sample, (w, h)) in enumerate(entries, start=1):
                images.append(
                    {"id": img_id, "file_name": sample.filename, "width": w, "height": h}
                )
                for box in sample.label_data.bboxes:
                    bw, bh = box.w * w, box.h * h
                    bx, by = (box.cx - box.w / 2.0) * w, (box.cy - box.h / 2.0) * h
                    annotations.append(
                        {
                            "id": ann_id,
                            "image_id": img_id,
                            "category_id": box.category,
                            "bbox": [round(bx, 2), round(by, 2), round(bw, 2), round(bh, 2)],
                            "area": round(bw * bh, 2),
                            "iscrowd": 0,
                            "attributes": {
                                "track_id": box.track_id,
                                "is_cipo": box.is_cipo,
                                "occluded": box.occluded,
                                "truncated": box.truncated,
                                **box.attributes,
                            },
                        }
                    )
                    ann_id += 1
                for poly in sample.label_data.polygons:
                    if len(poly.points) < 3:
                        continue
                    xs = [p.x * w for p in poly.points]
                    ys = [p.y * h for p in poly.points]
                    flat = [round(coord, 2) for x, y in zip(xs, ys) for coord in (x, y)]
                    min_x, max_x = min(xs), max(xs)
                    min_y, max_y = min(ys), max(ys)
                    area = 0.5 * abs(
                        sum(
                            xs[i] * ys[(i + 1) % len(xs)] - xs[(i + 1) % len(xs)] * ys[i]
                            for i in range(len(xs))
                        )
                    )
                    annotations.append(
                        {
                            "id": ann_id,
                            "image_id": img_id,
                            "category_id": poly_offset + poly.category,
                            "segmentation": [flat],
                            "bbox": [
                                round(min_x, 2),
                                round(min_y, 2),
                                round(max_x - min_x, 2),
                                round(max_y - min_y, 2),
                            ],
                            "area": round(area, 2),
                            "iscrowd": 0,
                            "attributes": {"label": poly.label},
                        }
                    )
                    ann_id += 1
            out_file = ctx.version_dir / "annotations" / f"instances_{split}.json"
            out_file.write_text(
                json.dumps({"images": images, "annotations": annotations, "categories": categories}),
                encoding="utf-8",
            )
            written.append(str(out_file))
        return {"annotations": written}


@EXPORTER_REGISTRY.register("lane_culane")
class LaneCulaneExporter(DatasetExporter):
    """CULane / AutoSteer2 polyline lane format (`.lines.txt` + `lanes.json`)."""

    display_name = "Lane Polyline (CULane / AutoSteer2)"
    description = "Pixel-space lane polylines (`.lines.txt`) + lane-type JSON metadata."

    def write_sample_label(
        self, ctx: ExportContext, split: str, sample: Sample, img_size: tuple[int, int]
    ) -> None:
        w, h = img_size
        lines: list[str] = []
        meta_lanes: list[dict[str, Any]] = []
        for poly in sample.label_data.polylines:
            if len(poly.points) < 2:
                continue
            pts_px = [[round(p.x * w, 2), round(p.y * h, 2)] for p in poly.points]
            lines.append(" ".join(f"{x} {y}" for x, y in pts_px))
            meta_lanes.append(
                {"id": poly.id, "lane_type": poly.lane_type, "style": poly.style, "points": pts_px}
            )
        stem = Path(sample.filename).stem
        lbl_dir = ctx.version_dir / split / "labels"
        (lbl_dir / f"{stem}.lines.txt").write_text("\n".join(lines), encoding="utf-8")
        (lbl_dir / f"{stem}.lanes.json").write_text(
            json.dumps({"filename": sample.filename, "width": w, "height": h, "lanes": meta_lanes}),
            encoding="utf-8",
        )

    def finalize(self, ctx: ExportContext) -> dict[str, Any]:
        meta_path = ctx.version_dir / "lane_taxonomy.yaml"
        meta_path.write_text(
            yaml.safe_dump({"lane_types": ctx.project.lane_types}, sort_keys=False),
            encoding="utf-8",
        )
        return {"manifest": str(meta_path)}


@EXPORTER_REGISTRY.register("openpilot_plan")
class OpenpilotPlanExporter(DatasetExporter):
    """Openpilot 33-step 3D hindsight plan dataset (`{split}_plans.npz` + `{split}.jsonl`)."""

    display_name = "Openpilot 3D Plan (NPZ + JSONL)"
    description = "33-step NED 3D trajectory tensors `[N,33,7]`, camera calib & desires for E2E training."

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._splits: dict[str, list[dict[str, Any]]] = {"train": [], "val": [], "test": []}

    def write_sample_label(
        self, ctx: ExportContext, split: str, sample: Sample, img_size: tuple[int, int]
    ) -> None:
        w, h = img_size
        ld = sample.label_data
        plan_mat = np.zeros((33, 7), dtype=np.float32)
        for idx, pt in enumerate(ld.trajectory_3d[:33]):
            plan_mat[idx] = [pt.x, pt.y, pt.z, pt.vx, pt.vy, pt.yaw, pt.yaw_rate]
        record = {
            "filename": sample.filename,
            "image": f"{split}/images/{sample.filename}",
            "width": w,
            "height": h,
            "command": ld.command,
            "ego_speed_kmh": ld.scene_attributes.ego_speed_kmh,
            "curvature": ld.scene_attributes.curvature,
            "camera_calibration": ld.camera_calibration.model_dump() if ld.camera_calibration else None,
            "waypoints_2d": [p.model_dump() for p in ld.waypoints],
            "has_plan_3d": len(ld.trajectory_3d) > 0,
            "_plan_mat": plan_mat,
        }
        with self._lock:
            self._splits[split].append(record)

    def finalize(self, ctx: ExportContext) -> dict[str, Any]:
        exported_npz: list[str] = []
        t_idxs = np.asarray(OPENPILOT_T_IDXS, dtype=np.float32)
        for split, rows in self._splits.items():
            if not rows:
                continue
            plans = np.stack([r.pop("_plan_mat") for r in rows], axis=0)
            desires = np.asarray([r["command"] for r in rows], dtype=np.int64)
            speeds = np.asarray(
                [(r["ego_speed_kmh"] or 0.0) / 3.6 for r in rows], dtype=np.float32
            )
            curvatures = np.asarray([r["curvature"] or 0.0 for r in rows], dtype=np.float32)
            filenames = np.asarray([r["filename"] for r in rows])

            npz_path = ctx.version_dir / f"{split}_plans.npz"
            np.savez_compressed(
                npz_path,
                plan_3d=plans,
                t_idxs=t_idxs,
                desire=desires,
                ego_speed_mps=speeds,
                curvature=curvatures,
                filenames=filenames,
            )
            exported_npz.append(str(npz_path))
            (ctx.version_dir / f"{split}.jsonl").write_text(
                "\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8"
            )

        manifest = {
            "format": "openpilot_plan",
            "coordinate_frame": "NED (+X forward, +Y right, +Z down)",
            "plan_3d_columns": ["x", "y", "z", "vx", "vy", "yaw", "yaw_rate"],
            "t_idxs_seconds": list(OPENPILOT_T_IDXS),
            "splits": {k: len(v) for k, v in self._splits.items()},
        }
        manifest_path = ctx.version_dir / "manifest.yaml"
        manifest_path.write_text(yaml.safe_dump(manifest, sort_keys=False), encoding="utf-8")
        return {"manifest": str(manifest_path), "npz_files": exported_npz}
