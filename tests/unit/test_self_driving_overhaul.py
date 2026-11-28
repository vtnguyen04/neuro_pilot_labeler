"""Unit & integration tests for self-driving multi-mode labeler overhaul."""

from __future__ import annotations

import json
from pathlib import Path

from PIL import Image

from app.domain.models.label import LabelData
from app.domain.models.project import Project
from app.domain.models.sample import Sample
from app.domain.services.annotation_service import AnnotationService
from app.domain.services.project_service import ProjectService
from app.domain.services.version_service import VersionService
from app.exporters import EXPORTER_REGISTRY
from app.repositories.project_repository import ProjectRepository
from app.repositories.sample_repository import SampleRepository
from app.repositories.version_repository import VersionRepository
from app.schemas.label import LabelUpdate, PropagateRequest


def test_label_data_heals_legacy_and_supports_all_six_primitives():
    legacy = {"command": 1, "bboxes": [[0.5, 0.5, 0.2, 0.2]], "categories": [2], "waypoints": [[0.5, 0.9]]}
    healed = LabelData.create_and_heal(legacy)
    assert healed.command == 1
    assert len(healed.bboxes) == 1 and healed.bboxes[0].category == 2
    assert healed.polylines == [] and healed.polygons == []
    assert healed.scene_attributes.weather == "clear"

    rich = LabelData.create_and_heal(
        {
            "command": 4,
            "bboxes": [{"cx": 0.5, "cy": 0.5, "w": 0.2, "h": 0.2, "category": 0, "is_cipo": True, "track_id": 7}],
            "polylines": [{"id": "l1", "lane_type": "left_ego", "style": "dashed", "points": [[0.2, 0.9], [0.4, 0.5]]}],
            "polygons": [
                {
                    "id": "p1",
                    "category": 0,
                    "label": "drivable_ego",
                    "points": [[0.2, 0.9], [0.8, 0.9], [0.5, 0.5]],
                }
            ],
            "scene_attributes": {"weather": "rain", "time_of_day": "night", "cipo_distance_m": 18.5},
        }
    )
    assert rich.bboxes[0].is_cipo is True and rich.bboxes[0].track_id == 7
    assert len(rich.polylines) == 1 and rich.polylines[0].lane_type == "left_ego"
    assert len(rich.polygons) == 1 and len(rich.polygons[0].points) == 3
    assert rich.scene_attributes.weather == "rain" and rich.scene_attributes.cipo_distance_m == 18.5
    assert rich.has_annotations()


def test_presets_propagation_filters_and_all_six_exporters(tmp_path: Path, monkeypatch):
    from app.core.config import Config

    monkeypatch.setattr(Config, "EXPORT_DIR", tmp_path / "exports")
    monkeypatch.setattr(Config, "DATA_DIR", tmp_path / "data")
    db_path = str(tmp_path / "studio.db")

    p_repo = ProjectRepository(db_path)
    s_repo = SampleRepository(db_path)
    v_repo = VersionRepository(db_path)
    p_svc = ProjectService(p_repo, s_repo)
    a_svc = AnnotationService(s_repo, p_repo)

    pid = p_svc.create_project("Auto Highway", preset="e2e_driving", classes=["Car", "Truck"])
    proj = p_svc.get_project(pid)
    assert isinstance(proj, Project)
    assert proj.preset == "e2e_driving" and "lane" in proj.modes and "trajectory" in proj.modes

    img1 = tmp_path / "frame_001.jpg"
    img2 = tmp_path / "frame_002.jpg"
    Image.new("RGB", (640, 320), (40, 60, 80)).save(img1)
    Image.new("RGB", (640, 320), (45, 65, 85)).save(img2)
    s_repo.add_sample(Sample(filename="frame_001.jpg", image_path=str(img1), project_id=pid))
    s_repo.add_sample(Sample(filename="frame_002.jpg", image_path=str(img2), project_id=pid))

    a_svc.update_label(
        "frame_001.jpg",
        LabelUpdate(
            command=1,
            bboxes=[{"cx": 0.5, "cy": 0.5, "w": 0.15, "h": 0.2, "category": 0, "track_id": 1, "is_cipo": True}],
            waypoints=[{"x": 0.5, "y": 0.9}, {"x": 0.5, "y": 0.5}],
            polylines=[
                {
                    "id": "lane_0",
                    "lane_type": "left_ego",
                    "style": "solid",
                    "points": [{"x": 0.3, "y": 0.9}, {"x": 0.45, "y": 0.5}],
                }
            ],
            polygons=[
                {
                    "id": "poly_0",
                    "category": 0,
                    "label": "drivable_ego",
                    "points": [{"x": 0.2, "y": 0.9}, {"x": 0.8, "y": 0.9}, {"x": 0.5, "y": 0.5}],
                }
            ],
            scene_attributes={"weather": "rain", "time_of_day": "dusk", "road_type": "highway"},
        ),
    )

    # Propagate annotations to frame_002
    prop = a_svc.propagate_label("frame_002.jpg", PropagateRequest(source_filename="frame_001.jpg"))
    assert prop["status"] == "success" and len(prop["polylines"]) == 1 and len(prop["bboxes"]) == 1

    # Verify extended filters & analytics
    rain_samples = s_repo.get_all_samples(project_id=pid, has_lanes=True, has_polygons=True, weather="rain")
    assert len(rain_samples) == 2
    analytics = p_svc.get_analytics(pid)
    assert analytics["total_polylines"] == 2 and analytics["total_polygons"] == 2
    assert analytics["weather_distribution"][0]["name"] == "rain"

    # Verify all 6 registered dataset exporters execute cleanly
    class _DummyStorage:
        def resolve_file_path(self, filename, uri=None):
            return Path(uri) if uri else None

    v_svc = VersionService(v_repo, s_repo, p_repo, _DummyStorage())
    formats = [f["id"] for f in EXPORTER_REGISTRY.describe_all()]
    assert set(formats) == {
        "yolo_e2e",
        "yolo_det",
        "yolo_seg",
        "neuropilot_e2e",
        "coco_json",
        "lane_culane",
        "openpilot_plan",
    }

    for fmt in formats:
        res = v_svc.publish_version(f"v_{fmt}", "test", pid, 1.0, 0.0, 0.0, export_format=fmt)
        assert res["status"] == "published" and res["sample_count"] == 2
        out_dir = Path(res["path"])
        if fmt == "neuropilot_e2e":
            rows = [json.loads(line) for line in (out_dir / "train.jsonl").read_text().splitlines()]
            assert len(rows) == 2 and rows[0]["scene_attributes"]["weather"] == "rain"
        elif fmt == "coco_json":
            coco = json.loads((out_dir / "annotations/instances_train.json").read_text())
            assert len(coco["images"]) == 2 and coco["annotations"][0]["attributes"]["is_cipo"] is True
        elif fmt == "lane_culane":
            assert (out_dir / "train/labels/frame_001.lines.txt").is_file()
        elif fmt == "openpilot_plan":
            assert (out_dir / "train_plans.npz").is_file() and (out_dir / "manifest.yaml").is_file()
        else:
            assert (out_dir / "data.yaml").is_file()


def test_api_presets_formats_and_assist_endpoints(client):
    presets = client.get("/api/v1/labels/presets")
    assert presets.status_code == 200 and len(presets.json()) >= 5

    formats = client.get("/api/v1/versions/formats")
    assert formats.status_code == 200 and len(formats.json()) == 7

    models = client.get("/api/v1/assist/models")
    assert models.status_code == 200 and any(m["id"] == "autospeed2" for m in models.json())
