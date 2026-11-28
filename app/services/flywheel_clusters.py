"""Global 256-D visual clustering & intra-cluster label consistency auditing.

Groups visually identical scenes across an entire project using cached FastViT
embeddings (zero GPU re-inference) and flags inconsistent bboxes, trajectories,
commands, or mixed labeled/unlabeled frames inside each scene cluster.
"""

from __future__ import annotations

import json
from collections import Counter
from typing import Any

import numpy as np

from ..repositories.flywheel_repository import FlywheelRepository
from ..repositories.project_repository import ProjectRepository
from ..repositories.sample_repository import SampleRepository
from .flywheel_metrics import _resample_points


def cluster_visual_embeddings(
    embeddings: list[tuple[str, bytes]],
    sim_threshold: float = 0.85,
    min_cluster_size: int = 3,
    priority_order: dict[str, float] | None = None,
) -> list[dict[str, Any]]:
    """Fast vectorized greedy medoid-cover clustering over packed float16 embeddings.

    Every assigned member satisfies ``cosine(member, seed) >= sim_threshold``, so
    opening a cluster in Studio via ``?similar=<seed>&min_sim=<sim_threshold>``
    reproduces the cluster consistently.
    """
    if not embeddings:
        return []

    names: list[str] = []
    vecs: list[np.ndarray] = []
    dim: int | None = None
    for fname, blob in embeddings:
        if not blob:
            continue
        arr = np.frombuffer(blob, dtype=np.float16).astype(np.float32)
        if dim is None:
            dim = arr.shape[0]
        elif arr.shape[0] != dim:
            continue
        norm = float(np.linalg.norm(arr))
        if norm <= 1e-9:
            continue
        names.append(fname)
        vecs.append(arr / norm)

    n = len(names)
    if n < min_cluster_size:
        return []

    mat = np.asarray(vecs, dtype=np.float32)
    order = (
        sorted(range(n), key=lambda i: priority_order.get(names[i], 0.0), reverse=True)
        if priority_order
        else list(range(n))
    )

    assigned = np.zeros(n, dtype=bool)
    clusters: list[dict[str, Any]] = []
    for seed_idx in order:
        if assigned[seed_idx]:
            continue
        sims = mat @ mat[seed_idx]
        hit_mask = (~assigned) & (sims >= sim_threshold)
        hit_mask[seed_idx] = True
        member_indices = np.flatnonzero(hit_mask)
        assigned[member_indices] = True
        if len(member_indices) < min_cluster_size:
            continue
        # Order members: seed first, then descending similarity
        others = [int(i) for i in member_indices if int(i) != seed_idx]
        others.sort(key=lambda i: float(sims[i]), reverse=True)
        ordered_members = [(names[seed_idx], 1.0)] + [
            (names[i], round(float(sims[i]), 4)) for i in others
        ]
        avg_sim = float(np.mean([s for _, s in ordered_members[1:]])) if others else 1.0
        clusters.append(
            {
                "seed_filename": names[seed_idx],
                "members": ordered_members,
                "size": len(ordered_members),
                "avg_similarity": round(avg_sim, 4),
            }
        )
    return clusters


def score_cluster_consistency(
    members: list[tuple[str, float]],
    sample_map: dict[str, dict[str, Any]],
    class_names: list[str],
) -> tuple[float, list[str], int]:
    """Quantify GT label disagreement inside a visually identical scene cluster."""
    labeled_records: list[dict[str, Any]] = []
    for fname, _ in members:
        rec = sample_map.get(fname)
        if rec and rec["is_labeled"]:
            labeled_records.append(rec)

    total = len(members)
    labeled_count = len(labeled_records)
    unlabeled_count = total - labeled_count
    flags: list[str] = []

    if labeled_count == 0:
        return 0.0, [f"all_raw:{total}"], 0

    trajs: list[np.ndarray] = []
    class_presence: Counter[int] = Counter()
    commands: Counter[int] = Counter()

    for rec in labeled_records:
        raw = rec.get("data")
        try:
            parsed = json.loads(raw) if isinstance(raw, str) and raw else (raw or {})
        except Exception:
            parsed = {}
        pts = _resample_points(parsed.get("waypoints") or [], 15)
        if pts is not None:
            trajs.append(pts)
        present_cats = {int(b.get("category", 0)) for b in (parsed.get("bboxes") or [])}
        for cat in present_cats:
            class_presence[cat] += 1
        commands[int(parsed.get("command", 0))] += 1

    # 1. Trajectory spread around cluster median trajectory
    traj_spread = 0.0
    if len(trajs) >= 2:
        stack = np.stack(trajs, axis=0)  # (M, 15, 2)
        median_traj = np.median(stack, axis=0)
        ades = np.linalg.norm(stack - median_traj[None, :, :], axis=2).mean(axis=1)
        traj_spread = float(np.mean(ades))
        if traj_spread >= 0.018:
            flags.append(f"traj_var:{traj_spread:.3f}")
    elif 0 < len(trajs) < labeled_count:
        traj_spread = 0.04
        flags.append(f"missing_traj:{labeled_count - len(trajs)}/{labeled_count}")

    # 2. BBox class split (present on some frames of identical scene, absent on others)
    bbox_disagreement = 0.0
    worst_box_flags: list[tuple[float, str]] = []
    if labeled_count >= 2:
        for cat, cnt in class_presence.items():
            frac = cnt / labeled_count
            if 0.12 <= frac <= 0.88:
                split_score = 4.0 * frac * (1.0 - frac)  # 1.0 at 50/50 split
                bbox_disagreement = max(bbox_disagreement, split_score)
                cname = class_names[cat] if 0 <= cat < len(class_names) else f"cls_{cat}"
                worst_box_flags.append((split_score, f"box_split:{cname}({cnt}/{labeled_count})"))
        worst_box_flags.sort(key=lambda x: x[0], reverse=True)
        for _, flg in worst_box_flags[:2]:
            flags.append(flg)

    # 3. Behavioral command disagreement
    cmd_disagreement = 0.0
    if labeled_count >= 2 and len(commands) > 1:
        majority_cnt = commands.most_common(1)[0][1]
        minor_cnt = labeled_count - majority_cnt
        cmd_disagreement = minor_cnt / labeled_count
        if minor_cnt > 0:
            flags.append(f"cmd_split:{minor_cnt}/{labeled_count}")

    # 4. Mixed labeled & unlabeled frames in same visual cluster
    mixed_penalty = 0.0
    if 0 < unlabeled_count < total:
        mixed_penalty = 0.18
        flags.append(f"unlabeled:{unlabeled_count}/{total}")

    score = min(
        1.0,
        0.45 * min(1.0, traj_spread / 0.055)
        + 0.35 * bbox_disagreement
        + 0.20 * cmd_disagreement
        + mixed_penalty,
    )
    return round(score, 4), flags[:4], labeled_count


