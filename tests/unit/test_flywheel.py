"""Unit and integration tests covering all 6 Data Engine flywheel techniques."""

from __future__ import annotations

import base64
import json
from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient
from PIL import Image

from app.core.config import Config
from app.domain.models.label import BBox, LabelData, Waypoint
from app.domain.models.sample import Sample
from app.domain.services.project_service import ProjectService
from app.domain.services.version_service import VersionService
from app.main import app
from app.repositories.flywheel_repository import FlywheelRepository
from app.repositories.project_repository import ProjectRepository
from app.repositories.sample_repository import SampleRepository
from app.repositories.version_repository import VersionRepository
from app.services.flywheel_metrics import (
    compute_correction_delta,
    compute_label_error_score,
    compute_trajectory_curve_dist,
    compute_uncertainty_score,
    cosine_top_k,
    mhp_logits_to_entropy,
    pack_embedding,
)
from app.services.flywheel_service import FlywheelService


def test_flywheel_metrics_error_uncertainty_correction_and_cosine():
    # 1. Confident learning error score catches drift + missed/mismatched boxes
    gt = {
        "bboxes": [{"cx": 0.2, "cy": 0.2, "w": 0.1, "h": 0.1, "category": 0}],
        "waypoints": [{"x": 0.5, "y": 0.9}, {"x": 0.5, "y": 0.5}],
    }
    perfect_pred_boxes = [{"cx": 0.2, "cy": 0.2, "w": 0.1, "h": 0.1, "category": 0, "confidence": 0.9}]
    perfect_pred_wps = [{"x": 0.5, "y": 0.9}, {"x": 0.5, "y": 0.5}]
    err_ok, _, flags_ok = compute_label_error_score(gt, perfect_pred_boxes, perfect_pred_wps, True)
    assert err_ok < 0.01
    assert flags_ok == []

    bad_pred_boxes = [{"cx": 0.2, "cy": 0.2, "w": 0.1, "h": 0.1, "category": 3, "confidence": 0.9}]
    bad_pred_wps = [{"x": 0.5, "y": 0.9}, {"x": 0.7, "y": 0.5}]
    err_bad, meta_bad, flags_bad = compute_label_error_score(gt, bad_pred_boxes, bad_pred_wps, True)
    assert err_bad > 0.6
    assert meta_bad["class_mismatch"] == 1
    assert meta_bad["traj_curve_dist"] is not None and meta_bad["traj_curve_dist"] > 0.05
    assert any("traj_drift" in f for f in flags_bad)

    # 1b. Length-only difference on exact same lane must NOT trigger false alarm,
    #     while reversed path and truncated stub MUST trigger high error.
    same_lane_short = [{"x": 0.5, "y": 0.9}, {"x": 0.5, "y": 0.65}]
    err_len, meta_len, flags_len = compute_label_error_score(
        {"bboxes": [], "waypoints": gt["waypoints"]}, [], same_lane_short, True
    )
    assert meta_len["traj_curve_dist"] < 0.015
    assert err_len < 0.25
    assert not any("traj_drift" in f for f in flags_len)

    reversed_wps = [{"x": 0.5, "y": 0.5}, {"x": 0.5, "y": 0.9}]
    assert compute_trajectory_curve_dist(gt["waypoints"], reversed_wps) > 0.15
    err_rev, _, flags_rev = compute_label_error_score(
        {"bboxes": [], "waypoints": gt["waypoints"]}, [], reversed_wps, True
    )
    assert err_rev >= 0.95 and any("traj_drift" in f for f in flags_rev)

    stub_wps = [{"x": 0.5, "y": 0.9}, {"x": 0.5, "y": 0.85}]
    err_stub, _, flags_stub = compute_label_error_score(
        {"bboxes": [], "waypoints": gt["waypoints"]}, [], stub_wps, True
    )
    assert err_stub >= 0.65 and any("traj_drift" in f for f in flags_stub)

    # 2. Active learning uncertainty: uniform MHP logits -> entropy ~ 1.0, sharp -> ~ 0.0
    assert mhp_logits_to_entropy(np.zeros(5)) == 1.0
    assert mhp_logits_to_entropy(np.array([10.0, 0.0, 0.0, 0.0, 0.0])) < 0.01
    unc_high, uflags = compute_uncertainty_score(
        mhp_entropy=0.85, mode_spread=0.09, laplace_std=0.04, det_confs=[0.38, 0.42], temporal_jitter=0.03
    )
    assert unc_high > 0.7
    assert any("mhp_entropy" in f for f in uflags)

    # 3. Correction-weighted training signal
    delta_zero, wt_zero = compute_correction_delta(
        {"bboxes": perfect_pred_boxes, "waypoints": perfect_pred_wps}, gt
    )
    assert delta_zero < 0.01 and wt_zero == 1.0
    delta_big, wt_big = compute_correction_delta(
        {"bboxes": [], "waypoints": bad_pred_wps}, gt
    )
    assert delta_big > 0.7 and wt_big > 3.0

    # 4. Vectorized float16 cosine similarity search
    rng = np.random.default_rng(7)
    base = rng.standard_normal(256).astype(np.float32)
    close = base + 0.05 * rng.standard_normal(256).astype(np.float32)
    far = -base
    q = pack_embedding(base)
    ranked = cosine_top_k(
        q,
        [("seed.jpg", q), ("close.jpg", pack_embedding(close)), ("far.jpg", pack_embedding(far))],
        top_k=2,
        exclude_filename="seed.jpg",
    )
    assert ranked[0][0] == "close.jpg"
    assert ranked[0][1] > 0.95
    assert ranked[1][0] == "far.jpg"


