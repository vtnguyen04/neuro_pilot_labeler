"""Sample query and bulk deletion domain service."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from ..interfaces.repository import ISampleRepository


class SampleService:
    def __init__(self, sample_repo: ISampleRepository) -> None:
        self.sample_repo = sample_repo

    def get_stats(self, project_id: int | None = None) -> dict[str, Any]:
        return self.sample_repo.get_stats(project_id)

    def get_samples(
        self,
        limit: int = 100,
        offset: int = 0,
        is_labeled: bool | None = None,
        split: str | None = None,
        project_id: int | None = None,
        class_id: int | None = None,
        command: int | None = None,
        has_control_points: bool | None = None,
        has_lanes: bool | None = None,
        has_polygons: bool | None = None,
        weather: str | None = None,
        time_of_day: str | None = None,
        search: str | None = None,
        summary: bool = False,
        sort_by: str | None = None,
        pool: str | None = None,
        min_error: float | None = None,
        error_flag: str | None = None,
    ) -> list[dict[str, Any]]:
        if summary and hasattr(self.sample_repo, "get_sample_summaries"):
            return self.sample_repo.get_sample_summaries(
                limit,
                offset,
                is_labeled,
                split,
                project_id,
                class_id,
                command,
                has_control_points,
                has_lanes,
                has_polygons,
                weather,
                time_of_day,
                search,
                sort_by=sort_by,
                pool=pool,
                min_error=min_error,
                error_flag=error_flag,
            )
        samples = self.sample_repo.get_all_samples(
            limit,
            offset,
            is_labeled,
            split,
            project_id,
            class_id,
            command,
            has_control_points,
            has_lanes,
            has_polygons,
            weather,
            time_of_day,
            search,
        )
        result = []
        for sample in samples:
            payload = sample.label_data.to_dict()
            result.append(
                {
                    "filename": sample.filename,
                    "is_labeled": sample.is_labeled,
                    "updated_at": sample.updated_at,
                    **payload,
                }
            )
        return result

    def _cleanup_unreferenced_files(self, filename: str, image_path: str) -> bool:
        removed = False
        if self.sample_repo.count_references_to_path(image_path) == 0:
            path = Path(image_path)
            if path.exists() and path.is_file():
                os.remove(path)
                removed = True
        try:
            from ...core.config import Config

            processed = Config.DATA_DIR / "processed" / f"{Path(filename).stem}.json"
            if processed.exists():
                os.remove(processed)
        except OSError:
            pass
        return removed

    def delete_sample(self, filename: str) -> dict[str, Any]:
        sample = self.sample_repo.get_sample(filename)
        if not sample:
            return {"status": "error", "message": "Sample not found"}
        self.sample_repo.delete_sample(filename)
        removed = self._cleanup_unreferenced_files(filename, sample.image_path)
        return {"status": "deleted", "physical_file_removed": removed}

    def delete_batch(self, filenames: list[str]) -> dict[str, Any]:
        deleted_count = 0
        files_removed = 0
        errors: list[str] = []
        for filename in filenames:
            try:
                sample = self.sample_repo.get_sample(filename)
                if not sample:
                    errors.append(f"{filename}: not found")
                    continue
                self.sample_repo.delete_sample(filename)
                deleted_count += 1
                if self._cleanup_unreferenced_files(filename, sample.image_path):
                    files_removed += 1
            except Exception as exc:
                errors.append(f"{filename}: {exc}")
        return {
            "status": "success",
            "deleted_count": deleted_count,
            "files_removed": files_removed,
            "errors": errors or None,
        }

    def delete_all_unlabeled(self, project_id: int | None = None) -> dict[str, Any]:
        try:
            deleted_count = self.sample_repo.delete_unlabeled_samples(project_id)
            return {
                "status": "success",
                "deleted_count": deleted_count,
                "project_id": project_id,
                "message": f"Deleted {deleted_count} unlabeled samples",
            }
        except Exception as exc:
            return {"status": "error", "message": str(exc)}

    def delete_samples_by_filter(
        self,
        is_labeled: bool | None = None,
        split: str | None = None,
        project_id: int | None = None,
        class_id: int | None = None,
        command: int | None = None,
        has_control_points: bool | None = None,
        has_lanes: bool | None = None,
        has_polygons: bool | None = None,
        weather: str | None = None,
        time_of_day: str | None = None,
        search: str | None = None,
    ) -> dict[str, Any]:
        has_criterion = any(
            v is not None and v != ""
            for v in (
                is_labeled,
                split,
                class_id,
                command,
                has_control_points,
                has_lanes,
                has_polygons,
                weather,
                time_of_day,
                search,
            )
        )
        if not has_criterion:
            return {
                "status": "error",
                "message": "At least one filter criterion is required before deleting filtered samples.",
                "deleted_count": 0,
                "files_removed": 0,
            }
        try:
            filenames = self.sample_repo.find_matching_filenames(
                is_labeled,
                split,
                project_id,
                class_id,
                command,
                has_control_points,
                has_lanes,
                has_polygons,
                weather,
                time_of_day,
                search,
            )
            return self.delete_batch(filenames)
        except Exception as exc:
            return {"status": "error", "message": str(exc)}