def build_project_clusters(
    fw_repo: FlywheelRepository,
    sample_repo: SampleRepository,
    project_repo: ProjectRepository,
    project_id: int,
    sim_threshold: float = 0.85,
    min_cluster_size: int = 3,
    sort_by: str = "inconsistency",
    limit: int = 40,
    offset: int = 0,
) -> dict[str, Any]:
    """Cluster all embedded frames in a project and rank by GT label inconsistency."""
    embeddings = fw_repo.get_project_embeddings(project_id, include_unlabeled=True)
    if not embeddings:
        return {
            "project_id": project_id,
            "total_embedded": 0,
            "total_clusters": 0,
            "clustered_frames": 0,
            "inconsistent_clusters": 0,
            "sim_threshold": sim_threshold,
            "clusters": [],
        }

    meta_map = fw_repo.get_export_metadata_map(project_id)
    priority_order = {
        fn: max(float(m.get("error_score", 0.0)), float(m.get("uncertainty_score", 0.0)))
        for fn, m in meta_map.items()
    }
    raw_clusters = cluster_visual_embeddings(
        embeddings,
        sim_threshold=sim_threshold,
        min_cluster_size=min_cluster_size,
        priority_order=priority_order,
    )
    if not raw_clusters:
        return {
            "project_id": project_id,
            "total_embedded": len(embeddings),
            "total_clusters": 0,
            "clustered_frames": 0,
            "inconsistent_clusters": 0,
            "sim_threshold": sim_threshold,
            "clusters": [],
        }

    proj = project_repo.get_project(project_id)
    class_names = proj.classes if proj else []

    # Single bulk query for all sample GT labels in project (zero N+1 queries)
    all_samples = sample_repo.get_all_samples(limit=100_000, project_id=project_id)
    sample_map = {
        s.filename: {
            "is_labeled": bool(s.is_labeled),
            "data": s.label_data.to_json_str(),
        }
        for s in all_samples
    }

    scored: list[dict[str, Any]] = []
    for cl in raw_clusters:
        inc_score, flags, labeled_cnt = score_cluster_consistency(
            cl["members"], sample_map, class_names
        )
        preview_items = []
        for fn, sim in cl["members"][:6]:
            srec = sample_map.get(fn) or {"is_labeled": False, "data": None}
            preview_items.append(
                {
                    "filename": fn,
                    "similarity": sim,
                    "is_labeled": srec["is_labeled"],
                    "data": srec["data"],
                }
            )
        scored.append(
            {
                "seed_filename": cl["seed_filename"],
                "size": cl["size"],
                "labeled_count": labeled_cnt,
                "avg_similarity": cl["avg_similarity"],
                "inconsistency_score": inc_score,
                "flags": flags,
                "filenames": [fn for fn, _ in cl["members"]],
                "preview_items": preview_items,
            }
        )

    if sort_by == "size":
        scored.sort(key=lambda c: (c["size"], c["inconsistency_score"]), reverse=True)
    else:
        scored.sort(key=lambda c: (c["inconsistency_score"], c["size"]), reverse=True)

    for idx, cl in enumerate(scored, start=1):
        cl["cluster_id"] = idx

    inconsistent_cnt = sum(1 for c in scored if c["inconsistency_score"] >= 0.25)
    clustered_frames = sum(c["size"] for c in scored)
    return {
        "project_id": project_id,
        "total_embedded": len(embeddings),
        "total_clusters": len(scored),
        "clustered_frames": clustered_frames,
        "inconsistent_clusters": inconsistent_cnt,
        "sim_threshold": sim_threshold,
        "clusters": scored[offset : offset + limit] if limit > 0 else scored[offset:],
    }
