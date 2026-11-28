"""Unit tests for C2 Clamped Cubic B-Spline evaluation, fitting, and bulk project migration."""

from __future__ import annotations

import json
import math
import sqlite3

from app.domain.services.annotation_service import AnnotationService
from app.repositories.project_repository import ProjectRepository
from app.repositories.sample_repository import SampleRepository
from app.schemas.label import ResampleTrajectoriesRequest
from app.utils.camera_anchor import is_protected_manual_edit, is_start_already_anchored
from app.utils.spline import (
    anchor_trajectory_start,
    fit_bspline_handles,
    resample_trajectory,
    sample_bspline,
)


def test_bspline_s_curve_c2_smooth_and_uniform_arc_length():
    s_curve = [
        {"x": 0.50, "y": 0.92},
        {"x": 0.40, "y": 0.78},
        {"x": 0.28, "y": 0.64},
        {"x": 0.52, "y": 0.52},
        {"x": 0.70, "y": 0.42},
        {"x": 0.58, "y": 0.30},
    ]
    for target in (33, 53):
        pts = sample_bspline(s_curve, num_points=target)
        assert len(pts) == target
        # Clamped endpoints must match P0 and Pn exactly
        assert math.hypot(pts[0]["x"] - 0.50, pts[0]["y"] - 0.92) < 1e-4
        assert math.hypot(pts[-1]["x"] - 0.58, pts[-1]["y"] - 0.30) < 1e-4
        segs = [
            math.hypot(pts[i + 1]["x"] - pts[i]["x"], pts[i + 1]["y"] - pts[i]["y"])
            for i in range(len(pts) - 1)
        ]
        assert max(segs) / max(min(segs), 1e-9) < 1.12


def test_bspline_suppresses_handle_zigzag():
    # Intentionally bumpy 6-pt control polygon (like the user's screenshot) -> B-spline stays C2 smooth
    bumpy = [
        {"x": 0.62, "y": 0.90},
        {"x": 0.48, "y": 0.78},
        {"x": 0.44, "y": 0.68},
        {"x": 0.28, "y": 0.56},
        {"x": 0.24, "y": 0.44},
        {"x": 0.08, "y": 0.14},
    ]
    pts = sample_bspline(bumpy, num_points=33)
    # Check smooth turning angle between consecutive segments (no sharp corner > 18 deg)
    max_turn_deg = 0.0
    for i in range(1, len(pts) - 1):
        v1 = (pts[i]["x"] - pts[i - 1]["x"], pts[i]["y"] - pts[i - 1]["y"])
        v2 = (pts[i + 1]["x"] - pts[i]["x"], pts[i + 1]["y"] - pts[i]["y"])
        n1, n2 = math.hypot(*v1), math.hypot(*v2)
        if n1 > 1e-6 and n2 > 1e-6:
            cos_a = max(-1.0, min(1.0, (v1[0] * v2[0] + v1[1] * v2[1]) / (n1 * n2)))
            max_turn_deg = max(max_turn_deg, math.degrees(math.acos(cos_a)))
    assert max_turn_deg < 12.0, f"B-spline produced sharp kink: {max_turn_deg:.2f} deg"


def test_resample_adaptive_4_to_6_handles_and_preserves_bspline():
    turn_10 = sample_bspline(
        [{"x": 0.5, "y": 0.92}, {"x": 0.52, "y": 0.70}, {"x": 0.66, "y": 0.52}, {"x": 0.84, "y": 0.48}],
        num_points=10,
    )
    wps_33, handles, dev = resample_trajectory(turn_10, [], num_waypoints=33, fit_handles=True, num_handles=4)
    assert len(wps_33) == 33
    assert len(handles) == 4  # Simple turn cleanly fits in 4 B-spline handles!
    assert dev < 0.002

    # Re-resampling 33 -> 53 preserves existing B-spline handles identically
    wps_53, handles_preserved, _ = resample_trajectory(
        wps_33, handles, num_waypoints=53, fit_handles=True, num_handles=4
    )
    assert len(wps_53) == 53
    assert handles_preserved == handles


