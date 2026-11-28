"""SQLite repository for projects with automatic schema migration and sample counts."""

from __future__ import annotations

import json
from typing import Any

from ..domain.interfaces.repository import IProjectRepository
from ..domain.models.presets import (
    ALL_ANNOTATION_MODES,
    DEFAULT_LANE_TYPES,
    DEFAULT_POLYGON_CLASSES,
    LEGACY_DEFAULT_COMMANDS,
)
from ..domain.models.project import Project
from .base_repository import BaseRepository


def _parse_json_list(raw: Any, fallback: list[str]) -> list[str]:
    if isinstance(raw, list):
        return raw if raw else list(fallback)
    try:
        parsed = json.loads(raw or "[]")
        return parsed if isinstance(parsed, list) and parsed else list(fallback)
    except (json.JSONDecodeError, TypeError):
        return list(fallback)


class ProjectRepository(BaseRepository, IProjectRepository):
    def _init_db(self) -> None:
        with self._get_connection() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS projects (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT UNIQUE,
                    description TEXT,
                    preset TEXT DEFAULT 'full_autonomous',
                    modes TEXT DEFAULT '["bbox","lane","polygon","trajectory","scene"]',
                    classes TEXT DEFAULT '[]',
                    commands TEXT DEFAULT '["FOLLOW_LANE","TURN_LEFT","TURN_RIGHT","STRAIGHT"]',
                    lane_types TEXT DEFAULT '[]',
                    polygon_classes TEXT DEFAULT '[]',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
            cols = {row["name"] for row in conn.execute("PRAGMA table_info(projects)").fetchall()}
            migrations = {
                "classes": "ALTER TABLE projects ADD COLUMN classes TEXT DEFAULT '[]'",
                "commands": (
                    "ALTER TABLE projects ADD COLUMN commands TEXT DEFAULT "
                    '\'["FOLLOW_LANE","TURN_LEFT","TURN_RIGHT","STRAIGHT"]\''
                ),
                "preset": "ALTER TABLE projects ADD COLUMN preset TEXT DEFAULT 'full_autonomous'",
                "modes": (
                    "ALTER TABLE projects ADD COLUMN modes TEXT DEFAULT "
                    '\'["bbox","lane","polygon","trajectory","scene"]\''
                ),
                "lane_types": "ALTER TABLE projects ADD COLUMN lane_types TEXT DEFAULT '[]'",
                "polygon_classes": (
                    "ALTER TABLE projects ADD COLUMN polygon_classes TEXT DEFAULT '[]'"
                ),
            }
            for col_name, sql in migrations.items():
                if col_name not in cols:
                    conn.execute(sql)
            conn.commit()

    def _row_to_entity(self, row: dict[str, Any], counts: tuple[int, int] = (0, 0)) -> Project:
        try:
            classes = json.loads(row.get("classes") or "[]")
        except (json.JSONDecodeError, TypeError):
            classes = []
        return Project(
            id=row["id"],
            name=row["name"],
            description=row.get("description"),
            preset=row.get("preset") or "full_autonomous",
            modes=_parse_json_list(row.get("modes"), ALL_ANNOTATION_MODES),
            classes=classes if isinstance(classes, list) else [],
            commands=_parse_json_list(row.get("commands"), LEGACY_DEFAULT_COMMANDS),
            lane_types=_parse_json_list(row.get("lane_types"), DEFAULT_LANE_TYPES),
            polygon_classes=_parse_json_list(row.get("polygon_classes"), DEFAULT_POLYGON_CLASSES),
            created_at=row.get("created_at"),
            sample_count=counts[0],
            labeled_count=counts[1],
        )

    def _fetch_counts(self, conn: Any) -> dict[int, tuple[int, int]]:
        tables = {
            r["name"]
            for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        }
        if "samples" not in tables:
            return {}
        rows = conn.execute(
            """
            SELECT project_id, COUNT(*) AS total, COALESCE(SUM(is_labeled), 0) AS labeled
            FROM samples GROUP BY project_id
            """
        ).fetchall()
        return {int(r["project_id"]): (int(r["total"]), int(r["labeled"])) for r in rows}

    def create_project(self, project: Project) -> int:
        with self._get_connection() as conn:
            cursor = conn.execute(
                """
                INSERT INTO projects
                    (name, description, preset, modes, classes, commands, lane_types, polygon_classes)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    project.name,
                    project.description,
                    project.preset,
                    json.dumps(project.modes),
                    json.dumps(project.classes),
                    json.dumps(project.commands),
                    json.dumps(project.lane_types),
                    json.dumps(project.polygon_classes),
                ),
            )
            conn.commit()
            return int(cursor.lastrowid)

    def get_projects(self) -> list[Project]:
        with self._get_connection() as conn:
            counts = self._fetch_counts(conn)
            rows = conn.execute("SELECT * FROM projects ORDER BY id DESC").fetchall()
            return [self._row_to_entity(dict(r), counts.get(int(r["id"]), (0, 0))) for r in rows]

    def get_project(self, project_id: int) -> Project | None:
        with self._get_connection() as conn:
            row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
            if not row:
                return None
            counts = self._fetch_counts(conn)
            return self._row_to_entity(dict(row), counts.get(int(row["id"]), (0, 0)))

    def delete_project(self, project_id: int) -> None:
        with self._get_connection() as conn:
            conn.execute("DELETE FROM projects WHERE id = ?", (project_id,))
            conn.commit()

    def update_project(self, project: Project) -> None:
        if project.id is None:
            raise ValueError("Cannot update a project without an ID")
        with self._get_connection() as conn:
            conn.execute(
                """
                UPDATE projects
                SET name = ?, description = ?, preset = ?, modes = ?, classes = ?,
                    commands = ?, lane_types = ?, polygon_classes = ?
                WHERE id = ?
                """,
                (
                    project.name,
                    project.description,
                    project.preset,
                    json.dumps(project.modes),
                    json.dumps(project.classes),
                    json.dumps(project.commands),
                    json.dumps(project.lane_types),
                    json.dumps(project.polygon_classes),
                    project.id,
                ),
            )
            conn.commit()

    def get_classes(self, project_id: int) -> list[str]:
        proj = self.get_project(project_id)
        return proj.classes if proj else []

    def update_classes(self, project_id: int, classes: list[str]) -> None:
        proj = self.get_project(project_id)
        if proj:
            proj.classes = classes
            self.update_project(proj)

    def get_commands(self, project_id: int) -> list[str]:
        proj = self.get_project(project_id)
        return proj.commands if proj else list(LEGACY_DEFAULT_COMMANDS)

    def update_commands(self, project_id: int, commands: list[str]) -> None:
        proj = self.get_project(project_id)
        if proj:
            proj.commands = commands
            self.update_project(proj)
