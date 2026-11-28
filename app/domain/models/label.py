"""Core self-driving annotation domain models with backward-compatible healing."""

from __future__ import annotations

import json
from typing import Any

from pydantic import BaseModel, Field


class BBox(BaseModel):
    cx: float
    cy: float
    w: float
    h: float
    category: int
    id: str | None = None
    track_id: int | None = None
    confidence: float | None = None
    occluded: int = 0
    truncated: bool = False
    is_cipo: bool = False
    attributes: dict[str, Any] = Field(default_factory=dict)


class Waypoint(BaseModel):
    x: float
    y: float


class TrajectoryPoint3D(BaseModel):
    """Single 3D ego-frame trajectory sample (openpilot NED: +X forward, +Y right, +Z down)."""

    t: float
    x: float
    y: float
    z: float = 0.0
    vx: float = 0.0
    vy: float = 0.0
    yaw: float = 0.0
    yaw_rate: float = 0.0


class CameraCalibration(BaseModel):
    """Pinhole camera intrinsics & ego-to-camera extrinsics for 3D <-> 2D projection."""

    fx: float | None = None
    fy: float | None = None
    cx: float | None = None
    cy: float | None = None
    hfov_deg: float = 70.0
    cam_height_m: float = 1.22
    pitch_deg: float = 0.0
    yaw_deg: float = 0.0
    roll_deg: float = 0.0
    width: int = 0
    height: int = 0


class Polyline(BaseModel):
    """Multi-point lane line, road edge, or stop line in normalized `[0, 1]` coordinates."""

    id: str
    points: list[Waypoint] = Field(default_factory=list)
    lane_type: str = "left_ego"
    style: str = "solid"
    confidence: float | None = None


class Polygon(BaseModel):
    """Closed semantic region (drivable area, crosswalk, obstacle zone) in `[0, 1]`."""

    id: str
    points: list[Waypoint] = Field(default_factory=list)
    category: int = 0
    label: str = "drivable_ego"


class SceneAttributes(BaseModel):
    """Frame-level driving environment and telemetry metadata."""

    weather: str = "clear"
    time_of_day: str = "day"
    road_type: str = "urban"
    ego_speed_kmh: float | None = None
    curvature: float | None = None
    cipo_distance_m: float | None = None
    quality_flag: str = "ok"


def _heal_points(raw_points: Any) -> list[dict[str, float]]:
    healed: list[dict[str, float]] = []
    for pt in raw_points or []:
        if isinstance(pt, dict) and "x" in pt and "y" in pt:
            healed.append({"x": float(pt["x"]), "y": float(pt["y"])})
        elif isinstance(pt, (list, tuple)) and len(pt) >= 2:
            healed.append({"x": float(pt[0]), "y": float(pt[1])})
    return healed


def _heal_trajectory_3d(raw_pts: Any) -> list[dict[str, float]]:
    healed: list[dict[str, float]] = []
    for pt in raw_pts or []:
        if isinstance(pt, dict) and "x" in pt and "y" in pt:
            healed.append(
                {
                    "t": float(pt.get("t", 0.0)),
                    "x": float(pt["x"]),
                    "y": float(pt["y"]),
                    "z": float(pt.get("z", 0.0)),
                    "vx": float(pt.get("vx", 0.0)),
                    "vy": float(pt.get("vy", 0.0)),
                    "yaw": float(pt.get("yaw", 0.0)),
                    "yaw_rate": float(pt.get("yaw_rate", 0.0)),
                }
            )
    return healed


class LabelData(BaseModel):
    command: int = 0
    bboxes: list[BBox] = Field(default_factory=list)
    waypoints: list[Waypoint] = Field(default_factory=list)
    control_points: list[Waypoint] = Field(default_factory=list)
    trajectory_3d: list[TrajectoryPoint3D] = Field(default_factory=list)
    camera_calibration: CameraCalibration | None = None
    polylines: list[Polyline] = Field(default_factory=list)
    polygons: list[Polygon] = Field(default_factory=list)
    scene_attributes: SceneAttributes = Field(default_factory=SceneAttributes)

    def has_annotations(self) -> bool:
        """Return True when the sample carries any geometric annotation."""
        return bool(
            self.bboxes
            or self.waypoints
            or self.trajectory_3d
            or self.polylines
            or self.polygons
        )

    @classmethod
    def create_and_heal(cls, raw_data: str | dict[str, Any] | None) -> LabelData:
        if isinstance(raw_data, str):
            try:
                data = json.loads(raw_data)
            except json.JSONDecodeError:
                data = {}
        else:
            data = raw_data or {}

        raw_bboxes = data.get("bboxes", [])
        categories = data.get("categories", [])
        healed_bboxes: list[dict[str, Any]] = []
        for idx, box in enumerate(raw_bboxes or []):
            if isinstance(box, dict):
                healed_bboxes.append(box)
            elif isinstance(box, (list, tuple)) and len(box) >= 4:
                cat = categories[idx] if categories and idx < len(categories) else 0
                healed_bboxes.append(
                    {
                        "cx": box[0],
                        "cy": box[1],
                        "w": box[2],
                        "h": box[3],
                        "category": cat,
                        "id": f"heal_{idx}",
                    }
                )

        healed_polylines: list[dict[str, Any]] = []
        for idx, line in enumerate(data.get("polylines") or []):
            if isinstance(line, dict):
                healed_polylines.append(
                    {
                        "id": str(line.get("id", f"lane_{idx}")),
                        "points": _heal_points(line.get("points")),
                        "lane_type": str(line.get("lane_type", "left_ego")),
                        "style": str(line.get("style", "solid")),
                        "confidence": line.get("confidence"),
                    }
                )

        healed_polygons: list[dict[str, Any]] = []
        for idx, poly in enumerate(data.get("polygons") or []):
            if isinstance(poly, dict):
                healed_polygons.append(
                    {
                        "id": str(poly.get("id", f"poly_{idx}")),
                        "points": _heal_points(poly.get("points")),
                        "category": int(poly.get("category", 0)),
                        "label": str(poly.get("label", "drivable_ego")),
                    }
                )

        scene_raw = data.get("scene_attributes")
        scene_attr = scene_raw if isinstance(scene_raw, dict) else {}
        calib_raw = data.get("camera_calibration")
        calib = calib_raw if isinstance(calib_raw, dict) else None

        return cls(
            command=int(data.get("command", 0) or 0),
            bboxes=healed_bboxes,
            waypoints=_heal_points(data.get("waypoints")),
            control_points=_heal_points(data.get("control_points")),
            trajectory_3d=_heal_trajectory_3d(data.get("trajectory_3d")),
            camera_calibration=calib,
            polylines=healed_polylines,
            polygons=healed_polygons,
            scene_attributes=scene_attr,
        )

    def to_dict(self) -> dict[str, Any]:
        return self.model_dump()

    def to_json_str(self) -> str:
        return self.model_dump_json()

    def remove_class(self, class_id_to_remove: int) -> bool:
        modified = False
        new_boxes: list[BBox] = []
        for box in self.bboxes:
            if box.category == class_id_to_remove:
                modified = True
                continue
            if box.category > class_id_to_remove:
                box.category -= 1
                modified = True
            new_boxes.append(box)
        if modified:
            self.bboxes = new_boxes
        return modified
