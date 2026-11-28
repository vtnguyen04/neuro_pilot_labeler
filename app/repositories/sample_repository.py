"""SQLite sample repository with unified filter builder and self-driving analytics."""

from __future__ import annotations

import sqlite3
from typing import Any

from ..domain.interfaces.repository import ISampleRepository
from ..domain.models.sample import Sample
from .base_repository import BaseRepository


def _json_array_presence(field: str, present: bool) -> str:
    if present:
        return f"json_array_length(json_extract(data, '$.{field}')) > 0"
    return (
        f"(json_extract(data, '$.{field}') IS NULL OR "
        f"json_type(data, '$.{field}') IS NULL OR "
        f"json_array_length(json_extract(data, '$.{field}')) = 0)"
    )


def _trajectory_presence(present: bool) -> str:
    """Match any trajectory representation: 2D waypoints, spline control_points, or 3D plan."""
    fields = ("waypoints", "control_points", "trajectory_3d")
    joiner = " OR " if present else " AND "
    return "(" + joiner.join(_json_array_presence(f, present) for f in fields) + ")"


class SampleRepository(BaseRepository, ISampleRepository):
    def _init_db(self) -> None:
        with self._get_connection() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS samples (
                    image_name TEXT PRIMARY KEY,
                    image_path TEXT,
                    project_id INTEGER,
                    data TEXT,
                    is_labeled BOOLEAN DEFAULT 0,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (project_id) REFERENCES projects(id)
                )
                """
            )
            conn.execute("CREATE INDEX IF NOT EXISTS idx_is_labeled ON samples(is_labeled)")
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_samples_project_name "
                "ON samples(project_id, image_name)"
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_samples_project_labeled_name "
                "ON samples(project_id, is_labeled, image_name)"
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_samples_image_path ON samples(image_path)"
            )
            conn.commit()

    @staticmethod
    def _build_filter_clause(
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
    ) -> tuple[list[str], list[Any]]:
        clauses: list[str] = []
        params: list[Any] = []
        if is_labeled is not None:
            clauses.append("is_labeled = ?")
            params.append(1 if is_labeled else 0)
        if split:
            clauses.append("image_path LIKE ?")
            params.append(f"%/{split}/%")
        if project_id is not None:
            clauses.append("project_id = ?")
            params.append(project_id)
        if class_id is not None:
            clauses.append(
                "EXISTS (SELECT 1 FROM json_each(data, '$.bboxes') "
                "WHERE json_extract(value, '$.category') = ?)"
            )
            params.append(class_id)
        if command is not None:
            if is_labeled is None:
                clauses.append("is_labeled = 1")
            clauses.append("json_extract(data, '$.command') = ?")
            params.append(command)
        if has_control_points is not None:
            clauses.append(_trajectory_presence(has_control_points))
        if has_lanes is not None:
            clauses.append(_json_array_presence("polylines", has_lanes))
        if has_polygons is not None:
            clauses.append(_json_array_presence("polygons", has_polygons))
        if weather:
            clauses.append("json_extract(data, '$.scene_attributes.weather') = ?")
            params.append(weather)
        if time_of_day:
            clauses.append("json_extract(data, '$.scene_attributes.time_of_day') = ?")
            params.append(time_of_day)
        if search:
            clauses.append("image_name LIKE ?")
            params.append(f"%{search}%")
        return clauses, params

    def get_all_samples(
        self, limit: int = 100, offset: int = 0, is_labeled: bool | None = None,
        split: str | None = None, project_id: int | None = None, class_id: int | None = None,
        command: int | None = None, has_control_points: bool | None = None,
        has_lanes: bool | None = None, has_polygons: bool | None = None,
        weather: str | None = None, time_of_day: str | None = None, search: str | None = None,
    ) -> list[Sample]:
        query = (
            "SELECT image_name as filename, is_labeled, updated_at, data, image_path, project_id "
            "FROM samples"
        )
        clauses, params = self._build_filter_clause(
            is_labeled, split, project_id, class_id, command,
            has_control_points, has_lanes, has_polygons, weather, time_of_day, search,
        )
        if clauses:
            query += " WHERE " + " AND ".join(clauses)
        query += " ORDER BY image_name ASC LIMIT ? OFFSET ?"
        params.extend([limit, offset])

        with self._get_connection() as conn:
            rows = conn.execute(query, params).fetchall()
            return [Sample.from_row(dict(row)) for row in rows]

    def get_sample_summaries(
        self, limit: int = 100, offset: int = 0, is_labeled: bool | None = None,
        split: str | None = None, project_id: int | None = None, class_id: int | None = None,
        command: int | None = None, has_control_points: bool | None = None,
        has_lanes: bool | None = None, has_polygons: bool | None = None,
        weather: str | None = None, time_of_day: str | None = None, search: str | None = None,
        sort_by: str | None = None, pool: str | None = None,
    ) -> list[dict[str, Any]]:
        """Lightweight queue query skipping heavy JSON blobs, with optional flywheel sort/pool."""
        use_fw = bool(pool) or sort_by in {"error", "uncertainty", "priority", "correction"}
        if use_fw:
            from .flywheel_repository import FlywheelRepository

            FlywheelRepository(self.db_path)

        clauses, params = self._build_filter_clause(
            is_labeled, split, project_id, class_id, command,
            has_control_points, has_lanes, has_polygons, weather, time_of_day, search,
        )
        if use_fw:
            clauses = [
                c.replace("project_id", "samples.project_id")
                .replace("image_name", "samples.image_name")
                .replace("is_labeled", "samples.is_labeled")
                for c in clauses
            ]
            if pool == "error":
                clauses.append("samples.is_labeled = 1 AND f.error_score >= 0.35")
            elif pool == "uncertainty":
                clauses.append("f.uncertainty_score >= 0.45")
            elif pool == "correction":
                clauses.append("f.correction_delta >= 0.05")
            elif pool == "dagger":
                clauses.append("f.is_dagger = 1")
            elif pool == "gold_val":
                clauses.append("f.is_gold_val = 1")
            elif pool == "pseudo":
                clauses.append("f.is_pseudo = 1")
            order_map = {
                "error": "COALESCE(f.error_score, -1.0) DESC, samples.image_name ASC",
                "uncertainty": "COALESCE(f.uncertainty_score, -1.0) DESC, samples.image_name ASC",
                "priority": "COALESCE(f.priority_score, -1.0) DESC, samples.image_name ASC",
                "correction": "COALESCE(f.sample_weight, 0.0) DESC, COALESCE(f.correction_delta, 0.0) DESC",
            }
            order_sql = order_map.get(sort_by or "", "samples.image_name ASC")
            query = (
                "SELECT samples.image_name AS filename, samples.is_labeled, samples.updated_at "
                "FROM samples LEFT JOIN sample_flywheel f ON f.image_name = samples.image_name"
            )
        else:
            order_sql = "image_name ASC"
            query = "SELECT image_name AS filename, is_labeled, updated_at FROM samples"

        if clauses:
            query += " WHERE " + " AND ".join(clauses)
        query += f" ORDER BY {order_sql} LIMIT ? OFFSET ?"
        params.extend([limit, offset])

        with self._get_connection() as conn:
            rows = conn.execute(query, params).fetchall()
            return [
                {"filename": r["filename"], "is_labeled": bool(r["is_labeled"]), "updated_at": r["updated_at"]}
                for r in rows
            ]

    def get_sample_image_path(self, filename: str) -> str | None:
        """Fast single-column lookup for image serving without parsing annotation JSON."""
        with self._get_connection() as conn:
            row = conn.execute(
                "SELECT image_path FROM samples WHERE image_name = ?",
                (filename,),
            ).fetchone()
            return str(row["image_path"]) if row and row["image_path"] else None

    def get_sample(self, filename: str) -> Sample | None:
        with self._get_connection() as conn:
            row = conn.execute(
                "SELECT image_name as filename, * FROM samples WHERE image_name = ?",
                (filename,),
            ).fetchone()
            return Sample.from_row(dict(row)) if row else None

    def add_sample(self, sample: Sample) -> None:
        with self._get_connection() as conn:
            conn.execute(
                "INSERT OR IGNORE INTO samples "
                "(image_name, image_path, project_id, data, is_labeled) VALUES (?, ?, ?, ?, ?)",
                (
                    sample.filename,
                    sample.image_path,
                    sample.project_id,
                    sample.label_data.to_json_str(),
                    1 if sample.is_labeled else 0,
                ),
            )
            conn.commit()

    def save_label(self, sample: Sample) -> None:
        with self._get_connection() as conn:
            conn.execute(
                "UPDATE samples SET data = ?, is_labeled = ?, updated_at = CURRENT_TIMESTAMP "
                "WHERE image_name = ?",
                (sample.label_data.to_json_str(), 1 if sample.is_labeled else 0, sample.filename),
            )
            conn.commit()

    def delete_sample(self, filename: str) -> None:
        with self._get_connection() as conn:
            conn.execute("DELETE FROM samples WHERE image_name = ?", (filename,))
            conn.commit()

    def find_matching_filenames(
        self, is_labeled: bool | None = None, split: str | None = None,
        project_id: int | None = None, class_id: int | None = None, command: int | None = None,
        has_control_points: bool | None = None, has_lanes: bool | None = None,
        has_polygons: bool | None = None, weather: str | None = None,
        time_of_day: str | None = None, search: str | None = None,
    ) -> list[str]:
        clauses, params = self._build_filter_clause(
            is_labeled, split, project_id, class_id, command,
            has_control_points, has_lanes, has_polygons, weather, time_of_day, search,
        )
        if not clauses:
            return []
        where_sql = " WHERE " + " AND ".join(clauses)
        with self._get_connection() as conn:
            rows = conn.execute(f"SELECT image_name FROM samples{where_sql}", params).fetchall()
            return [r["image_name"] for r in rows]

    def delete_samples(
        self, is_labeled: bool | None = None, split: str | None = None,
        project_id: int | None = None, class_id: int | None = None, command: int | None = None,
        has_control_points: bool | None = None, has_lanes: bool | None = None,
        has_polygons: bool | None = None, weather: str | None = None,
        time_of_day: str | None = None, search: str | None = None,
    ) -> list[str]:
        clauses, params = self._build_filter_clause(
            is_labeled, split, project_id, class_id, command,
            has_control_points, has_lanes, has_polygons, weather, time_of_day, search,
        )
        if not clauses:
            return []
        where_sql = " WHERE " + " AND ".join(clauses)
        with self._get_connection() as conn:
            rows = conn.execute(f"SELECT image_name FROM samples{where_sql}", params).fetchall()
            filenames = [r["image_name"] for r in rows]
            conn.execute(f"DELETE FROM samples{where_sql}", params)
            conn.commit()
            return filenames

    def duplicate_sample(self, filename: str, new_filename: str) -> None:
        with self._get_connection() as conn:
            row = conn.execute("SELECT * FROM samples WHERE image_name = ?", (filename,)).fetchone()
            if row:
                try:
                    conn.execute(
                        "INSERT INTO samples (image_name, image_path, project_id, data, is_labeled) "
                        "VALUES (?, ?, ?, ?, ?)",
                        (
                            new_filename,
                            row["image_path"],
                            row["project_id"],
                            row["data"],
                            row["is_labeled"],
                        ),
                    )
                    conn.commit()
                except sqlite3.IntegrityError:
                    pass

    def count_references_to_path(self, image_path: str) -> int:
        with self._get_connection() as conn:
            row = conn.execute(
                "SELECT COUNT(*) FROM samples WHERE image_path = ?", (image_path,)
            ).fetchone()
            return int(row[0])

    def delete_by_project(self, project_id: int) -> None:
        with self._get_connection() as conn:
            conn.execute("DELETE FROM samples WHERE project_id = ?", (project_id,))
            conn.commit()

    def get_stats(self, project_id: int | None = None) -> dict[str, Any]:
        with self._get_connection() as conn:
            where_sql = " WHERE project_id = ?" if project_id is not None else ""
            params = [project_id] if project_id is not None else []
            row = conn.execute(
                f"""
                SELECT
                    COUNT(*) AS total,
                    COALESCE(SUM(CASE WHEN is_labeled = 1 THEN 1 ELSE 0 END), 0) AS labeled,
                    COALESCE(SUM(CASE WHEN image_path LIKE '%/raw/%' THEN 1 ELSE 0 END), 0) AS raw,
                    COALESCE(SUM(CASE WHEN image_path LIKE '%/train/%' THEN 1 ELSE 0 END), 0) AS train,
                    COALESCE(SUM(CASE WHEN image_path LIKE '%/val/%' THEN 1 ELSE 0 END), 0) AS val,
                    COALESCE(SUM(CASE WHEN image_path LIKE '%/test/%' THEN 1 ELSE 0 END), 0) AS test
                FROM samples{where_sql}
                """,
                params,
            ).fetchone()
            return {
                "raw": int(row["raw"] or 0),
                "train": int(row["train"] or 0),
                "val": int(row["val"] or 0),
                "test": int(row["test"] or 0),
                "labeled": int(row["labeled"] or 0),
                "total": int(row["total"] or 0),
            }

    def get_analytics(self, project_id: int) -> dict[str, Any]:
        with self._get_connection() as conn:
            cls_rows = conn.execute(
                "SELECT json_extract(value, '$.category') AS k, COUNT(*) AS c "
                "FROM samples, json_each(data, '$.bboxes') WHERE project_id = ? GROUP BY k",
                (project_id,),
            ).fetchall()
            cmd_rows = conn.execute(
                "SELECT json_extract(data, '$.command') AS k, COUNT(*) AS c "
                "FROM samples WHERE project_id = ? AND is_labeled = 1 GROUP BY k",
                (project_id,),
            ).fetchall()
            lane_rows = conn.execute(
                "SELECT json_extract(value, '$.lane_type') AS k, COUNT(*) AS c "
                "FROM samples, json_each(data, '$.polylines') WHERE project_id = ? GROUP BY k",
                (project_id,),
            ).fetchall()
            poly_rows = conn.execute(
                "SELECT json_extract(value, '$.label') AS k, COUNT(*) AS c "
                "FROM samples, json_each(data, '$.polygons') WHERE project_id = ? GROUP BY k",
                (project_id,),
            ).fetchall()
            weather_rows = conn.execute(
                "SELECT COALESCE(json_extract(data, '$.scene_attributes.weather'), 'clear') AS k, "
                "COUNT(*) AS c FROM samples WHERE project_id = ? AND is_labeled = 1 GROUP BY k",
                (project_id,),
            ).fetchall()
            tod_rows = conn.execute(
                "SELECT COALESCE(json_extract(data, '$.scene_attributes.time_of_day'), 'day') AS k, "
                "COUNT(*) AS c FROM samples WHERE project_id = ? AND is_labeled = 1 GROUP BY k",
                (project_id,),
            ).fetchall()
            agg = conn.execute(
                """
                SELECT
                    COUNT(*) AS total_samples,
                    COALESCE(SUM(is_labeled), 0) AS labeled_samples,
                    COALESCE(SUM(json_array_length(json_extract(data, '$.bboxes'))), 0) AS total_bboxes,
                    COALESCE(SUM(json_array_length(json_extract(data, '$.waypoints'))), 0) AS total_waypoints,
                    COALESCE(SUM(json_array_length(json_extract(data, '$.polylines'))), 0) AS total_polylines,
                    COALESCE(SUM(json_array_length(json_extract(data, '$.polygons'))), 0) AS total_polygons,
                    SUM(
                        CASE WHEN json_array_length(json_extract(data, '$.waypoints')) > 0
                        THEN 1 ELSE 0 END
                    ) AS wp_samples,
                    SUM(
                        CASE WHEN json_array_length(json_extract(data, '$.polylines')) > 0
                        THEN 1 ELSE 0 END
                    ) AS lane_samples,
                    SUM(
                        CASE WHEN json_array_length(json_extract(data, '$.polygons')) > 0
                        THEN 1 ELSE 0 END
                    ) AS poly_samples
                FROM samples WHERE project_id = ?
                """,
                (project_id,),
            ).fetchone()

            return {
                "class_distribution": {r["k"]: r["c"] for r in cls_rows if r["k"] is not None},
                "command_distribution": {r["k"]: r["c"] for r in cmd_rows if r["k"] is not None},
                "lane_distribution": {r["k"]: r["c"] for r in lane_rows if r["k"] is not None},
                "polygon_distribution": {r["k"]: r["c"] for r in poly_rows if r["k"] is not None},
                "weather_distribution": {r["k"]: r["c"] for r in weather_rows if r["k"] is not None},
                "time_of_day_distribution": {r["k"]: r["c"] for r in tod_rows if r["k"] is not None},
                "total_samples": agg["total_samples"] or 0,
                "labeled_samples": agg["labeled_samples"] or 0,
                "total_bboxes": agg["total_bboxes"] or 0,
                "total_waypoints": agg["total_waypoints"] or 0,
                "total_polylines": agg["total_polylines"] or 0,
                "total_polygons": agg["total_polygons"] or 0,
                "samples_with_waypoints": agg["wp_samples"] or 0,
                "samples_with_lanes": agg["lane_samples"] or 0,
                "samples_with_polygons": agg["poly_samples"] or 0,
            }

    def get_raw_samples_for_project(self, project_id: int) -> list[dict[str, Any]]:
        with self._get_connection() as conn:
            rows = conn.execute(
                "SELECT rowid as id, data FROM samples WHERE project_id = ? AND data IS NOT NULL",
                (project_id,),
            ).fetchall()
            return [dict(r) for r in rows]

    def update_raw_sample_data(self, sample_id: int, raw_data_str: str) -> None:
        with self._get_connection() as conn:
            conn.execute("UPDATE samples SET data = ? WHERE rowid = ?", (raw_data_str, sample_id))
            conn.commit()

    def bulk_update_raw_sample_data(self, updates: list[tuple[str, int]]) -> None:
        if not updates:
            return
        with self._get_connection() as conn:
            conn.executemany("UPDATE samples SET data = ? WHERE rowid = ?", updates)
            conn.commit()

    def delete_unlabeled_samples(self, project_id: int | None = None) -> int:
        with self._get_connection() as conn:
            if project_id is not None:
                cur = conn.execute(
                    "DELETE FROM samples WHERE is_labeled = 0 AND project_id = ?", (project_id,)
                )
            else:
                cur = conn.execute("DELETE FROM samples WHERE is_labeled = 0")
            conn.commit()
            return int(cur.rowcount)

    def reset_label(self, filename: str) -> None:
        sample = self.get_sample(filename)
        if sample:
            sample.reset_label()
            self.save_label(sample)

    def copy_sample_to_project(
        self,
        filename: str,
        new_filename: str,
        new_project_id: int,
        class_map: dict[int, int],
        command_map: dict[int, int],
    ) -> None:
        sample = self.get_sample(filename)
        if not sample:
            return
        for bbox in sample.label_data.bboxes:
            if bbox.category in class_map:
                bbox.category = class_map[bbox.category]
        if sample.label_data.command in command_map:
            sample.label_data.command = command_map[sample.label_data.command]
        with self._get_connection() as conn:
            try:
                conn.execute(
                    "INSERT INTO samples (image_name, image_path, project_id, data, is_labeled) "
                    "VALUES (?, ?, ?, ?, ?)",
                    (
                        new_filename,
                        sample.image_path,
                        new_project_id,
                        sample.label_data.to_json_str(),
                        1 if sample.is_labeled else 0,
                    ),
                )
                conn.commit()
            except sqlite3.IntegrityError:
                pass
