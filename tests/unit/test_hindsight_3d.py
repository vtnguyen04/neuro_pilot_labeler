"""Tests for Openpilot-style 3D hindsight odometry, projection, ingest, and NPZ export."""

from __future__ import annotations

import io
import math
from pathlib import Path

import cv2
import numpy as np
from fastapi.testclient import TestClient

from app.core.config import Config
from app.domain.models.label import CameraCalibration
from app.domain.services.project_service import ProjectService
from app.domain.services.version_service import VersionService
from app.main import app
from app.repositories.project_repository import ProjectRepository
from app.repositories.sample_repository import SampleRepository
from app.repositories.version_repository import VersionRepository
from app.routers.upload_router import get_upload_service
from app.services.hindsight_odometry import (
    OPENPILOT_T_IDXS,
    extract_hindsight_plan_3d,
    parse_telemetry_log,
    project_plan_3d_to_image,
    reconstruct_poses_from_telemetry,
)
from app.services.upload_service import UploadService


class _MemoryStorage:
    def __init__(self, root: Path) -> None:
        self.root = root
        self.root.mkdir(parents=True, exist_ok=True)

    def save_file(self, content: bytes, filename: str) -> str:
        path = self.root / filename
        path.write_bytes(content)
        return str(path)

    def resolve_file_path(self, filename: str, uri: str | None = None) -> Path | None:
        return Path(uri) if uri else (self.root / filename)


def _make_synthetic_video(path: Path, num_frames: int = 40, fps: int = 10) -> Path:
    fourcc = cv2.VideoWriter_fourcc(*"MJPG")
    writer = cv2.VideoWriter(str(path), fourcc, float(fps), (320, 200))
    rng = np.random.default_rng(42)
    bg = rng.integers(30, 220, size=(200, 420, 3), dtype=np.uint8)
    for i in range(num_frames):
        shift = min(i * 2, 95)
        frame = bg[:, shift : shift + 320].copy()
        cv2.line(frame, (110, 199), (155, 95), (255, 255, 255), 2)
        cv2.line(frame, (210, 199), (165, 95), (255, 255, 255), 2)
        writer.write(frame)
    writer.release()
    return path


def test_hindsight_constant_curvature_recovery_and_pinhole_projection():
    """Verify RK2 unicycle reconstruction recovers exact 3D circular arc & valid 2D projection."""
    speed = 10.0  # m/s
    yaw_rate = 0.12  # rad/s right turn (+Y right in NED)
    lines = ["timestamp,speed_mps,yaw_rate,blinker"]
    for i in range(250):  # 12.5 seconds at 20 Hz
        t = i * 0.05
        blinker = "right" if 1.0 <= t <= 3.0 else ""
        lines.append(f"{t:.3f},{speed:.3f},{yaw_rate:.4f},{blinker}")

    records = parse_telemetry_log("\n".join(lines).encode("utf-8"), "drive.csv")
    assert len(records) == 250

    track = reconstruct_poses_from_telemetry(records, smooth_window=3)
    plan_3d, meta = extract_hindsight_plan_3d(track, frame_time=1.0)
    assert len(plan_3d) == 33
    assert math.isclose(plan_3d[-1].t, OPENPILOT_T_IDXS[-1], abs_tol=1e-3)

    # Analytical circle arc in ego NED frame: R = v / w, x(t) = R*sin(w*t), y(t) = R*(1 - cos(w*t))
    radius = speed / yaw_rate
    t_check = plan_3d[16].t  # 2.5s ahead
    exp_x = radius * math.sin(yaw_rate * t_check)
    exp_y = radius * (1.0 - math.cos(yaw_rate * t_check))
    assert abs(plan_3d[16].x - exp_x) < 0.15
    assert abs(plan_3d[16].y - exp_y) < 0.15

    assert meta["command"] == 2  # right turn inferred from blinker + dyaw > 0.35
    assert abs(meta["ego_speed_kmh"] - 36.0) < 0.5

    calib = CameraCalibration(cam_height_m=1.22, hfov_deg=70.0, pitch_deg=0.0, width=1280, height=720)
    wps = project_plan_3d_to_image(plan_3d, calib, img_w=1280, img_h=720, max_points=12)
    assert 4 <= len(wps) <= 12
    # Right turn -> farther waypoints bend toward larger u (right side of image)
    assert wps[-1].x > wps[0].x
    assert all(0.0 <= p.x <= 1.0 and 0.0 <= p.y <= 1.0 for p in wps)


