"""Annotation domain service supporting all 6 self-driving primitives and propagation."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from ...schemas.label import LabelUpdate, PropagateRequest, ResampleTrajectoriesRequest
from ...utils.spline import anchor_trajectory_start, resample_trajectory
from ...utils.yolo_utils import save_yolo_label
from ..interfaces.repository import IProjectRepository, ISampleRepository
from ..models.label import LabelData


class AnnotationService:
    def __init__(self, sample_repo: ISampleRepository, project_repo: IProjectRepository) -> None:
        self.sample_repo = sample_repo
        self.project_repo = project_repo

    def get_sample_detail(self, filename: str) -> dict[str, Any] | None:
        sample = self.sample_repo.get_sample(filename)
        if not sample:
            return None
        return {
            "filename": filename,
            "is_labeled": sample.is_labeled,
            "updated_at": sample.updated_at,
            **sample.label_data.to_dict(),
        }

    def update_label(self, filename: str, update: LabelUpdate) -> dict[str, Any]:
        label_data = LabelData(
            bboxes=[b.model_dump() for b in update.bboxes],
            waypoints=[w.model_dump() for w in update.waypoints],
            control_points=[cp.model_dump() for cp in (update.control_points or [])],
            trajectory_3d=[pt.model_dump() for pt in (update.trajectory_3d or [])],
            camera_calibration=update.camera_calibration.model_dump()
            if update.camera_calibration
            else None,
            polylines=[pl.model_dump() for pl in (update.polylines or [])],
            polygons=[pg.model_dump() for pg in (update.polygons or [])],
            scene_attributes=update.scene_attributes.model_dump()
            if update.scene_attributes
            else {},
            command=update.command,
        )

        sample = self.sample_repo.get_sample(filename)
        if not sample:
            return {"status": "error", "message": "Sample not found"}

        sample.update_label(label_data)
        self.sample_repo.save_label(sample)

        self._write_legacy_yolo_backup(filename, label_data)
        return {"status": "success", "image": filename, "is_labeled": sample.is_labeled}

    @staticmethod
    def _write_legacy_yolo_backup(filename: str, label: LabelData) -> None:
        from ...core.config import Config

        label_dir = Config.DATA_DIR / "labels"
        label_dir.mkdir(parents=True, exist_ok=True)
        yolo_path = label_dir / (Path(filename).stem + ".txt")
        save_yolo_label(
            yolo_path,
            cls=[b.category for b in label.bboxes],
            bboxes=[[b.cx, b.cy, b.w, b.h] for b in label.bboxes],
            keypoints=[[w.x, w.y] for w in label.waypoints],
            command=label.command,
        )

    def propagate_label(self, target_filename: str, req: PropagateRequest) -> dict[str, Any]:
        """Copy selected annotation layers from a previous frame to speed up video labeling."""
        source = self.sample_repo.get_sample(req.source_filename)
        target = self.sample_repo.get_sample(target_filename)
        if not source or not target:
            return {"status": "error", "message": "Source or target sample not found"}

        src_data = source.label_data
        merged = target.label_data.model_copy(deep=True)
        if req.include_bboxes:
            merged.bboxes = [b.model_copy(deep=True) for b in src_data.bboxes]
        if req.include_polylines:
            merged.polylines = [pl.model_copy(deep=True) for pl in src_data.polylines]
        if req.include_polygons:
            merged.polygons = [pg.model_copy(deep=True) for pg in src_data.polygons]
        if req.include_trajectory:
            merged.waypoints = [w.model_copy(deep=True) for w in src_data.waypoints]
            merged.control_points = [cp.model_copy(deep=True) for cp in src_data.control_points]
            merged.trajectory_3d = [pt.model_copy(deep=True) for pt in src_data.trajectory_3d]
            if src_data.camera_calibration is not None:
                merged.camera_calibration = src_data.camera_calibration.model_copy(deep=True)
        if req.include_scene:
            merged.command = src_data.command
            merged.scene_attributes = src_data.scene_attributes.model_copy(deep=True)

        target.label_data = merged
        target.is_labeled = merged.has_annotations()
        self.sample_repo.save_label(target)
        return {"status": "success", "filename": target_filename, **merged.to_dict()}

    def reset_label(self, filename: str) -> dict[str, str]:
        sample = self.sample_repo.get_sample(filename)
        if sample:
            sample.reset_label()
            self.sample_repo.save_label(sample)
        return {"status": "success", "image": filename}

    def duplicate_sample(self, filename: str, new_filename: str) -> dict[str, str]:
        self.sample_repo.duplicate_sample(filename, new_filename)
        return {"status": "success", "new_image": new_filename}

    def resample_project_trajectories(
        self, project_id: int, req: ResampleTrajectoriesRequest
    ) -> dict[str, Any]:
        """Bulk-resample (and optionally re-anchor P0 to ego center) all project trajectories."""
        import json

        rows = self.sample_repo.get_raw_samples_for_project(project_id)
        updated = 0
        skipped = 0
        max_dev = 0.0
        batch: list[tuple[str, int]] = []
        for row in rows:
            label = LabelData.create_and_heal(row["data"])
            if len(label.waypoints) < 2 and len(label.control_points) < 2:
                skipped += 1
                continue
            if req.anchor_start:
                new_wps, new_ctrls, dev = anchor_trajectory_start(
                    label.waypoints,
                    label.control_points,
                    anchor_x=req.anchor_x,
                    anchor_y=req.anchor_y,
                    num_waypoints=req.num_waypoints,
                    fit_handles=req.fit_handles,
                    num_handles=req.num_handles,
                )
            else:
                new_wps, new_ctrls, dev = resample_trajectory(
                    label.waypoints,
                    label.control_points,
                    num_waypoints=req.num_waypoints,
                    fit_handles=req.fit_handles,
                    num_handles=req.num_handles,
                )
            max_dev = max(max_dev, dev)
            data_dict = label.to_dict()
            data_dict["waypoints"] = new_wps
            data_dict["control_points"] = new_ctrls
            batch.append((json.dumps(data_dict), row["id"]))
            updated += 1

        if hasattr(self.sample_repo, "bulk_update_raw_sample_data"):
            self.sample_repo.bulk_update_raw_sample_data(batch)
        else:
            for raw_str, row_id in batch:
                self.sample_repo.update_raw_sample_data(row_id, raw_str)

        return {
            "status": "success",
            "project_id": project_id,
            "updated": updated,
            "skipped": skipped,
            "num_waypoints": req.num_waypoints,
            "fit_handles": req.fit_handles,
            "num_handles": req.num_handles,
            "anchor_start": req.anchor_start,
            "anchor_x": req.anchor_x,
            "anchor_y": req.anchor_y,
            "max_deviation_norm": round(max_dev, 6),
        }
