"""Per-camera front-bumper anchor detection calibrated to user ground-truth edits."""

from __future__ import annotations

import argparse
import json
import sqlite3
from collections import Counter
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from ..core.config import Config
from ..core.storage.storage_provider import MinioStorageProvider
from ..domain.models.label import LabelData
from .spline import anchor_trajectory_start


def detect_camera_anchor(image_name: str, img_bgr: np.ndarray) -> tuple[str, float, float]:
    """Return `(camera_group, anchor_x, anchor_y)` calibrated to the exact front rim of each camera."""
    h, w = img_bgr.shape[:2]
    if "Video_19700101_080303" in image_name:
        return "v1_080303", 0.50, 0.84
    if "Video_2026" in image_name:
        return "Video_2026", 0.49, 0.79
    if any(k in image_name for k in ("video2_frame", "video1_frame", "video4_frame")):
        return "video1_2_4", 0.49, 0.79
    if "part_00" in image_name:
        return "part_00x", 0.46, 0.635
    if "Video_19700101_085820" in image_name:
        return "085820", 0.50, 0.805
    if "dataCollect" in image_name:
        return "dataCollect", 0.50, 0.77
    if (w, h) == (1640, 590):
        return "culane_1640x590", 0.50, 0.905
    if (w, h) in ((1280, 720), (960, 540)):
        return f"wide_{w}x{h}", 0.50, 0.90
    if (w, h) == (720, 480):
        patch = img_bgr[int(0.84 * h) : int(0.98 * h), int(0.35 * w) : int(0.65 * w)]
        if patch.size and float(patch.mean()) > 165.0 and float(patch.std()) < 45.0:
            return "white_hood_720x480", 0.50, 0.78
        return "road_720x480", 0.50, 0.87

    # Remaining mixed 640x640 sources: distinguish red simulator hood vs clean road / bottom-edge frames
    bot = img_bgr[int(0.82 * h) : int(0.98 * h), int(0.32 * w) : int(0.68 * w)]
    hsv = cv2.cvtColor(bot, cv2.COLOR_BGR2HSV)
    is_red = ((hsv[:, :, 0] < 18) | (hsv[:, :, 0] > 165)) & (hsv[:, :, 1] > 120) & (hsv[:, :, 2] > 120)
    if float(is_red.mean()) > 0.35:
        return "rf_red_sim_hood", 0.50, 0.835

    return "rf_clean_road", 0.50, 0.97


def detect_camera_front_y(image_name: str, img_bgr: np.ndarray) -> tuple[str, float]:
    """Backward-compatible wrapper returning `(camera_group, anchor_y)`."""
    grp, _, ay = detect_camera_anchor(image_name, img_bgr)
    return grp, ay


def is_protected_manual_edit(
    updated_at: str | None,
    protected_windows: tuple[tuple[str, str], ...] = (
        ("2026-11-27 14:44:00", "2026-11-27 15:19:59"),
        ("2026-11-27 15:23:00", "9999-12-31 23:59:59"),
    ),
) -> bool:
    """Return True if timestamp falls inside a manual user-editing window."""
    if not updated_at:
        return False
    ts = str(updated_at).strip()
    return any(lo <= ts <= hi for lo, hi in protected_windows)


def is_start_already_anchored(
    waypoints: list[Any],
    anchor_x: float = 0.50,
    anchor_y: float = 0.80,
    tol_x: float = 0.045,
    tol_y_up: float = 0.045,
    tol_y_down: float = 0.035,
) -> bool:
    """Return True when P0 is already centered and right at the car front rim."""
    if len(waypoints) < 2:
        return True
    p0 = waypoints[0]
    x0 = float(p0["x"] if isinstance(p0, dict) else p0.x)
    y0 = float(p0["y"] if isinstance(p0, dict) else p0.y)
    return abs(x0 - anchor_x) <= tol_x and (anchor_y - tol_y_up) <= y0 <= (anchor_y + tol_y_down)