def test_annotation_service_bulk_resample_project(tmp_path):
    db = str(tmp_path / "bulk.db")
    proj_repo = ProjectRepository(db)
    proj_repo._init_db()
    sample_repo = SampleRepository(db)
    sample_repo._init_db()

    pts_10 = [{"x": 0.5 + 0.02 * i, "y": 0.9 - 0.05 * i} for i in range(10)]
    with sqlite3.connect(db) as conn:
        conn.execute("INSERT INTO projects (id, name) VALUES (1, 'BFMC')")
        conn.execute(
            "INSERT INTO samples (image_name, image_path, project_id, data, is_labeled) VALUES (?, ?, ?, ?, ?)",
            ("frame1.jpg", "f1.jpg", 1, json.dumps({"command": 2, "waypoints": pts_10, "control_points": []}), 1),
        )
        conn.execute(
            "INSERT INTO samples (image_name, image_path, project_id, data, is_labeled) VALUES (?, ?, ?, ?, ?)",
            ("empty.jpg", "f2.jpg", 1, json.dumps({"command": 0, "waypoints": [], "control_points": []}), 0),
        )
        conn.commit()

    svc = AnnotationService(sample_repo, proj_repo)
    res = svc.resample_project_trajectories(
        1, ResampleTrajectoriesRequest(num_waypoints=33, fit_handles=True, num_handles=4)
    )
    assert res["updated"] == 1
    assert res["skipped"] == 1
    assert res["num_waypoints"] == 33

    s1 = sample_repo.get_sample("frame1.jpg")
    assert s1 is not None
    assert len(s1.label_data.waypoints) == 33
    assert len(s1.label_data.control_points) == 4
    assert len(fit_bspline_handles(s1.label_data.waypoints, 6)) == 6


def test_anchor_trajectory_trims_inside_hood_and_preserves_far_end():
    # Trajectory starting deep inside car chassis (x=0.38, y=0.93) going up to lane (0.48, 0.45)
    inside_hood = [{"x": 0.38 + 0.10 * (i / 32), "y": 0.93 - 0.48 * (i / 32)} for i in range(33)]
    wps, cps, _ = anchor_trajectory_start(inside_hood, anchor_x=0.50, anchor_y=0.78, num_waypoints=33)
    assert len(wps) == 33
    assert 4 <= len(cps) <= 6
    assert math.hypot(wps[0]["x"] - 0.50, wps[0]["y"] - 0.78) < 1e-5
    assert math.hypot(cps[0]["x"] - 0.50, cps[0]["y"] - 0.78) < 1e-5
    # Far endpoint stays anchored on road
    assert math.hypot(wps[-1]["x"] - 0.48, wps[-1]["y"] - 0.45) < 0.006


def test_anchor_trajectory_high_start_prepends_smooth_leadin():
    # Starts high on road (y=0.62) turning right
    high_road = [{"x": 0.44 + 0.25 * (i / 19) ** 2, "y": 0.62 - 0.22 * (i / 19)} for i in range(20)]
    wps, cps, _ = anchor_trajectory_start(high_road, anchor_x=0.50, anchor_y=0.78, num_waypoints=33)
    assert len(wps) == 33
    assert wps[0] == {"x": 0.5, "y": 0.78}
    assert math.hypot(wps[-1]["x"] - 0.69, wps[-1]["y"] - 0.40) < 0.01


def test_protected_manual_edit_and_already_good_guards():
    assert is_protected_manual_edit("2026-11-27 14:55:10") is True
    assert is_protected_manual_edit("2026-11-27 15:43:22") is True
    assert is_protected_manual_edit("2026-11-27 15:21:10") is False
    assert is_protected_manual_edit("2026-07-27 18:32:00") is False

    good_wps = [{"x": 0.51, "y": 0.76}, {"x": 0.50, "y": 0.45}]
    bad_deep = [{"x": 0.50, "y": 0.92}, {"x": 0.50, "y": 0.45}]
    bad_off = [{"x": 0.38, "y": 0.78}, {"x": 0.50, "y": 0.45}]
    assert is_start_already_anchored(good_wps, 0.50, 0.78) is True
    assert is_start_already_anchored(bad_deep, 0.50, 0.78) is False
    assert is_start_already_anchored(bad_off, 0.50, 0.78) is False
