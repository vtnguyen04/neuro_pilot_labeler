"""Self-driving project presets and default annotation taxonomy definitions."""

from __future__ import annotations

from typing import Any

ALL_ANNOTATION_MODES: list[str] = ["bbox", "lane", "polygon", "trajectory", "scene"]

DEFAULT_COMMANDS: list[str] = [
    "FOLLOW_LANE",
    "TURN_LEFT",
    "TURN_RIGHT",
    "STRAIGHT",
    "LANE_CHANGE_LEFT",
    "LANE_CHANGE_RIGHT",
    "STOP",
]

LEGACY_DEFAULT_COMMANDS: list[str] = [
    "FOLLOW_LANE",
    "TURN_LEFT",
    "TURN_RIGHT",
    "STRAIGHT",
]

DEFAULT_LANE_TYPES: list[str] = [
    "left_ego",
    "right_ego",
    "left_outer",
    "right_outer",
    "center",
    "road_edge_left",
    "road_edge_right",
    "stop_line",
]

DEFAULT_POLYGON_CLASSES: list[str] = [
    "drivable_ego",
    "drivable_alt",
    "crosswalk",
    "sidewalk",
    "construction",
    "obstacle_zone",
]

DEFAULT_DRIVING_CLASSES: list[str] = [
    "Car",
    "Truck",
    "Bus",
    "Motorcycle",
    "Cyclist",
    "Pedestrian",
    "Traffic-Light",
    "Stop-Sign",
    "Traffic-Cone",
    "Barrier",
]

SELF_DRIVING_PRESETS: dict[str, dict[str, Any]] = {
    "full_autonomous": {
        "id": "full_autonomous",
        "name": "Full Autonomous Suite",
        "description": "All modes: 2D objects + CIPO, lanes, drivable polygons, trajectory, scene.",
        "modes": ["bbox", "lane", "polygon", "trajectory", "scene"],
        "classes": DEFAULT_DRIVING_CLASSES,
        "commands": DEFAULT_COMMANDS,
        "lane_types": DEFAULT_LANE_TYPES,
        "polygon_classes": DEFAULT_POLYGON_CLASSES,
    },
    "e2e_driving": {
        "id": "e2e_driving",
        "name": "E2E Driving Policy",
        "description": "Openpilot / LatentDrive / BFMC: objects, lanes, ego path, commands, scene.",
        "modes": ["bbox", "lane", "trajectory", "scene"],
        "classes": DEFAULT_DRIVING_CLASSES,
        "commands": DEFAULT_COMMANDS,
        "lane_types": DEFAULT_LANE_TYPES,
        "polygon_classes": DEFAULT_POLYGON_CLASSES,
    },
    "perception_2d": {
        "id": "perception_2d",
        "name": "2D Perception & CIPO",
        "description": "AutoSpeed2 / AutoDrive / YOLO: objects, track IDs, CIPO, weather/time.",
        "modes": ["bbox", "scene"],
        "classes": DEFAULT_DRIVING_CLASSES,
        "commands": LEGACY_DEFAULT_COMMANDS,
        "lane_types": DEFAULT_LANE_TYPES,
        "polygon_classes": DEFAULT_POLYGON_CLASSES,
    },
    "lane_topology": {
        "id": "lane_topology",
        "name": "Lane & Road Topology",
        "description": "AutoSteer2 / LaneNet: multi-lane polylines, road edges, ego centerline.",
        "modes": ["lane", "trajectory", "scene"],
        "classes": DEFAULT_DRIVING_CLASSES[:4],
        "commands": LEGACY_DEFAULT_COMMANDS,
        "lane_types": DEFAULT_LANE_TYPES,
        "polygon_classes": DEFAULT_POLYGON_CLASSES,
    },
    "drivable_seg": {
        "id": "drivable_seg",
        "name": "Drivable Area & Segmentation",
        "description": "Scene3D / YOLO-Seg: drivable road polygons, crosswalks, obstacles.",
        "modes": ["polygon", "bbox", "scene"],
        "classes": DEFAULT_DRIVING_CLASSES[:6],
        "commands": LEGACY_DEFAULT_COMMANDS,
        "lane_types": DEFAULT_LANE_TYPES,
        "polygon_classes": DEFAULT_POLYGON_CLASSES,
    },
}


def get_preset(preset_id: str) -> dict[str, Any]:
    """Return preset definition by ID, defaulting to `full_autonomous`."""
    return SELF_DRIVING_PRESETS.get(preset_id, SELF_DRIVING_PRESETS["full_autonomous"])
