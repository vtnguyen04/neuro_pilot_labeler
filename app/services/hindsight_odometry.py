"""Openpilot-style self-supervised hindsight 3D trajectory labeling & projection engine.

Coordinate Convention (Openpilot Device / Ego NED Frame):
  +X : Forward (meters)
  +Y : Right (meters)
  +Z : Down (meters) -> flat road surface lies at z_cam = +cam_height_m
  yaw: Positive clockwise (right turn) around +Z so (dx = v*cos(yaw), dy = v*sin(yaw)).
"""

from __future__ import annotations

import csv
import io
import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from app.domain.models.label import CameraCalibration, TrajectoryPoint3D, Waypoint

# Exact 33 quadratic openpilot planning horizon timestamps from 0.0s to 10.0s.
OPENPILOT_T_IDXS: tuple[float, ...] = tuple(
    round(10.0 * ((k / 32.0) ** 2), 6) for k in range(33)
)

CAMERA_PRESETS: dict[str, dict[str, Any]] = {
    "automotive_1x": {
        "id": "automotive_1x",
        "name": "Standard Car / comma 3X (1:1)",
        "cam_height_m": 1.22,
        "hfov_deg": 70.0,
        "pitch_deg": 0.0,
        "yaw_deg": 0.0,
        "roll_deg": 0.0,
    },
    "vinfast_front": {
        "id": "vinfast_front",
        "name": "SUV / VinFast Front ADAS Cam",
        "cam_height_m": 1.35,
        "hfov_deg": 60.0,
        "pitch_deg": -1.0,
        "yaw_deg": 0.0,
        "roll_deg": 0.0,
    },
    "bfmc_rc_1_10": {
        "id": "bfmc_rc_1_10",
        "name": "BFMC 1:10 Scale Autonomous Car",
        "cam_height_m": 0.14,
        "hfov_deg": 75.0,
        "pitch_deg": -8.0,
        "yaw_deg": 0.0,
        "roll_deg": 0.0,
    },
}


@dataclass
class TelemetrySample:
    timestamp: float
    speed_mps: float | None = None
    yaw_rate_rps: float | None = None
    x: float | None = None
    y: float | None = None
    z: float = 0.0
    yaw: float | None = None
    blinker: int = 0  # -1=left, 0=none, +1=right
    command: int | None = None


def _pick_float(row: dict[str, Any], keys: tuple[str, ...]) -> float | None:
    for key in keys:
        val = row.get(key)
        if val is not None and str(val).strip() != "":
            try:
                return float(val)
            except (TypeError, ValueError):
                continue
    return None


def _parse_blinker(row: dict[str, Any]) -> int:
    raw = row.get("blinker", row.get("turn_signal"))
    if raw is not None and str(raw).strip() != "":
        s = str(raw).strip().lower()
        if s in {"left", "-1", "l"}:
            return -1
        if s in {"right", "1", "r"}:
            return 1
    if str(row.get("left_blinker", row.get("leftBlinker", ""))).lower() in {"1", "true"}:
        return -1
    if str(row.get("right_blinker", row.get("rightBlinker", ""))).lower() in {"1", "true"}:
        return 1
    return 0


def parse_telemetry_log(content: bytes, filename: str = "telemetry.csv") -> list[TelemetrySample]:
    """Parse CSV, JSONL, or JSON-array driving logs into time-sorted TelemetrySample list."""
    text = content.decode("utf-8-sig").strip()
    if not text:
        return []

    rows: list[dict[str, Any]]
    suffix = Path(filename).suffix.lower()
    if suffix == ".jsonl" or (suffix != ".csv" and text.startswith("{") and "\n" in text):
        rows = [json.loads(line) for line in text.splitlines() if line.strip()]
    elif suffix == ".json" or text.startswith("["):
        parsed = json.loads(text)
        rows = parsed if isinstance(parsed, list) else parsed.get("records", [])
    else:
        rows = list(csv.DictReader(io.StringIO(text)))

    samples: list[TelemetrySample] = []
    for idx, raw in enumerate(rows):
        row = {str(k).strip().lower(): v for k, v in raw.items() if k is not None}
        ts = _pick_float(row, ("timestamp", "t", "time", "time_s", "sec"))
        if ts is None:
            ts = float(idx) * 0.05

        speed = _pick_float(row, ("speed_mps", "v_ego", "vego", "v", "speed"))
        if speed is None:
            kmh = _pick_float(row, ("speed_kmh", "ego_speed_kmh"))
            speed = (kmh / 3.6) if kmh is not None else None

        yaw_rate = _pick_float(row, ("yaw_rate", "yaw_rate_rps", "gyro_z", "wz", "omega"))
        if yaw_rate is None:
            deg_s = _pick_float(row, ("yaw_rate_dps", "yaw_rate_deg"))
            yaw_rate = math.radians(deg_s) if deg_s is not None else None

        yaw = _pick_float(row, ("yaw", "heading", "yaw_rad"))
        if yaw is None:
            yaw_deg = _pick_float(row, ("yaw_deg", "heading_deg"))
            yaw = math.radians(yaw_deg) if yaw_deg is not None else None

        cmd_val = _pick_float(row, ("command", "desire"))
        samples.append(
            TelemetrySample(
                timestamp=ts,
                speed_mps=speed,
                yaw_rate_rps=yaw_rate,
                x=_pick_float(row, ("x", "pos_x", "odom_x")),
                y=_pick_float(row, ("y", "pos_y", "odom_y")),
                z=_pick_float(row, ("z", "pos_z", "odom_z")) or 0.0,
                yaw=yaw,
                blinker=_parse_blinker(row),
                command=int(cmd_val) if cmd_val is not None else None,
            )
        )

    samples.sort(key=lambda s: s.timestamp)
    if samples and samples[0].timestamp > 1e6:
        t0 = samples[0].timestamp
        for s in samples:
            s.timestamp -= t0
    return samples


