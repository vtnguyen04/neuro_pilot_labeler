"""YOLO-family dataset exporters (E2E legacy, Detection, and Polygon Segmentation)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml

from ..domain.models.sample import Sample
from ..utils.yolo_utils import save_yolo_label
from .base import EXPORTER_REGISTRY, DatasetExporter, ExportContext


def _write_yolo_yaml(ctx: ExportContext, names: list[str]) -> Path:
    content: dict[str, Any] = {
        "path": str(ctx.version_dir.absolute()),
        "nc": len(names),
        "names": names,
    }
    for split in ("train", "val", "test"):
        if ctx.splits.get(split):
            content[split] = f"{split}/images"
    yaml_path = ctx.version_dir / "data.yaml"
    yaml_path.write_text(yaml.safe_dump(content, sort_keys=False), encoding="utf-8")
    return yaml_path


@EXPORTER_REGISTRY.register("yolo_e2e")
class YoloE2EExporter(DatasetExporter):
    display_name = "NeuroPilot YOLO E2E (Legacy)"
    description = "YOLO bboxes + class 98 waypoints + class 99 behavioral command."

    def write_sample_label(
        self, ctx: ExportContext, split: str, sample: Sample, img_size: tuple[int, int]
    ) -> None:
        label = sample.label_data
        cat_list = [b.category for b in label.bboxes]
        bboxes_list = [[b.cx, b.cy, b.w, b.h] for b in label.bboxes]
        kpts_list: list[list[float]] = [[] for _ in label.bboxes]

        if label.waypoints:
            flat_wps = [coord for wp in label.waypoints for coord in (wp.x, wp.y)]
            if len(flat_wps) >= 2:
                kpts_list.append(flat_wps)
                bboxes_list.append([0.5, 0.5, 0.1, 0.1])
                cat_list.append(98)

        txt_path = ctx.version_dir / split / "labels" / Path(sample.filename).with_suffix(".txt").name
        save_yolo_label(txt_path, cat_list, bboxes_list, kpts_list, label.command)

    def finalize(self, ctx: ExportContext) -> dict[str, Any]:
        yaml_path = _write_yolo_yaml(ctx, ctx.classes)
        return {"manifest": str(yaml_path)}


@EXPORTER_REGISTRY.register("yolo_det")
class YoloDetExporter(DatasetExporter):
    display_name = "Ultralytics YOLO Detection"
    description = "Standard YOLOv8/v11 object detection labels (`cls cx cy w h`)."

    def write_sample_label(
        self, ctx: ExportContext, split: str, sample: Sample, img_size: tuple[int, int]
    ) -> None:
        lines = [
            f"{b.category} {b.cx:.6f} {b.cy:.6f} {b.w:.6f} {b.h:.6f}"
            for b in sample.label_data.bboxes
        ]
        txt_path = ctx.version_dir / split / "labels" / Path(sample.filename).with_suffix(".txt").name
        txt_path.write_text("\n".join(lines) + ("\n" if lines else ""), encoding="utf-8")

    def finalize(self, ctx: ExportContext) -> dict[str, Any]:
        yaml_path = _write_yolo_yaml(ctx, ctx.classes)
        return {"manifest": str(yaml_path)}


@EXPORTER_REGISTRY.register("yolo_seg")
class YoloSegExporter(DatasetExporter):
    display_name = "Ultralytics YOLO Segmentation"
    description = "Drivable area & road polygon masks in YOLO-Seg format (`cls x1 y1 ...`)."

    def write_sample_label(
        self, ctx: ExportContext, split: str, sample: Sample, img_size: tuple[int, int]
    ) -> None:
        lines: list[str] = []
        for poly in sample.label_data.polygons:
            if len(poly.points) < 3:
                continue
            coords = " ".join(f"{pt.x:.6f} {pt.y:.6f}" for pt in poly.points)
            lines.append(f"{poly.category} {coords}")
        txt_path = ctx.version_dir / split / "labels" / Path(sample.filename).with_suffix(".txt").name
        txt_path.write_text("\n".join(lines) + ("\n" if lines else ""), encoding="utf-8")

    def finalize(self, ctx: ExportContext) -> dict[str, Any]:
        names = ctx.project.polygon_classes or ctx.classes
        yaml_path = _write_yolo_yaml(ctx, names)
        return {"manifest": str(yaml_path)}
