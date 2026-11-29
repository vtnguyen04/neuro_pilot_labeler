"""SQLite repository for Data Engine flywheel scores, pools, weights, and embeddings."""

from __future__ import annotations

import json
from typing import Any

from .base_repository import BaseRepository

ERROR_SCORE_THRESHOLD = 0.35
HIGH_ERROR_THRESHOLD = 0.55
CRITICAL_ERROR_THRESHOLD = 0.65
UNCERTAINTY_SCORE_THRESHOLD = 0.45
CORRECTION_DELTA_THRESHOLD = 0.05
VALID_ERROR_FLAGS: frozenset[str] = frozenset(
    {"class_mismatch", "unlabeled_obj", "missed_box", "traj_drift", "missing_traj",
     "mhp_entropy", "mode_split", "uncertain_det", "temporal_jitter"}
)


def build_flywheel_pool_clause(
    pool: str | None,
    sample_alias: str = "samples",
    fw_alias: str = "f",
    *,
    min_error: float | None = None,
    error_flag: str | None = None,
) -> tuple[str | None, list[Any]]:
    """Single source of truth for Data Engine pool SQL predicates + bound params."""
    if not pool:
        return None, []
    parts: list[str] = []
    params: list[Any] = []
    if pool == "error":
        thresh = (
            max(0.0, min(1.0, float(min_error)))
            if min_error is not None
            else ERROR_SCORE_THRESHOLD
        )
        parts.append(f"{sample_alias}.is_labeled = 1 AND {fw_alias}.error_score >= ?")
        params.append(thresh)
    else:
        static = {
            "uncertainty": f"{fw_alias}.uncertainty_score >= {UNCERTAINTY_SCORE_THRESHOLD}",
            "priority": f"{fw_alias}.image_name IS NOT NULL",
            "correction": f"{fw_alias}.correction_delta >= {CORRECTION_DELTA_THRESHOLD}",
            "dagger": f"{fw_alias}.is_dagger = 1",
            "gold_val": f"{fw_alias}.is_gold_val = 1",
            "pseudo": f"{fw_alias}.is_pseudo = 1",
        }.get(pool)
        if not static:
            return None, []
        parts.append(static)
    if error_flag and error_flag in VALID_ERROR_FLAGS:
        parts.append(f"{fw_alias}.error_flags LIKE ?")
        params.append(f'%"{error_flag}%')
    return " AND ".join(parts), params


def build_flywheel_order_clause(
    sort_by: str | None, sample_alias: str = "samples", fw_alias: str = "f"
) -> str:
    """Single source of truth for Data Engine queue ordering."""
    mapping = {
        "error": f"COALESCE({fw_alias}.error_score, -1.0) DESC, {sample_alias}.image_name ASC",
        "uncertainty": f"COALESCE({fw_alias}.uncertainty_score, -1.0) DESC, {sample_alias}.image_name ASC",
        "priority": f"COALESCE({fw_alias}.priority_score, -1.0) DESC, {sample_alias}.image_name ASC",
        "correction": (
            f"COALESCE({fw_alias}.sample_weight, 0.0) DESC, "
            f"COALESCE({fw_alias}.correction_delta, 0.0) DESC, {sample_alias}.image_name ASC"
        ),
        "dagger": (
            f"COALESCE({fw_alias}.sample_weight, 0.0) DESC, "
            f"COALESCE({fw_alias}.priority_score, 0.0) DESC, {sample_alias}.image_name ASC"
        ),
        "gold_val": f"{sample_alias}.image_name ASC",
        "pseudo": f"COALESCE({fw_alias}.uncertainty_score, 1.0) ASC, {sample_alias}.image_name ASC",
    }
    return mapping.get(sort_by or "", f"{sample_alias}.image_name ASC")