def _zero_phase_smooth(arr: np.ndarray, window: int = 5) -> np.ndarray:
    """Non-causal forward+backward moving average smoother (preserves phase & endpoints)."""
    if len(arr) < 3 or window <= 1:
        return arr.astype(np.float64, copy=True)
    w = min(window, len(arr) if len(arr) % 2 == 1 else len(arr) - 1)
    if w < 3:
        return arr.astype(np.float64, copy=True)
    kernel = np.ones(w, dtype=np.float64) / w
    pad = w // 2
    padded = np.pad(arr.astype(np.float64), (pad, pad), mode="edge")
    return np.convolve(padded, kernel, mode="valid")


def reconstruct_poses_from_telemetry(
    records: list[TelemetrySample], smooth_window: int = 5
) -> dict[str, np.ndarray]:
    """Reconstruct smoothed global 3D poses `[t, x, y, z, yaw, speed, yaw_rate, blinker]`."""
    n = len(records)
    if n < 2:
        raise ValueError("Need at least 2 telemetry samples to reconstruct trajectory.")

    ts = np.array([r.timestamp for r in records], dtype=np.float64)
    has_abs_pose = all(r.x is not None and r.y is not None for r in records)

    if has_abs_pose:
        x = _zero_phase_smooth(np.array([r.x for r in records], dtype=np.float64), smooth_window)
        y = _zero_phase_smooth(np.array([r.y for r in records], dtype=np.float64), smooth_window)
        z = _zero_phase_smooth(np.array([r.z for r in records], dtype=np.float64), smooth_window)
        dx = np.gradient(x, ts)
        dy = np.gradient(y, ts)
        speed = np.hypot(dx, dy)
        if all(r.yaw is not None for r in records):
            yaw = np.unwrap(np.array([r.yaw for r in records], dtype=np.float64))
        else:
            yaw = np.unwrap(np.arctan2(dy, np.where(np.abs(dx) + np.abs(dy) < 1e-4, 1.0, dx)))
        yaw = _zero_phase_smooth(yaw, smooth_window)
        yaw_rate = np.gradient(yaw, ts)
    else:
        speed = _zero_phase_smooth(
            np.array([r.speed_mps if r.speed_mps is not None else 0.0 for r in records]),
            smooth_window,
        )
        yaw_rate = _zero_phase_smooth(
            np.array([r.yaw_rate_rps if r.yaw_rate_rps is not None else 0.0 for r in records]),
            smooth_window,
        )
        x = np.zeros(n, dtype=np.float64)
        y = np.zeros(n, dtype=np.float64)
        z = np.zeros(n, dtype=np.float64)
        yaw = np.zeros(n, dtype=np.float64)
        # Midpoint (RK2) unicycle integration for accurate curved paths
        for i in range(n - 1):
            dt = max(0.0, ts[i + 1] - ts[i])
            v_mid = 0.5 * (speed[i] + speed[i + 1])
            w_mid = 0.5 * (yaw_rate[i] + yaw_rate[i + 1])
            yaw_mid = yaw[i] + 0.5 * w_mid * dt
            x[i + 1] = x[i] + v_mid * math.cos(yaw_mid) * dt
            y[i + 1] = y[i] + v_mid * math.sin(yaw_mid) * dt
            yaw[i + 1] = yaw[i] + w_mid * dt

    blinkers = np.array([r.blinker for r in records], dtype=np.int32)
    commands = np.array([r.command if r.command is not None else -1 for r in records], dtype=np.int32)
    return {
        "t": ts,
        "x": x,
        "y": y,
        "z": z,
        "yaw": yaw,
        "speed": speed,
        "yaw_rate": yaw_rate,
        "blinker": blinkers,
        "command": commands,
    }


