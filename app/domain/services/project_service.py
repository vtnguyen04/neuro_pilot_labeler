"""Project domain service supporting presets, configurable modes, and full analytics."""

from __future__ import annotations

import json
from typing import Any

from ..interfaces.repository import IProjectRepository, ISampleRepository
from ..models.presets import (
    LEGACY_DEFAULT_COMMANDS,
    SELF_DRIVING_PRESETS,
    get_preset,
)
from ..models.project import Project


def _named_dist(raw_map: dict[Any, int], names: list[str]) -> list[dict[str, Any]]:
    items = []
    for raw_id, count in raw_map.items():
        idx = int(raw_id)
        label = names[idx] if 0 <= idx < len(names) else f"Unknown-{idx}"
        items.append({"id": idx, "name": label, "count": count})
    items.sort(key=lambda x: x["count"], reverse=True)
    return items


def _keyed_dist(raw_map: dict[str, int]) -> list[dict[str, Any]]:
    items = [{"name": str(k), "count": int(v)} for k, v in raw_map.items()]
    items.sort(key=lambda x: x["count"], reverse=True)
    return items


class ProjectService:
    def __init__(self, project_repo: IProjectRepository, sample_repo: ISampleRepository) -> None:
        self.project_repo = project_repo
        self.sample_repo = sample_repo

    @staticmethod
    def list_presets() -> list[dict[str, Any]]:
        return list(SELF_DRIVING_PRESETS.values())

    def get_projects(self) -> list[Project]:
        return self.project_repo.get_projects()

    def get_project(self, project_id: int) -> Project | None:
        return self.project_repo.get_project(project_id)

    def create_project(
        self,
        name: str,
        description: str | None = None,
        classes: list[str] | None = None,
        commands: list[str] | None = None,
        preset: str = "full_autonomous",
        modes: list[str] | None = None,
        lane_types: list[str] | None = None,
        polygon_classes: list[str] | None = None,
    ) -> int:
        preset_cfg = get_preset(preset)
        proj = Project(
            name=name,
            description=description if description is not None else preset_cfg["description"],
            preset=preset_cfg["id"],
            modes=modes if modes is not None else list(preset_cfg["modes"]),
            classes=classes if classes is not None else list(preset_cfg["classes"]),
            commands=commands if commands is not None else list(preset_cfg["commands"]),
            lane_types=lane_types if lane_types is not None else list(preset_cfg["lane_types"]),
            polygon_classes=(
                polygon_classes
                if polygon_classes is not None
                else list(preset_cfg["polygon_classes"])
            ),
        )
        return self.project_repo.create_project(proj)

    def update_config(
        self,
        project_id: int,
        modes: list[str] | None = None,
        classes: list[str] | None = None,
        commands: list[str] | None = None,
        lane_types: list[str] | None = None,
        polygon_classes: list[str] | None = None,
    ) -> Project | None:
        proj = self.get_project(project_id)
        if not proj:
            return None
        if modes is not None:
            proj.modes = modes
        if classes is not None:
            proj.classes = classes
        if commands is not None:
            proj.commands = commands
        if lane_types is not None:
            proj.lane_types = lane_types
        if polygon_classes is not None:
            proj.polygon_classes = polygon_classes
        self.project_repo.update_project(proj)
        return proj

    def delete_project(self, project_id: int) -> None:
        self.sample_repo.delete_by_project(project_id)
        self.project_repo.delete_project(project_id)

    def get_classes(self, project_id: int) -> list[str]:
        proj = self.get_project(project_id)
        return proj.classes if proj else []

    def update_classes(self, project_id: int, classes: list[str]) -> None:
        self.update_config(project_id, classes=classes)

    def delete_class(self, project_id: int, class_index: int) -> dict[str, Any]:
        proj = self.get_project(project_id)
        if not proj or class_index < 0 or class_index >= len(proj.classes):
            return {"status": "error", "message": "Invalid class index"}

        proj.remove_class(class_index)
        self.project_repo.update_project(proj)

        for row in self.sample_repo.get_raw_samples_for_project(project_id):
            data_str = row["data"]
            if not data_str:
                continue
            try:
                data = json.loads(data_str)
            except Exception:
                continue

            modified = False
            if "bboxes" in data:
                kept = []
                for box in data["bboxes"]:
                    cat = box.get("category")
                    if cat is None or cat < class_index:
                        kept.append(box)
                    elif cat == class_index:
                        modified = True
                    else:
                        box["category"] = cat - 1
                        modified = True
                        kept.append(box)
                if modified:
                    data["bboxes"] = kept
            if modified:
                self.sample_repo.update_raw_sample_data(row["id"], json.dumps(data))

        return {"status": "success", "classes": proj.classes}

    def get_commands(self, project_id: int) -> list[str]:
        proj = self.get_project(project_id)
        return proj.commands if proj else list(LEGACY_DEFAULT_COMMANDS)

    def update_commands(self, project_id: int, commands: list[str]) -> None:
        self.update_config(project_id, commands=commands)

    def get_analytics(self, project_id: int) -> dict[str, Any]:
        proj = self.get_project(project_id)
        classes = proj.classes if proj else []
        commands = proj.commands if proj else []

        stats = self.sample_repo.get_analytics(project_id)
        stats["class_distribution"] = _named_dist(stats.get("class_distribution", {}), classes)
        stats["command_distribution"] = _named_dist(stats.get("command_distribution", {}), commands)
        stats["lane_distribution"] = _keyed_dist(stats.get("lane_distribution", {}))
        stats["polygon_distribution"] = _keyed_dist(stats.get("polygon_distribution", {}))
        stats["weather_distribution"] = _keyed_dist(stats.get("weather_distribution", {}))
        stats["time_of_day_distribution"] = _keyed_dist(stats.get("time_of_day_distribution", {}))
        return stats

    def merge_projects(
        self, project_ids: list[int], new_name: str, new_description: str | None = None
    ) -> int:
        sources = [p for pid in project_ids if (p := self.get_project(pid)) is not None]
        if not sources:
            raise ValueError("No valid source projects found")

        merged_classes = list(dict.fromkeys(c for p in sources for c in p.classes))
        merged_commands = list(dict.fromkeys(cmd for p in sources for cmd in p.commands))
        merged_modes = list(dict.fromkeys(m for p in sources for m in p.modes))
        merged_lanes = list(dict.fromkeys(lt for p in sources for lt in p.lane_types))
        merged_polys = list(dict.fromkeys(pc for p in sources for pc in p.polygon_classes))

        new_id = self.create_project(
            new_name,
            new_description,
            classes=merged_classes,
            commands=merged_commands,
            modes=merged_modes,
            lane_types=merged_lanes,
            polygon_classes=merged_polys,
        )
        for src in sources:
            class_map = {i: merged_classes.index(c) for i, c in enumerate(src.classes)}
            cmd_map = {i: merged_commands.index(c) for i, c in enumerate(src.commands)}
            for sample in self.sample_repo.get_all_samples(limit=1_000_000, project_id=src.id):
                self.sample_repo.copy_sample_to_project(
                    sample.filename,
                    f"merged_{src.id}_{sample.filename}",
                    new_id,
                    class_map,
                    cmd_map,
                )
        return new_id