def test_flywheel_gold_val_lock_weighted_export_and_pseudo_label(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(Config, "DATA_DIR", tmp_path / "data")
    monkeypatch.setattr(Config, "EXPORT_DIR", tmp_path / "exports")
    db_path = str(tmp_path / "fw.db")
    monkeypatch.setattr(Config, "DB_PATH", db_path)

    p_repo = ProjectRepository(db_path)
    s_repo = SampleRepository(db_path)
    v_repo = VersionRepository(db_path)
    fw_repo = FlywheelRepository(db_path)
    pid = ProjectService(p_repo, s_repo).create_project("FlywheelProj", classes=["Stop", "Car"])

    # Create 10 labeled samples + 2 unlabeled samples
    for i in range(12):
        fn = f"f_{i:03d}.jpg"
        p = tmp_path / fn
        Image.new("RGB", (160, 120), (10 + i * 10, 40, 80)).save(p)
        labeled = i < 10
        s_repo.add_sample(
            Sample(
                filename=fn,
                image_path=str(p),
                project_id=pid,
                is_labeled=labeled,
                label_data=LabelData(
                    command=i % 2,
                    bboxes=[BBox(cx=0.5, cy=0.5, w=0.2, h=0.2, category=0)] if labeled else [],
                    waypoints=[Waypoint(x=0.5, y=0.9), Waypoint(x=0.5, y=0.4)] if labeled else [],
                ),
            )
        )

    class _LocalStorage:
        def resolve_file_path(self, filename, uri=None):
            return Path(uri) if uri and Path(uri).is_file() else None

    class _MockAssist:
        def run_audit_batch(self, items, checkpoint_path=None, conf_thres=0.25):
            out = []
            for idx, it in enumerate(items):
                emb = base64.b64encode(pack_embedding(np.ones(256, dtype=np.float32) * (idx + 1))).decode()
                # First unlabeled frame is confident (accepted), second is uncertain (skipped)
                unc_ent = 0.12 if it["filename"] == "f_010.jpg" else 0.92
                out.append(
                    {
                        "filename": it["filename"],
                        "ok": True,
                        "bboxes": [{"cx": 0.5, "cy": 0.5, "w": 0.2, "h": 0.2, "category": 0, "confidence": 0.91}],
                        "waypoints": [{"x": 0.5, "y": 0.9}, {"x": 0.5, "y": 0.45}],
                        "det_confs": [0.91],
                        "mhp_entropy": unc_ent,
                        "mode_spread": 0.01 if unc_ent < 0.5 else 0.11,
                        "laplace_std": 0.01 if unc_ent < 0.5 else 0.05,
                        "embedding_b64": emb,
                    }
                )
            return out, "mock_v2.pt"

    svc = FlywheelService(fw_repo, s_repo, _LocalStorage(), _MockAssist())

    # Technique #6: Teacher Pseudo-Label accepts f_010.jpg (low unc) and skips f_011.jpg (high unc)
    pl_res = svc.run_pseudo_label(pid, max_frames=10, min_det_conf=0.75, max_uncertainty=0.35)
    assert pl_res["accepted"] == 1
    assert pl_res["skipped"] == 1
    assert fw_repo.get_sample_meta("f_010.jpg")["is_pseudo"] is True
    assert fw_repo.get_sample_meta("f_010.jpg")["sample_weight"] == 0.65

    # Technique #4: Tag f_000.jpg as DAgger Recovery (2.5x)
    svc.bulk_tag_dagger(pid, ["f_000.jpg"], is_dagger=True, weight=2.5)
    assert fw_repo.get_sample_meta("f_000.jpg")["is_dagger"] is True

    # Freeze 3 stratified Gold Val frames (must exclude DAgger & pseudo!)
    gv_res = svc.freeze_gold_val(pid, count=3, replace=True)
    assert gv_res["locked_count"] == 3
    gold_set = {
        fn for fn, meta in fw_repo.get_export_metadata_map(pid).items() if meta["is_gold_val"]
    }
    assert len(gold_set) == 3
    assert "f_000.jpg" not in gold_set
    assert "f_010.jpg" not in gold_set

    # Verify queue sorting & pool filter in SampleRepository (including error & uncertainty pools!)
    dagger_rows = s_repo.get_sample_summaries(project_id=pid, pool="dagger")
    assert [r["filename"] for r in dagger_rows] == ["f_000.jpg"]

    fw_repo.upsert_scan_batch(
        [
            {
                "image_name": "f_001.jpg",
                "project_id": pid,
                "model_tag": "mock_v2.pt",
                "error_score": 0.88,
                "uncertainty_score": 0.20,
                "priority_score": 0.88,
                "error_flags": '["traj_drift:0.060"]',
                "pred_summary": "{}",
                "embedding": None,
            },
            {
                "image_name": "f_002.jpg",
                "project_id": pid,
                "model_tag": "mock_v2.pt",
                "error_score": 0.10,
                "uncertainty_score": 0.72,
                "priority_score": 0.72,
                "error_flags": '["mhp_entropy:0.78"]',
                "pred_summary": "{}",
                "embedding": None,
            },
        ]
    )
    err_pool = s_repo.get_sample_summaries(project_id=pid, pool="error", sort_by="error")
    assert [r["filename"] for r in err_pool] == ["f_001.jpg"]
    unc_pool = s_repo.get_sample_summaries(project_id=pid, pool="uncertainty", sort_by="uncertainty")
    assert {r["filename"] for r in unc_pool} == {"f_002.jpg", "f_011.jpg"}
    overview = fw_repo.get_project_overview(pid)
    assert len(err_pool) == overview["suspected_errors"]
    assert len(unc_pool) == overview["high_uncertainty"]
    ranked_err = fw_repo.list_ranked_queue(pid, mode="error")
    assert len(ranked_err) == 1
    assert ranked_err[0]["filename"] == "f_001.jpg"
    assert ranked_err[0]["data"] and "waypoints" in ranked_err[0]["data"]

    # Export version -> verify 100% Gold Val pinned in val/ (0 in train/) + sample_weights.json written!
    pub = VersionService(v_repo, s_repo, p_repo, _LocalStorage()).publish_version(
        "v_flywheel", "weighted", pid, 0.8, 0.2, 0.0, export_format="yolo_e2e"
    )
    assert pub["gold_val_locked"] == 3
    vdir = Path(pub["path"])
    train_imgs = {p.name for p in (vdir / "train/images").glob("*")}
    val_imgs = {p.name for p in (vdir / "val/images").glob("*")}
    assert gold_set.issubset(val_imgs)
    assert gold_set.isdisjoint(train_imgs)

    weights = json.loads((vdir / "sample_weights.json").read_text())
    assert weights.get("f_000.jpg") == 2.5
    manifest = json.loads((vdir / "flywheel_manifest.json").read_text())
    assert manifest["gold_val_locked"] == 3
    assert manifest["dagger_count"] == 1

    # API smoke check for overview, severity/flag triage filters & 1:1 Studio parity
    fw_repo.upsert_scan_batch(
        [
            {
                "image_name": "f_003.jpg",
                "project_id": pid,
                "model_tag": "mock_v2.pt",
                "error_score": 0.48,
                "uncertainty_score": 0.15,
                "priority_score": 0.48,
                "error_flags": '["class_mismatch:1"]',
                "pred_summary": "{}",
                "embedding": None,
            },
        ]
    )
    client = TestClient(app)
    ov = client.get(f"/api/v1/flywheel/{pid}/overview")
    assert ov.status_code == 200
    ov_j = ov.json()
    assert ov_j["gold_val_count"] == 3
    assert ov_j["dagger_count"] == 1
    assert ov_j["pseudo_count"] == 1
    assert ov_j["suspected_errors"] == 2
    assert ov_j["critical_errors"] == 1
    assert ov_j["error_flag_counts"]["class_mismatch"] == 1

    # Critical filter (>= 0.65) returns only f_001.jpg across both flywheel & labels endpoints
    crit_q = client.get(f"/api/v1/flywheel/{pid}/queue?mode=error&min_error=0.65").json()
    crit_cnt = client.get(f"/api/v1/flywheel/{pid}/queue/count?mode=error&min_error=0.65").json()
    crit_studio = client.get(
        f"/api/v1/labels/?project_id={pid}&summary=true&pool=error&sort_by=error&min_error=0.65"
    ).json()
    assert [x["filename"] for x in crit_q] == ["f_001.jpg"]
    assert crit_cnt["count"] == 1
    assert [x["filename"] for x in crit_studio] == ["f_001.jpg"]

    # Error-flag filter returns only class_mismatch frame (f_003.jpg) across both endpoints
    cls_q = client.get(f"/api/v1/flywheel/{pid}/queue?mode=error&error_flag=class_mismatch").json()
    cls_studio = client.get(
        f"/api/v1/labels/?project_id={pid}&summary=true&pool=error&error_flag=class_mismatch"
    ).json()
    assert [x["filename"] for x in cls_q] == ["f_003.jpg"]
    assert [x["filename"] for x in cls_studio] == ["f_003.jpg"]

    # Disallowed/malicious error_flag is ignored safely
    safe_q = client.get(
        f"/api/v1/flywheel/{pid}/queue?mode=error&error_flag=bad';DROP TABLE samples;--"
    )
    assert safe_q.status_code == 200 and len(safe_q.json()) == 2


def test_visual_clusters_detect_inconsistent_labels(tmp_path: Path, monkeypatch):
    from app.services.flywheel_clusters import build_project_clusters

    db_path = str(tmp_path / "cluster.db")
    monkeypatch.setattr(Config, "DB_PATH", db_path)
    p_repo = ProjectRepository(db_path)
    s_repo = SampleRepository(db_path)
    fw_repo = FlywheelRepository(db_path)
    pid = ProjectService(p_repo, s_repo).create_project("ClusterProj", classes=["Stop", "Crosswalk"])

    # Cluster A (4 identical scene frames): INCONSISTENT (2 have Crosswalk box, 2 don't; drifting paths)
    v_a = np.zeros(256, dtype=np.float32)
    v_a[0] = 1.0
    # Cluster B (3 identical scene frames): CONSISTENT (all identical labels)
    v_b = np.zeros(256, dtype=np.float32)
    v_b[1] = 1.0

    fw_rows = []
    for i in range(4):
        fn = f"a_{i}.jpg"
        has_cw = i < 2
        s_repo.add_sample(
            Sample(
                filename=fn,
                image_path=str(tmp_path / fn),
                project_id=pid,
                is_labeled=True,
                label_data=LabelData(
                    command=0,
                    bboxes=[BBox(cx=0.5, cy=0.5, w=0.2, h=0.2, category=1)] if has_cw else [],
                    waypoints=[Waypoint(x=0.5, y=0.9), Waypoint(x=0.35 if has_cw else 0.65, y=0.4)],
                ),
            )
        )
        fw_rows.append(
            {
                "image_name": fn,
                "project_id": pid,
                "model_tag": "mock.pt",
                "error_score": 0.6,
                "uncertainty_score": 0.4,
                "priority_score": 0.6,
                "error_flags": "[]",
                "pred_summary": "{}",
                "embedding": pack_embedding(v_a + 0.01 * i),
            }
        )

    for i in range(3):
        fn = f"b_{i}.jpg"
        s_repo.add_sample(
            Sample(
                filename=fn,
                image_path=str(tmp_path / fn),
                project_id=pid,
                is_labeled=True,
                label_data=LabelData(
                    command=0,
                    bboxes=[BBox(cx=0.5, cy=0.5, w=0.2, h=0.2, category=0)],
                    waypoints=[Waypoint(x=0.5, y=0.9), Waypoint(x=0.5, y=0.4)],
                ),
            )
        )
        fw_rows.append(
            {
                "image_name": fn,
                "project_id": pid,
                "model_tag": "mock.pt",
                "error_score": 0.1,
                "uncertainty_score": 0.1,
                "priority_score": 0.1,
                "error_flags": "[]",
                "pred_summary": "{}",
                "embedding": pack_embedding(v_b + 0.01 * i),
            }
        )

    fw_repo.upsert_scan_batch(fw_rows)
    res = build_project_clusters(fw_repo, s_repo, p_repo, pid, sim_threshold=0.85, min_cluster_size=3)
    assert res["total_clusters"] == 2
    assert res["clustered_frames"] == 7
    top = res["clusters"][0]
    bottom = res["clusters"][1]
    assert top["size"] == 4
    assert top["inconsistency_score"] > bottom["inconsistency_score"]
    assert any("Crosswalk" in f for f in top["flags"])
    assert any("traj_var" in f for f in top["flags"])
    assert bottom["inconsistency_score"] == 0.0
    assert top["preview_items"][0]["data"] is not None

    client = TestClient(app)
    resp = client.get(f"/api/v1/flywheel/{pid}/clusters?sim_threshold=0.85&min_cluster_size=3")
    assert resp.status_code == 200
    assert resp.json()["total_clusters"] == 2
    sim_all = client.get(f"/api/v1/flywheel/{pid}/similar/a_0.jpg?top_k=0&min_sim=0.85")
    assert sim_all.status_code == 200
    assert len(sim_all.json()["matches"]) == 3