def estimate_vo_poses_from_frames(
    gray_frames: list[np.ndarray],
    timestamps: list[float],
    calib: CameraCalibration,
    default_speed_mps: float = 5.0,
) -> dict[str, np.ndarray]:
    """Pure-video fallback: estimate ego yaw-rate & trajectory via KLT optical flow + Essential Matrix."""
    n = len(gray_frames)
    ts = np.asarray(timestamps, dtype=np.float64)
    if n < 2:
        raise ValueError("Need at least 2 video frames for Visual Odometry.")

    h, w = gray_frames[0].shape[:2]
    fx = calib.fx or (0.5 * w / math.tan(math.radians(calib.hfov_deg) / 2.0))
    cx = calib.cx if calib.cx is not None else w / 2.0
    cy = calib.cy if calib.cy is not None else h / 2.0
    k_mat = np.array([[fx, 0.0, cx], [0.0, fx, cy], [0.0, 0.0, 1.0]], dtype=np.float64)

    yaw_rates = np.zeros(n, dtype=np.float64)
    speeds = np.full(n, float(default_speed_mps), dtype=np.float64)

    for i in range(n - 1):
        dt = max(1e-3, ts[i + 1] - ts[i])
        pts0 = cv2.goodFeaturesToTrack(gray_frames[i], maxCorners=200, qualityLevel=0.01, minDistance=12)
        if pts0 is None or len(pts0) < 12:
            continue
        pts1, status, _ = cv2.calcOpticalFlowPyrLK(gray_frames[i], gray_frames[i + 1], pts0, None)
        if pts1 is None or status is None:
            continue
        valid = status.ravel() == 1
        p0, p1 = pts0[valid].reshape(-1, 2), pts1[valid].reshape(-1, 2)
        if len(p0) < 8:
            continue
        e_mat, mask = cv2.findEssentialMat(p0, p1, k_mat, method=cv2.RANSAC, prob=0.99, threshold=1.5)
        if e_mat is None or e_mat.shape != (3, 3):
            continue
        _, rot, _, _ = cv2.recoverPose(e_mat, p0, p1, k_mat, mask=mask)
        # Camera +Y is down, +X is right, +Z is forward -> yaw around +Y matches NED yaw around +Z
        dyaw = math.atan2(rot[0, 2], rot[2, 2])
        yaw_rates[i] = float(np.clip(-dyaw / dt, -0.8, 0.8))

    records = [
        TelemetrySample(timestamp=float(ts[i]), speed_mps=float(speeds[i]), yaw_rate_rps=float(yaw_rates[i]))
        for i in range(n)
    ]
    return reconstruct_poses_from_telemetry(records, smooth_window=5)