def anchor_project_protected(
    db_path: str,
    project_id: int,
    minio: MinioStorageProvider,
    num_waypoints: int = 33,
    source_db_path: str | None = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Re-anchor ONLY unfixed trajectories in `project_id`, preserving 100% of manual user edits.

    When `source_db_path` is provided (e.g., `labeler.db.bak_pre_anchor`), non-manually-edited rows
    are re-anchored cleanly from their untouched original geometry (zero double-trimming) while
    every manually edited row in `db_path` stays completely untouched.
    """
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    rows = conn.execute(
        "SELECT rowid AS id, image_name, image_path, data, updated_at FROM samples WHERE project_id = ?",
        (project_id,),
    ).fetchall()

    source_data_map: dict[str, str] = {}
    if source_db_path and Path(source_db_path).exists():
        with sqlite3.connect(source_db_path) as sconn:
            source_data_map = dict(
                sconn.execute(
                    "SELECT image_name, data FROM samples WHERE project_id = ?", (project_id,)
                ).fetchall()
            )

    grp_fix: Counter[str] = Counter()
    grp_skip_good: Counter[str] = Counter()
    grp_skip_manual: Counter[str] = Counter()
    skipped_no_traj = 0
    batch: list[tuple[str, int]] = []

    for r in rows:
        if is_protected_manual_edit(r["updated_at"]):
            grp_skip_manual["manual_edit"] += 1
            continue

        raw_json = source_data_map.get(r["image_name"], r["data"])
        label = LabelData.create_and_heal(raw_json)
        if len(label.waypoints) < 2 and len(label.control_points) < 2:
            skipped_no_traj += 1
            continue

        uri = r["image_path"] or ""
        obj = uri.split("/", 3)[-1] if uri.startswith("minio://") else r["image_name"]
        raw = minio.get_object(obj)
        if not raw:
            continue
        img = cv2.imdecode(np.frombuffer(raw, dtype=np.uint8), cv2.IMREAD_COLOR)
        if img is None:
            continue

        grp, ax, ay = detect_camera_anchor(r["image_name"], img)
        if is_start_already_anchored(label.waypoints, anchor_x=ax, anchor_y=ay):
            # If restoring from source_db_path because an earlier pass altered this already-good row, restore it
            if source_db_path and raw_json != r["data"]:
                batch.append((raw_json, int(r["id"])))
            grp_skip_good[grp] += 1
            continue

        new_wps, new_cps, _ = anchor_trajectory_start(
            label.waypoints,
            label.control_points,
            anchor_x=ax,
            anchor_y=ay,
            num_waypoints=num_waypoints,
            fit_handles=True,
            num_handles=4,
        )
        data_dict = label.to_dict()
        data_dict["waypoints"] = new_wps
        data_dict["control_points"] = new_cps
        batch.append((json.dumps(data_dict), int(r["id"])))
        grp_fix[grp] += 1

    if not dry_run and batch:
        conn.executemany("UPDATE samples SET data = ? WHERE rowid = ?", batch)
        conn.commit()
    conn.close()

    return {
        "project_id": project_id,
        "dry_run": dry_run,
        "fixed": sum(grp_fix.values()),
        "skipped_manual_edits": sum(grp_skip_manual.values()),
        "skipped_already_good": sum(grp_skip_good.values()),
        "skipped_no_trajectory": skipped_no_traj,
        "fixed_by_camera": dict(grp_fix.most_common()),
        "skipped_good_by_camera": dict(grp_skip_good.most_common()),
    }


def _main() -> None:
    parser = argparse.ArgumentParser(description="Protected per-camera front-bumper trajectory anchoring.")
    parser.add_argument("--project-id", type=int, required=True)
    parser.add_argument("--num-waypoints", type=int, default=33)
    parser.add_argument("--source-db", type=str, default=None)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    minio = MinioStorageProvider(
        endpoint=Config.MINIO_ENDPOINT,
        access_key=Config.MINIO_ACCESS_KEY,
        secret_key=Config.MINIO_SECRET_KEY,
        bucket_name=Config.MINIO_BUCKET_NAME,
        secure=Config.MINIO_SECURE,
    )
    report = anchor_project_protected(
        db_path=str(Path(Config.DB_PATH)),
        project_id=args.project_id,
        minio=minio,
        num_waypoints=args.num_waypoints,
        source_db_path=args.source_db,
        dry_run=args.dry_run,
    )
    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    _main()