def test_driving_log_ingest_and_openpilot_plan_npz_export(tmp_path: Path, monkeypatch):
    """Test full driving-log upload (telemetry + VO fallback) and openpilot_plan NPZ export."""
    monkeypatch.setattr(Config, "EXPORT_DIR", tmp_path / "exports")
    monkeypatch.setattr(Config, "DATA_DIR", tmp_path / "data")
    db_path = str(tmp_path / "hindsight.db")
    sample_repo = SampleRepository(db_path)
    project_repo = ProjectRepository(db_path)
    version_repo = VersionRepository(db_path)
    storage = _MemoryStorage(tmp_path / "imgs")

    proj_svc = ProjectService(project_repo, sample_repo)
    pid = proj_svc.create_project(name="hindsight_e2e", preset="e2e_driving")

    video_path = _make_synthetic_video(tmp_path / "run.avi", num_frames=40, fps=10)
    jsonl_rows = [
        f'{{"t": {i * 0.1:.2f}, "x": {i * 0.8:.3f}, "y": 0.0, "yaw": 0.0}}' for i in range(45)
    ]
    telemetry_bytes = "\n".join(jsonl_rows).encode("utf-8")

    orig_db = Config.DB_PATH
    Config.DB_PATH = db_path
    app.dependency_overrides[get_upload_service] = lambda: UploadService(
        sample_repo, project_repo, storage
    )
    try:
        client = TestClient(app)
        res_presets = client.get("/api/v1/upload/camera-presets")
        assert res_presets.status_code == 200
        assert len(res_presets.json()) >= 3

        # 1) Telemetry-driven hindsight auto-labeling
        res_tel = client.post(
            "/api/v1/upload/driving-log",
            data={
                "project_id": str(pid),
                "sample_rate": "5",
                "camera_preset": "automotive_1x",
                "min_horizon_s": "1.0",
            },
            files={
                "video": ("run.avi", video_path.read_bytes(), "video/x-msvideo"),
                "telemetry": ("odom.jsonl", io.BytesIO(telemetry_bytes), "application/json"),
            },
        )
        assert res_tel.status_code == 200, res_tel.text
        payload = res_tel.json()
        assert payload["mode"] == "telemetry"
        assert payload["labeled_count"] >= 5

        # 2) Pure-video Visual Odometry fallback (no telemetry attached)
        res_vo = client.post(
            "/api/v1/upload/driving-log",
            data={
                "project_id": str(pid),
                "sample_rate": "5",
                "camera_preset": "bfmc_rc_1_10",
                "default_speed_mps": "1.2",
                "min_horizon_s": "1.0",
            },
            files={"video": ("run_vo.avi", video_path.read_bytes(), "video/x-msvideo")},
        )
        assert res_vo.status_code == 200, res_vo.text
        assert res_vo.json()["mode"] == "visual_odometry"
        assert res_vo.json()["labeled_count"] >= 5

        # 3) Export openpilot_plan NPZ + JSONL and verify [N, 33, 7] tensor shape
        ver_svc = VersionService(version_repo, sample_repo, project_repo, storage)
        out = ver_svc.publish_version(
            name="op_3d_v1",
            description="hindsight test",
            project_id=pid,
            train_ratio=1.0,
            val_ratio=0.0,
            test_ratio=0.0,
            export_format="openpilot_plan",
        )
        vdir = Path(out["path"])
        npz_path = vdir / "train_plans.npz"
        assert npz_path.exists()
        pack = np.load(npz_path)
        assert pack["plan_3d"].ndim == 3
        assert pack["plan_3d"].shape[1:] == (33, 7)
        assert pack["t_idxs"].shape == (33,)
        assert float(pack["plan_3d"][:, -1, 0].max()) > 2.0  # forward displacement in meters
    finally:
        app.dependency_overrides.clear()
        Config.DB_PATH = orig_db
