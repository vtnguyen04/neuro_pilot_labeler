"""API DTO schemas reusing domain models with zero duplication."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, Field

from ..domain.models.label import (
    BBox,
    CameraCalibration,
    Polygon,
    Polyline,
    SceneAttributes,
    TrajectoryPoint3D,
    Waypoint,
)


class LabelBase(BaseModel):
    filename: str
    command: int = 0
    bboxes: list[BBox] = Field(default_factory=list)
    waypoints: list[Waypoint] = Field(default_factory=list)
    control_points: list[Waypoint] = Field(default_factory=list)
    trajectory_3d: list[TrajectoryPoint3D] = Field(default_factory=list)
    camera_calibration: CameraCalibration | None = None
    polylines: list[Polyline] = Field(default_factory=list)
    polygons: list[Polygon] = Field(default_factory=list)
    scene_attributes: SceneAttributes = Field(default_factory=SceneAttributes)
    is_labeled: bool = False


class LabelUpdate(BaseModel):
    command: int = 0
    bboxes: list[BBox] = Field(default_factory=list)
    waypoints: list[Waypoint] = Field(default_factory=list)
    control_points: list[Waypoint] | None = Field(default_factory=list)
    trajectory_3d: list[TrajectoryPoint3D] = Field(default_factory=list)
    camera_calibration: CameraCalibration | None = None
    polylines: list[Polyline] = Field(default_factory=list)
    polygons: list[Polygon] = Field(default_factory=list)
    scene_attributes: SceneAttributes = Field(default_factory=SceneAttributes)


class LabelRead(LabelBase):
    id: int
    updated_at: datetime


class VersionBase(BaseModel):
    name: str = Field(..., min_length=1)
    description: str | None = None


class VersionCreate(VersionBase):
    project_id: int
    train_ratio: float = 0.8
    val_ratio: float = 0.1
    test_ratio: float = 0.1
    resize_width: int | None = None
    resize_height: int | None = None
    export_format: str = "yolo_e2e"


class VersionRead(VersionBase):
    id: int
    project_id: int
    created_at: datetime
    sample_count: int
    path: str
    export_format: str = "yolo_e2e"


class ProjectCreate(BaseModel):
    name: str = Field(..., min_length=1)
    description: str | None = None
    preset: str = "full_autonomous"
    modes: list[str] | None = None
    classes: list[str] | None = None
    commands: list[str] | None = None
    lane_types: list[str] | None = None
    polygon_classes: list[str] | None = None


class ProjectConfigUpdate(BaseModel):
    modes: list[str] | None = None
    classes: list[str] | None = None
    commands: list[str] | None = None
    lane_types: list[str] | None = None
    polygon_classes: list[str] | None = None


class ProjectRead(ProjectCreate):
    id: int
    created_at: datetime
    sample_count: int = 0
    labeled_count: int = 0


class PropagateRequest(BaseModel):
    source_filename: str
    include_bboxes: bool = True
    include_polylines: bool = True
    include_polygons: bool = True
    include_trajectory: bool = False
    include_scene: bool = True


class AssistRequest(BaseModel):
    models: list[str] = Field(default_factory=lambda: ["pilot_mhp_v2"])
    conf_thres: float = 0.35
    command: int = 0
    include_bboxes: bool = True
    include_waypoints: bool = True
    include_depth_overlay: bool = False
    checkpoint_path: str | None = None


class ResampleTrajectoriesRequest(BaseModel):
    num_waypoints: int = Field(default=33, ge=2, le=100)
    fit_handles: bool = True
    num_handles: int = Field(default=4, ge=2, le=20)
    anchor_start: bool = False
    anchor_x: float = Field(default=0.50, ge=0.0, le=1.0)
    anchor_y: float = Field(default=0.80, ge=0.0, le=1.0)
