"""Regression tests covering filter deletion, 3D persistence, presets, ordering, and COCO seg."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

from app.core.config import Config
from app.domain.models.label import CameraCalibration, LabelData, Polygon, TrajectoryPoint3D, Waypoint
from app.domain.models.presets import DEFAULT_COMMANDS, DEFAULT_DRIVING_CLASSES
from app.domain.models.sample import Sample
from app.domain.services.annotation_service import AnnotationService
from app.domain.services.project_service import ProjectService
from app.domain.services.sample_service import SampleService
from app.domain.services.version_service import VersionService
from app.main import app
from app.repositories.project_repository import ProjectRepository
from app.repositories.sample_repository import SampleRepository
from app.repositories.version_repository import VersionRepository
from app.schemas.label import LabelUpdate
from app.services.hindsight_odometry import (
    TelemetrySample,
    extract_hindsight_plan_3d,
    reconstruct_poses_from_telemetry,
)


def test_preset_project_populates_classes_and_commands(tmp_path: Path):
    db_path = str(tmp_path / "preset.db")
    p_repo = ProjectRepository(db_path)
    s_repo = SampleRepository(db_path)
    svc = ProjectService(p_repo, s_repo)

    pid = svc.create_project(name="Auto", preset="full_autonomous")
    proj = svc.get_project(pid)
    assert proj is not None
    assert proj.classes == DEFAULT_DRIVING_CLASSES
    assert proj.commands == DEFAULT_COMMANDS


def test_delete_filtered_honors_search_weather_and_removes_disk_files(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(Config, "DATA_DIR", tmp_path / "data")
    db_path = str(tmp_path / "filter_del.db")
    p_repo = ProjectRepository(db_path)
    s_repo = SampleRepository(db_path)
    p_svc = ProjectService(p_repo, s_repo)
    s_svc = SampleService(s_repo)

    pid = p_svc.create_project("FilterTest")
    imgs = {}
    for name, weather in [("clip_bad_1.jpg", "fog"), ("clip_bad_2.jpg", "rain"), ("clip_good_1.jpg", "fog")]:
        p = tmp_path / name
        p.write_bytes(b"fake")
        imgs[name] = p
        s_repo.add_sample(
            Sample(
                filename=name,
                image_path=str(p),
                project_id=pid,
                is_labeled=True,
                label_data=LabelData(scene_attributes={"weather": weather}),
            )
        )

    # Guard: refusing unfiltered delete
    guard = s_svc.delete_samples_by_filter(project_id=pid)
    assert guard["status"] == "error"
    assert len(s_repo.get_all_samples(project_id=pid)) == 3

    # Filtered delete using both search + weather removes only matching row + its physical file
    res = s_svc.delete_samples_by_filter(project_id=pid, weather="fog", search="bad")
    assert res["status"] == "success"
    assert res["deleted_count"] == 1
    assert res["files_removed"] == 1
    assert not imgs["clip_bad_1.jpg"].exists()
    assert imgs["clip_bad_2.jpg"].exists()
    assert imgs["clip_good_1.jpg"].exists()

    remaining = [s.filename for s in s_repo.get_all_samples(project_id=pid)]
    assert remaining == ["clip_bad_2.jpg", "clip_good_1.jpg"]


def test_update_label_preserves_3d_plan_and_camera_calib(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(Config, "DATA_DIR", tmp_path / "data")
    db_path = str(tmp_path / "t3d.db")
    p_repo = ProjectRepository(db_path)
    s_repo = SampleRepository(db_path)
    p_svc = ProjectService(p_repo, s_repo)
    a_svc = AnnotationService(s_repo, p_repo)

    pid = p_svc.create_project("3DTest")
    s_repo.add_sample(Sample(filename="f001.jpg", image_path="f001.jpg", project_id=pid))

    plan = [TrajectoryPoint3D(t=0.0, x=0.0, y=0.0), TrajectoryPoint3D(t=1.0, x=8.5, y=0.2)]
    calib = CameraCalibration(cam_height_m=1.35, hfov_deg=60.0, pitch_deg=-1.0, width=1280, height=720)
    res = a_svc.update_label(
        "f001.jpg",
        LabelUpdate(
            command=1,
            waypoints=[Waypoint(x=0.5, y=0.9), Waypoint(x=0.52, y=0.6)],
            trajectory_3d=plan,
            camera_calibration=calib,
        ),
    )
    assert res["status"] == "success"
    assert res["is_labeled"] is True

    loaded = a_svc.get_sample_detail("f001.jpg")
    assert loaded is not None
    assert len(loaded["trajectory_3d"]) == 2
    assert loaded["trajectory_3d"][1]["x"] == 8.5
    assert loaded["camera_calibration"]["cam_height_m"] == 1.35


def test_command_zero_excludes_unlabeled_and_order_is_deterministic(tmp_path: Path):
    db_path = str(tmp_path / "order.db")
    p_repo = ProjectRepository(db_path)
    s_repo = SampleRepository(db_path)
    pid = ProjectService(p_repo, s_repo).create_project("OrderTest")

    s_repo.add_sample(Sample(filename="frame_003.jpg", image_path="3.jpg", project_id=pid, is_labeled=False))
    s_repo.add_sample(Sample(filename="frame_001.jpg", image_path="1.jpg", project_id=pid, is_labeled=True))
    s_repo.add_sample(Sample(filename="frame_002.jpg", image_path="2.jpg", project_id=pid, is_labeled=True))

    ordered = [s.filename for s in s_repo.get_all_samples(project_id=pid)]
    assert ordered == ["frame_001.jpg", "frame_002.jpg", "frame_003.jpg"]

    cmd0 = [s.filename for s in s_repo.get_all_samples(project_id=pid, command=0)]
    assert cmd0 == ["frame_001.jpg", "frame_002.jpg"]


def test_hindsight_lane_change_indices_match_default_commands():
    records = [
        TelemetrySample(
            timestamp=i * 0.05,
            speed_mps=10.0,
            yaw_rate_rps=0.0,
            blinker=-1 if 1.0 <= i * 0.05 <= 3.0 else 0,
        )
        for i in range(150)
    ]
    track = reconstruct_poses_from_telemetry(records, smooth_window=3)
    _, meta = extract_hindsight_plan_3d(track, frame_time=1.0)
    assert meta["command"] == DEFAULT_COMMANDS.index("LANE_CHANGE_LEFT")


def test_coco_exporter_includes_polygon_segmentations(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(Config, "EXPORT_DIR", tmp_path / "exports")
    db_path = str(tmp_path / "coco.db")
    p_repo = ProjectRepository(db_path)
    s_repo = SampleRepository(db_path)
    v_repo = VersionRepository(db_path)
    pid = ProjectService(p_repo, s_repo).create_project("CocoSeg", classes=["Car"])

    img = tmp_path / "seg.jpg"
    Image.new("RGB", (200, 100), (20, 30, 40)).save(img)
    s_repo.add_sample(
        Sample(
            filename="seg.jpg",
            image_path=str(img),
            project_id=pid,
            is_labeled=True,
            label_data=LabelData(
                polygons=[
                    Polygon(
                        id="poly_1",
                        category=0,
                        label="drivable_ego",
                        points=[Waypoint(x=0.2, y=0.9), Waypoint(x=0.8, y=0.9), Waypoint(x=0.5, y=0.5)],
                    )
                ]
            ),
        )
    )

    class _DummyStorage:
        def resolve_file_path(self, filename, uri=None):
            return Path(uri) if uri else None

    out = VersionService(v_repo, s_repo, p_repo, _DummyStorage()).publish_version(
        "v_coco", "seg test", pid, 1.0, 0.0, 0.0, export_format="coco_json"
    )
    coco = json.loads((Path(out["path"]) / "annotations/instances_train.json").read_text())
    seg_anns = [a for a in coco["annotations"] if "segmentation" in a]
    assert len(seg_anns) == 1
    assert len(seg_anns[0]["segmentation"][0]) == 6
    assert seg_anns[0]["area"] > 0


def test_api_save_missing_sample_returns_404(tmp_path: Path, monkeypatch):
    db_path = str(tmp_path / "missing.db")
    monkeypatch.setattr(Config, "DB_PATH", db_path)
    ProjectRepository(db_path)._init_db()
    SampleRepository(db_path)._init_db()

    client = TestClient(app)
    res = client.post("/api/v1/labels/does_not_exist.jpg", json={"command": 0, "bboxes": [], "waypoints": []})
    assert res.status_code == 404


def test_assist_v2_catalog_and_multitask_extraction(tmp_path: Path, monkeypatch):
    from app.services.assist_service import AssistService
    from app.services.assist_worker import _extract_multitask_output
    from app.utils.spline import fit_bspline_handles

    fake_ckpt = tmp_path / "pilot_mhp_v2.pt"
    fake_ckpt.write_bytes(b"pt")
    monkeypatch.setenv("NEUROPILOT_V2_CKPT", str(fake_ckpt))

    svc = AssistService()
    monkeypatch.setattr(svc, "_backend_ready", lambda: True)
    models = {m["id"]: m for m in svc.list_models()}
    assert "pilot_mhp_v2" in models
    assert models["pilot_mhp_v2"]["available"] is True
    assert models["pilot_mhp_v2"]["checkpoint"] == str(fake_ckpt)

    # Normalized [0, 1] detections + 33 waypoints (matching NeuroPilot v2 output)
    wps = [[0.5 + 0.002 * i, 0.9 - 0.015 * i] for i in range(33)]
    boxes, pts = _extract_multitask_output(
        {
            "detections": [
                [0.10, 0.20, 0.30, 0.50, 0.82, 4],
                [0.40, 0.40, 0.50, 0.50, 0.12, 2],  # below threshold
            ],
            "waypoints": wps,
        },
        img_w=640,
        img_h=480,
        conf_thres=0.35,
        include_bboxes=True,
        include_waypoints=True,
    )
    assert len(boxes) == 1
    assert boxes[0]["category"] == 4
    assert abs(boxes[0]["cx"] - 0.20) < 1e-4
    assert abs(boxes[0]["w"] - 0.20) < 1e-4
    assert len(pts) == 33

    # Pixel-space detections (> 1.5) normalize cleanly against img_wh
    px_boxes, no_pts = _extract_multitask_output(
        {"boxes": [[64.0, 96.0, 192.0, 240.0, 0.9, 1]], "img_wh": (640, 480)},
        img_w=640,
        img_h=480,
        conf_thres=0.5,
        include_bboxes=True,
        include_waypoints=False,
    )
    assert len(px_boxes) == 1
    assert abs(px_boxes[0]["cx"] - 0.20) < 1e-4
    assert no_pts == []

    # C2 B-spline control handles fitted cleanly
    handles = fit_bspline_handles(pts, num_handles=4)
    assert len(handles) == 4
    assert all(0.0 <= h["x"] <= 1.0 and 0.0 <= h["y"] <= 1.0 for h in handles)


def test_summary_list_and_cached_thumbnail_endpoint(tmp_path: Path, monkeypatch):
    from io import BytesIO

    from app.routers import label_router

    monkeypatch.setattr(Config, "DATA_DIR", tmp_path / "data")
    db_path = str(tmp_path / "perf.db")
    monkeypatch.setattr(Config, "DB_PATH", db_path)

    p_repo = ProjectRepository(db_path)
    s_repo = SampleRepository(db_path)
    pid = ProjectService(p_repo, s_repo).create_project("PerfTest")

    img_path = tmp_path / "frame_001.jpg"
    Image.new("RGB", (640, 480), (40, 80, 120)).save(img_path, format="JPEG")
    s_repo.add_sample(
        Sample(
            filename="frame_001.jpg",
            image_path=str(img_path),
            project_id=pid,
            is_labeled=True,
            label_data=LabelData(waypoints=[Waypoint(x=0.5, y=0.9), Waypoint(x=0.5, y=0.5)]),
        )
    )

    class _LocalOnlyStorage:
        def resolve_file_path(self, filename, sample_uri=None):
            return Path(sample_uri) if sample_uri and Path(sample_uri).is_file() else None

    app.dependency_overrides[label_router.get_storage_provider] = lambda: _LocalOnlyStorage()
    try:
        client = TestClient(app)

        # Summary endpoint omits heavy JSON label blobs
        res = client.get(f"/api/v1/labels/?project_id={pid}&summary=true")
        assert res.status_code == 200
        items = res.json()
        assert len(items) == 1
        assert items[0]["filename"] == "frame_001.jpg"
        assert items[0]["is_labeled"] is True
        assert "waypoints" not in items[0]
        assert "bboxes" not in items[0]

        # Thumbnail endpoint resizes and sets immutable cache headers
        thumb_res = client.get("/api/v1/labels/image/frame_001.jpg?w=180")
        assert thumb_res.status_code == 200
        assert "max-age=86400" in thumb_res.headers.get("cache-control", "")
        with Image.open(BytesIO(thumb_res.content)) as im:
            assert im.width == 180
            assert im.height == 135

        # Single-query stats match
        st = s_repo.get_stats(pid)
        assert st["total"] == 1
        assert st["labeled"] == 1
    finally:
        app.dependency_overrides.clear()