class FlywheelRepository(BaseRepository):
    def _init_db(self) -> None:
        with self._get_connection() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS sample_flywheel (
                    image_name TEXT PRIMARY KEY,
                    project_id INTEGER NOT NULL,
                    model_tag TEXT DEFAULT '',
                    error_score REAL DEFAULT 0.0,
                    uncertainty_score REAL DEFAULT 0.0,
                    priority_score REAL DEFAULT 0.0,
                    correction_delta REAL DEFAULT 0.0,
                    sample_weight REAL DEFAULT 1.0,
                    is_dagger BOOLEAN DEFAULT 0,
                    is_gold_val BOOLEAN DEFAULT 0,
                    is_pseudo BOOLEAN DEFAULT 0,
                    error_flags TEXT DEFAULT '[]',
                    pred_summary TEXT DEFAULT '{}',
                    embedding BLOB,
                    scanned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
            for idx_name, cols in (
                ("idx_fw_proj_err", "project_id, error_score DESC"),
                ("idx_fw_proj_unc", "project_id, uncertainty_score DESC"),
                ("idx_fw_proj_pri", "project_id, priority_score DESC"),
                ("idx_fw_proj_flags", "project_id, is_dagger, is_gold_val, is_pseudo"),
            ):
                conn.execute(f"CREATE INDEX IF NOT EXISTS {idx_name} ON sample_flywheel({cols})")
            conn.commit()

    def upsert_scan_batch(self, rows: list[dict[str, Any]]) -> None:
        if not rows:
            return
        with self._get_connection() as conn:
            conn.executemany(
                """
                INSERT INTO sample_flywheel (
                    image_name, project_id, model_tag,
                    error_score, uncertainty_score, priority_score,
                    error_flags, pred_summary, embedding, scanned_at
                ) VALUES (
                    :image_name, :project_id, :model_tag,
                    :error_score, :uncertainty_score, :priority_score,
                    :error_flags, :pred_summary, :embedding, CURRENT_TIMESTAMP
                )
                ON CONFLICT(image_name) DO UPDATE SET
                    project_id = excluded.project_id,
                    model_tag = excluded.model_tag,
                    error_score = excluded.error_score,
                    uncertainty_score = excluded.uncertainty_score,
                    priority_score = excluded.priority_score
                        + (CASE WHEN sample_flywheel.is_dagger = 1 THEN 0.15 ELSE 0.0 END),
                    error_flags = excluded.error_flags,
                    pred_summary = excluded.pred_summary,
                    embedding = COALESCE(excluded.embedding, sample_flywheel.embedding),
                    scanned_at = CURRENT_TIMESTAMP
                """,
                rows,
            )
            conn.commit()

    def update_sample_flags(
        self,
        filename: str,
        project_id: int,
        *,
        is_dagger: bool | None = None,
        is_gold_val: bool | None = None,
        is_pseudo: bool | None = None,
        sample_weight: float | None = None,
        correction_delta: float | None = None,
    ) -> dict[str, Any]:
        with self._get_connection() as conn:
            conn.execute(
                "INSERT OR IGNORE INTO sample_flywheel (image_name, project_id) VALUES (?, ?)",
                (filename, project_id),
            )
            sets: list[str] = []
            params: list[Any] = []
            if is_dagger is not None:
                sets.append("is_dagger = ?")
                params.append(1 if is_dagger else 0)
            if is_gold_val is not None:
                sets.append("is_gold_val = ?")
                params.append(1 if is_gold_val else 0)
            if is_pseudo is not None:
                sets.append("is_pseudo = ?")
                params.append(1 if is_pseudo else 0)
            if sample_weight is not None:
                sets.append("sample_weight = ?")
                params.append(round(float(max(0.1, min(10.0, sample_weight))), 2))
            if correction_delta is not None:
                sets.append("correction_delta = ?")
                params.append(round(float(max(0.0, min(1.0, correction_delta))), 4))
            if sets:
                params.append(filename)
                conn.execute(
                    f"UPDATE sample_flywheel SET {', '.join(sets)} WHERE image_name = ?",
                    params,
                )
                conn.commit()
        return self.get_sample_meta(filename) or {"filename": filename}

    def get_sample_meta(self, filename: str) -> dict[str, Any] | None:
        with self._get_connection() as conn:
            row = conn.execute(
                """
                SELECT image_name, project_id, model_tag, error_score, uncertainty_score,
                       priority_score, correction_delta, sample_weight, is_dagger,
                       is_gold_val, is_pseudo, error_flags, pred_summary, scanned_at,
                       (embedding IS NOT NULL) AS has_embedding
                FROM sample_flywheel WHERE image_name = ?
                """,
                (filename,),
            ).fetchone()
            return self._row_to_dict(row) if row else None

    def get_project_overview(self, project_id: int) -> dict[str, Any]:
        with self._get_connection() as conn:
            s_agg = conn.execute(
                """
                SELECT COUNT(*) AS total,
                       COALESCE(SUM(CASE WHEN is_labeled = 1 THEN 1 ELSE 0 END), 0) AS labeled
                FROM samples WHERE project_id = ?
                """,
                (project_id,),
            ).fetchone()
            err_pred, err_params = build_flywheel_pool_clause("error", "s", "f")
            unc_pred, _ = build_flywheel_pool_clause("uncertainty", "s", "f")
            cor_pred, _ = build_flywheel_pool_clause("correction", "s", "f")
            flag_keys = ("class_mismatch", "unlabeled_obj", "missed_box", "traj_drift", "missing_traj")
            flag_cols = ", ".join(
                f"COALESCE(SUM(CASE WHEN {err_pred} AND f.error_flags LIKE '%\"{k}%' "
                f"THEN 1 ELSE 0 END), 0) AS flag_{k}"
                for k in flag_keys
            )
            hi_cond = f"s.is_labeled = 1 AND f.error_score >= {HIGH_ERROR_THRESHOLD}"
            cr_cond = f"s.is_labeled = 1 AND f.error_score >= {CRITICAL_ERROR_THRESHOLD}"
            fw_agg = conn.execute(
                f"""
                SELECT
                    COUNT(*) AS scanned,
                    COALESCE(SUM(CASE WHEN f.embedding IS NOT NULL THEN 1 ELSE 0 END), 0) AS embedded,
                    COALESCE(SUM(CASE WHEN {err_pred} THEN 1 ELSE 0 END), 0) AS suspected_errors,
                    COALESCE(SUM(CASE WHEN {hi_cond} THEN 1 ELSE 0 END), 0) AS high_errors,
                    COALESCE(SUM(CASE WHEN {cr_cond} THEN 1 ELSE 0 END), 0) AS critical_errors,
                    {flag_cols},
                    COALESCE(SUM(CASE WHEN {unc_pred} THEN 1 ELSE 0 END), 0) AS high_uncertainty,
                    COALESCE(SUM(CASE WHEN {cor_pred} THEN 1 ELSE 0 END), 0) AS corrected_count,
                    COALESCE(SUM(CASE WHEN f.is_dagger = 1 THEN 1 ELSE 0 END), 0) AS dagger_count,
                    COALESCE(SUM(CASE WHEN f.is_gold_val = 1 THEN 1 ELSE 0 END), 0) AS gold_val_count,
                    COALESCE(SUM(CASE WHEN f.is_pseudo = 1 THEN 1 ELSE 0 END), 0) AS pseudo_count,
                    COALESCE(AVG(f.error_score), 0.0) AS mean_error,
                    COALESCE(AVG(f.uncertainty_score), 0.0) AS mean_uncertainty,
                    COALESCE(AVG(f.sample_weight), 1.0) AS mean_weight,
                    MAX(f.model_tag) AS model_tag,
                    MAX(f.scanned_at) AS last_scanned_at
                FROM sample_flywheel f
                JOIN samples s ON s.image_name = f.image_name AND s.project_id = f.project_id
                WHERE f.project_id = ?
                """,
                [*err_params, *(err_params * len(flag_keys)), project_id],
            ).fetchone()
            return {
                "project_id": project_id,
                "total_samples": int(s_agg["total"] or 0),
                "labeled_samples": int(s_agg["labeled"] or 0),
                "unlabeled_samples": int((s_agg["total"] or 0) - (s_agg["labeled"] or 0)),
                "scanned_samples": int(fw_agg["scanned"] or 0),
                "embedded_samples": int(fw_agg["embedded"] or 0),
                "suspected_errors": int(fw_agg["suspected_errors"] or 0),
                "high_errors": int(fw_agg["high_errors"] or 0),
                "critical_errors": int(fw_agg["critical_errors"] or 0),
                "error_flag_counts": {k: int(fw_agg[f"flag_{k}"] or 0) for k in flag_keys},
                "high_uncertainty": int(fw_agg["high_uncertainty"] or 0),
                "corrected_count": int(fw_agg["corrected_count"] or 0),
                "dagger_count": int(fw_agg["dagger_count"] or 0),
                "gold_val_count": int(fw_agg["gold_val_count"] or 0),
                "pseudo_count": int(fw_agg["pseudo_count"] or 0),
                "mean_error": round(float(fw_agg["mean_error"] or 0.0), 4),
                "mean_uncertainty": round(float(fw_agg["mean_uncertainty"] or 0.0), 4),
                "mean_weight": round(float(fw_agg["mean_weight"] or 1.0), 2),
                "model_tag": fw_agg["model_tag"] or "",
                "last_scanned_at": fw_agg["last_scanned_at"],
            }

    def count_ranked_queue(
        self,
        project_id: int,
        mode: str = "error",
        *,
        min_error: float | None = None,
        error_flag: str | None = None,
    ) -> int:
        pool_sql, pool_params = build_flywheel_pool_clause(
            mode, sample_alias="s", fw_alias="f", min_error=min_error, error_flag=error_flag
        )
        where_extra = f"AND {pool_sql}" if pool_sql else ""
        sql = (
            f"SELECT COUNT(*) FROM samples s "
            f"LEFT JOIN sample_flywheel f ON f.image_name = s.image_name "
            f"WHERE s.project_id = ? {where_extra}"
        )
        with self._get_connection() as conn:
            row = conn.execute(sql, [project_id, *pool_params]).fetchone()
            return int(row[0] or 0)

    def list_ranked_queue(
        self,
        project_id: int,
        mode: str = "error",
        limit: int = 60,
        offset: int = 0,
        *,
        min_error: float | None = None,
        error_flag: str | None = None,
    ) -> list[dict[str, Any]]:
        pool_sql, pool_params = build_flywheel_pool_clause(
            mode, sample_alias="s", fw_alias="f", min_error=min_error, error_flag=error_flag
        )
        where_extra = f"AND {pool_sql}" if pool_sql else ""
        order_col = build_flywheel_order_clause(mode, sample_alias="s", fw_alias="f")

        sql = f"""
            SELECT s.image_name, s.project_id, s.is_labeled, s.data AS label_data,
                   COALESCE(f.model_tag, '') AS model_tag,
                   COALESCE(f.error_score, 0.0) AS error_score,
                   COALESCE(f.uncertainty_score, 0.0) AS uncertainty_score,
                   COALESCE(f.priority_score, 0.0) AS priority_score,
                   COALESCE(f.correction_delta, 0.0) AS correction_delta,
                   COALESCE(f.sample_weight, 1.0) AS sample_weight,
                   COALESCE(f.is_dagger, 0) AS is_dagger,
                   COALESCE(f.is_gold_val, 0) AS is_gold_val,
                   COALESCE(f.is_pseudo, 0) AS is_pseudo,
                   COALESCE(f.error_flags, '[]') AS error_flags,
                   COALESCE(f.pred_summary, '{{}}') AS pred_summary,
                   f.scanned_at,
                   (f.embedding IS NOT NULL) AS has_embedding
            FROM samples s
            LEFT JOIN sample_flywheel f ON f.image_name = s.image_name
            WHERE s.project_id = ? {where_extra}
            ORDER BY {order_col}
            LIMIT ? OFFSET ?
        """
        with self._get_connection() as conn:
            rows = conn.execute(sql, [project_id, *pool_params, limit, offset]).fetchall()
            out = []
            for row in rows:
                item = self._row_to_dict(row)
                item["is_labeled"] = bool(row["is_labeled"])
                item["data"] = row["label_data"]
                out.append(item)
            return out

    def get_project_embeddings(
        self, project_id: int, include_unlabeled: bool = True
    ) -> list[tuple[str, bytes]]:
        label_clause = "" if include_unlabeled else "AND s.is_labeled = 1"
        with self._get_connection() as conn:
            rows = conn.execute(
                f"""
                SELECT f.image_name, f.embedding
                FROM sample_flywheel f
                JOIN samples s ON s.image_name = f.image_name
                WHERE f.project_id = ? AND f.embedding IS NOT NULL {label_clause}
                """,
                (project_id,),
            ).fetchall()
            return [(str(r["image_name"]), bytes(r["embedding"])) for r in rows]

    def get_embedding(self, filename: str) -> bytes | None:
        with self._get_connection() as conn:
            row = conn.execute(
                "SELECT embedding FROM sample_flywheel WHERE image_name = ?", (filename,)
            ).fetchone()
            return bytes(row["embedding"]) if row and row["embedding"] else None

    def get_scanned_filenames(self, project_id: int, model_tag: str) -> set[str]:
        with self._get_connection() as conn:
            rows = conn.execute(
                "SELECT image_name FROM sample_flywheel "
                "WHERE project_id = ? AND model_tag = ? AND embedding IS NOT NULL",
                (project_id, model_tag),
            ).fetchall()
            return {str(r["image_name"]) for r in rows}

    def set_gold_val_batch(
        self, project_id: int, filenames: list[str], replace: bool = False
    ) -> int:
        with self._get_connection() as conn:
            if replace:
                conn.execute(
                    "UPDATE sample_flywheel SET is_gold_val = 0 WHERE project_id = ?",
                    (project_id,),
                )
            for fn in filenames:
                conn.execute(
                    """
                    INSERT INTO sample_flywheel (image_name, project_id, is_gold_val)
                    VALUES (?, ?, 1)
                    ON CONFLICT(image_name) DO UPDATE SET is_gold_val = 1
                    """,
                    (fn, project_id),
                )
            conn.commit()
        return len(filenames)

    def get_batch_sample_details(
        self, filenames: list[str], include_data: bool = True
    ) -> dict[str, dict[str, Any]]:
        """Batch fetch sample & flywheel metadata (eliminates N+1 queries on large slices)."""
        if not filenames:
            return {}
        data_col = "s.data AS label_data," if include_data else "NULL AS label_data,"
        out: dict[str, dict[str, Any]] = {}
        with self._get_connection() as conn:
            for i in range(0, len(filenames), 500):
                chunk = filenames[i : i + 500]
                ph = ",".join("?" for _ in chunk)
                rows = conn.execute(
                    f"""
                    SELECT s.image_name, s.is_labeled, {data_col}
                           COALESCE(f.error_score, 0.0) AS error_score,
                           COALESCE(f.uncertainty_score, 0.0) AS uncertainty_score,
                           COALESCE(f.is_dagger, 0) AS is_dagger,
                           COALESCE(f.is_gold_val, 0) AS is_gold_val,
                           COALESCE(f.error_flags, '[]') AS error_flags
                    FROM samples s
                    LEFT JOIN sample_flywheel f ON f.image_name = s.image_name
                    WHERE s.image_name IN ({ph})
                    """,
                    chunk,
                ).fetchall()
                for r in rows:
                    try:
                        flags = json.loads(r["error_flags"] or "[]")
                    except Exception:
                        flags = []
                    out[str(r["image_name"])] = {
                        "is_labeled": bool(r["is_labeled"]),
                        "data": r["label_data"] if include_data else None,
                        "error_score": round(float(r["error_score"] or 0.0), 4),
                        "uncertainty_score": round(float(r["uncertainty_score"] or 0.0), 4),
                        "is_dagger": bool(r["is_dagger"]),
                        "is_gold_val": bool(r["is_gold_val"]),
                        "error_flags": flags,
                    }
        return out

    def get_export_metadata_map(self, project_id: int) -> dict[str, dict[str, Any]]:
        """Fetch weights and pool flags for all samples in a project during dataset export."""
        with self._get_connection() as conn:
            rows = conn.execute(
                """
                SELECT image_name, sample_weight, correction_delta, error_score,
                       uncertainty_score, is_dagger, is_gold_val, is_pseudo
                FROM sample_flywheel WHERE project_id = ?
                """,
                (project_id,),
            ).fetchall()
            return {
                str(r["image_name"]): {
                    "weight": float(r["sample_weight"] or 1.0),
                    "correction_delta": float(r["correction_delta"] or 0.0),
                    "error_score": float(r["error_score"] or 0.0),
                    "uncertainty_score": float(r["uncertainty_score"] or 0.0),
                    "is_dagger": bool(r["is_dagger"]),
                    "is_gold_val": bool(r["is_gold_val"]),
                    "is_pseudo": bool(r["is_pseudo"]),
                }
                for r in rows
            }

    @staticmethod
    def _row_to_dict(row: Any) -> dict[str, Any]:
        try:
            flags = json.loads(row["error_flags"] or "[]")
        except Exception:
            flags = []
        try:
            summary = json.loads(row["pred_summary"] or "{}")
        except Exception:
            summary = {}
        return {
            "filename": row["image_name"],
            "project_id": int(row["project_id"]),
            "model_tag": row["model_tag"] or "",
            "error_score": round(float(row["error_score"] or 0.0), 4),
            "uncertainty_score": round(float(row["uncertainty_score"] or 0.0), 4),
            "priority_score": round(float(row["priority_score"] or 0.0), 4),
            "correction_delta": round(float(row["correction_delta"] or 0.0), 4),
            "sample_weight": round(float(row["sample_weight"] or 1.0), 2),
            "is_dagger": bool(row["is_dagger"]),
            "is_gold_val": bool(row["is_gold_val"]),
            "is_pseudo": bool(row["is_pseudo"]),
            "error_flags": flags,
            "pred_summary": summary,
            "has_embedding": bool(row["has_embedding"]),
            "scanned_at": row["scanned_at"],
        }