def extract_hindsight_plan_3d(
    track: dict[str, np.ndarray],
    frame_time: float,
    t_idxs: tuple[float, ...] = OPENPILOT_T_IDXS,
) -> tuple[list[TrajectoryPoint3D], dict[str, Any]]:
    """Transform future global poses at `frame_time + t_idxs` into ego NED frame at `frame_time`."""
    ts = track["t"]
    t_max = float(ts[-1])
    x0 = float(np.interp(frame_time, ts, track["x"]))
    y0 = float(np.interp(frame_time, ts, track["y"]))
    z0 = float(np.interp(frame_time, ts, track["z"]))
    yaw0 = float(np.interp(frame_time, ts, track["yaw"]))
    v0 = float(np.interp(frame_time, ts, track["speed"]))
    w0 = float(np.interp(frame_time, ts, track["yaw_rate"]))

    cos_y, sin_y = math.cos(-yaw0), math.sin(-yaw0)
    plan: list[TrajectoryPoint3D] = []
    for dt in t_idxs:
        tq = min(frame_time + dt, t_max)
        gx = float(np.interp(tq, ts, track["x"])) - x0
        gy = float(np.interp(tq, ts, track["y"])) - y0
        gz = float(np.interp(tq, ts, track["z"])) - z0
        gyaw = float(np.interp(tq, ts, track["yaw"])) - yaw0
        gv = float(np.interp(tq, ts, track["speed"]))
        gw = float(np.interp(tq, ts, track["yaw_rate"]))

        ex = cos_y * gx - sin_y * gy
        ey = sin_y * gx + cos_y * gy
        plan.append(
            TrajectoryPoint3D(
                t=round(dt, 4),
                x=round(ex, 4),
                y=round(ey, 4),
                z=round(gz, 4),
                vx=round(gv * math.cos(gyaw), 4),
                vy=round(gv * math.sin(gyaw), 4),
                yaw=round(gyaw, 5),
                yaw_rate=round(gw, 5),
            )
        )

    # Hindsight behavioral command inference (explicit command > blinker > geometry)
    idx0 = int(np.searchsorted(ts, frame_time))
    idx0 = min(idx0, len(ts) - 1)
    explicit_cmd = int(track["command"][idx0])
    future_mask = (ts >= frame_time) & (ts <= frame_time + 4.0)
    blinker_window = track["blinker"][future_mask]
    lat_4s = plan[min(20, len(plan) - 1)].y  # ~3.9s ahead
    dyaw_4s = plan[min(20, len(plan) - 1)].yaw

    if explicit_cmd >= 0:
        command = explicit_cmd
    elif np.any(blinker_window < 0):
        command = 1 if dyaw_4s < -0.35 else 4  # TURN_LEFT vs LANE_CHANGE_LEFT
    elif np.any(blinker_window > 0):
        command = 2 if dyaw_4s > 0.35 else 5  # TURN_RIGHT vs LANE_CHANGE_RIGHT
    elif dyaw_4s < -0.35:
        command = 1
    elif dyaw_4s > 0.35:
        command = 2
    elif lat_4s < -1.8:
        command = 4
    elif lat_4s > 1.8:
        command = 5
    else:
        command = 0

    meta = {
        "ego_speed_kmh": round(v0 * 3.6, 2),
        "curvature": round(w0 / max(abs(v0), 0.5), 5),
        "command": command,
        "horizon_available_s": round(max(0.0, t_max - frame_time), 2),
    }
    return plan, meta


def _euler_ned_to_cam(roll_deg: float, pitch_deg: float, yaw_deg: float) -> np.ndarray:
    """Rotation matrix aligning ego NED frame to calibrated camera NED axes."""
    r, p, y = map(math.radians, (roll_deg, pitch_deg, yaw_deg))
    cr, sr = math.cos(r), math.sin(r)
    cp, sp = math.cos(p), math.sin(p)
    cy, sy = math.cos(y), math.sin(y)
    rx = np.array([[1, 0, 0], [0, cr, sr], [0, -sr, cr]])
    ry = np.array([[cp, 0, -sp], [0, 1, 0], [sp, 0, cp]])
    rz = np.array([[cy, sy, 0], [-sy, cy, 0], [0, 0, 1]])
    return rx @ ry @ rz


def project_plan_3d_to_image(
    plan_3d: list[TrajectoryPoint3D],
    calib: CameraCalibration,
    img_w: int,
    img_h: int,
    max_points: int = 12,
) -> list[Waypoint]:
    """Project 3D ego-frame ground path into normalized `[0, 1]` 2D image waypoints."""
    if not plan_3d or img_w <= 0 or img_h <= 0:
        return []

    fx = calib.fx or (0.5 * img_w / math.tan(math.radians(calib.hfov_deg) / 2.0))
    fy = calib.fy or fx
    cx = calib.cx if calib.cx is not None else img_w / 2.0
    cy = calib.cy if calib.cy is not None else img_h / 2.0
    rot = _euler_ned_to_cam(calib.roll_deg, calib.pitch_deg, calib.yaw_deg)

    min_depth = max(0.25, calib.cam_height_m * 1.1)
    projected: list[Waypoint] = []
    for pt in plan_3d:
        # Road lies at +cam_height_m below optical center in NED (+Z down)
        p_ned = rot @ np.array([pt.x, pt.y, pt.z + calib.cam_height_m], dtype=np.float64)
        depth = float(p_ned[0])
        if depth < min_depth:
            continue
        u = (fx * (float(p_ned[1]) / depth) + cx) / img_w
        v = (fy * (float(p_ned[2]) / depth) + cy) / img_h
        if 0.0 <= u <= 1.0 and 0.0 <= v <= 1.0:
            projected.append(Waypoint(x=round(u, 4), y=round(v, 4)))

    if len(projected) > max_points:
        indices = np.linspace(0, len(projected) - 1, max_points, dtype=int)
        projected = [projected[i] for i in indices]
    return projected
