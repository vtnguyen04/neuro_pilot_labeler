"""Pure mathematical scoring primitives for the 6-technique Data Engine flywheel.

Covers:
1. Confident Learning / Label Error Mining (trajectory ADE + BBox IoU/class disagreement).
2. Active Learning Uncertainty (MHP Shannon entropy, Laplace spread, low-conf dets, temporal jitter).
3. Correction-Weighted Training (human edit delta vs AI draft -> sample weight 1.0..4.0).
4. Fast cosine similarity nearest-neighbor search over L2-normalized float16 embeddings.
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np


def _bbox_xyxy(box: dict[str, Any]) -> tuple[float, float, float, float]:
    cx = float(box.get("cx", 0.0))
    cy = float(box.get("cy", 0.0))
    w = max(0.0, float(box.get("w", 0.0)))
    h = max(0.0, float(box.get("h", 0.0)))
    return (cx - w / 2.0, cy - h / 2.0, cx + w / 2.0, cy + h / 2.0)


def _iou(a: tuple[float, float, float, float], b: tuple[float, float, float, float]) -> float:
    ix1, iy1 = max(a[0], b[0]), max(a[1], b[1])
    ix2, iy2 = min(a[2], b[2]), min(a[3], b[3])
    iw, ih = max(0.0, ix2 - ix1), max(0.0, iy2 - iy1)
    inter = iw * ih
    if inter <= 0.0:
        return 0.0
    area_a = max(0.0, a[2] - a[0]) * max(0.0, a[3] - a[1])
    area_b = max(0.0, b[2] - b[0]) * max(0.0, b[3] - b[1])
    denom = area_a + area_b - inter
    return inter / denom if denom > 1e-9 else 0.0


def _resample_points(pts: list[dict[str, Any]], n: int = 33) -> np.ndarray | None:
    if not pts or len(pts) < 2:
        return None
    arr = np.asarray([[float(p["x"]), float(p["y"])] for p in pts], dtype=np.float32)
    if len(arr) == n:
        return arr
    t_src = np.linspace(0.0, 1.0, len(arr), dtype=np.float32)
    t_dst = np.linspace(0.0, 1.0, n, dtype=np.float32)
    return np.stack([np.interp(t_dst, t_src, arr[:, 0]), np.interp(t_dst, t_src, arr[:, 1])], axis=1)


def compute_trajectory_ade(
    gt_wps: list[dict[str, Any]], pred_wps: list[dict[str, Any]]
) -> float | None:
    """Mean L2 normalized coordinate error between two trajectories."""
    a = _resample_points(gt_wps, 33)
    b = _resample_points(pred_wps, 33)
    if a is None or b is None:
        return None
    return float(np.linalg.norm(a - b, axis=1).mean())


def compute_trajectory_curve_dist(
    gt_wps: list[dict[str, Any]], pred_wps: list[dict[str, Any]]
) -> float | None:
    """Length-invariant lateral/directional curve distance between two trajectories.

    Eliminates false alarms when GT and prediction trace the same lane at different
    lookahead lengths, while preserving full sensitivity to lateral offset, wrong turns,
    reversed paths, and severely truncated stub trajectories.
    """
    a = _resample_points(gt_wps, 33)
    b = _resample_points(pred_wps, 33)
    if a is None or b is None:
        return None
    if float(np.dot(a[-1] - a[0], b[-1] - b[0])) < 0.0:
        return float(np.linalg.norm(a - b, axis=1).mean())
    dists = np.linalg.norm(a[:, None, :] - b[None, :, :], axis=2)
    d_ab = float(dists.min(axis=1).mean())
    d_ba = float(dists.min(axis=0).mean())
    d_min = min(d_ab, d_ba)
    d_sym = 0.5 * (d_ab + d_ba)
    la = float(np.linalg.norm(np.diff(a, axis=0), axis=1).sum())
    lb = float(np.linalg.norm(np.diff(b, axis=0), axis=1).sum())
    ratio = min(la, lb) / max(la, lb, 1e-6)
    stub_pen = max(0.0, 0.45 - ratio) * 0.14
    return 0.80 * d_min + 0.20 * d_sym + stub_pen


def match_bboxes_metrics(
    gt_boxes: list[dict[str, Any]],
    pred_boxes: list[dict[str, Any]],
    iou_thres: float = 0.45,
    high_conf_thres: float = 0.55,
) -> dict[str, Any]:
    """Greedy IoU matching producing F1, missed/extra/reclassed counts."""
    used_pred: set[int] = set()
    tp = 0
    class_mismatch = 0
    missed = 0
    gt_xyxy = [_bbox_xyxy(b) for b in gt_boxes]
    pred_xyxy = [_bbox_xyxy(b) for b in pred_boxes]

    for gi, gbox in enumerate(gt_boxes):
        gcat = int(gbox.get("category", 0))
        best_pi = -1
        best_iou = 0.0
        for pi in range(len(pred_boxes)):
            if pi in used_pred:
                continue
            ov = _iou(gt_xyxy[gi], pred_xyxy[pi])
            if ov > best_iou:
                best_iou = ov
                best_pi = pi
        if best_pi != -1 and best_iou >= iou_thres:
            used_pred.add(best_pi)
            if int(pred_boxes[best_pi].get("category", 0)) == gcat:
                tp += 1
            else:
                class_mismatch += 1
        else:
            missed += 1

    extra_high_conf = sum(
        1
        for pi, pbox in enumerate(pred_boxes)
        if pi not in used_pred and float(pbox.get("confidence", 1.0)) >= high_conf_thres
    )
    denom = 2 * tp + missed + extra_high_conf + class_mismatch
    f1 = (2.0 * tp / denom) if denom > 0 else 1.0
    return {
        "tp": tp,
        "missed": missed,
        "extra_high_conf": extra_high_conf,
        "class_mismatch": class_mismatch,
        "f1": round(f1, 4),
    }


def compute_label_error_score(
    gt_label: dict[str, Any],
    pred_boxes: list[dict[str, Any]],
    pred_wps: list[dict[str, Any]],
    is_labeled: bool = True,
) -> tuple[float, dict[str, Any], list[str]]:
    """Confident Learning disagreement score in `[0, 1]` between GT label and model prediction."""
    if not is_labeled:
        return 0.0, {"traj_ade": None, "bbox_f1": None}, []

    gt_boxes = gt_label.get("bboxes") or []
    gt_wps = gt_label.get("waypoints") or []
    flags: list[str] = []

    ade = compute_trajectory_ade(gt_wps, pred_wps)
    curve_dist = compute_trajectory_curve_dist(gt_wps, pred_wps)
    traj_err = 0.0
    if curve_dist is not None:
        # 0.055 normalized lateral curve drift (~35px on 640px frame) saturates traj_err at 1.0
        traj_err = min(1.0, curve_dist / 0.055)
        if curve_dist >= 0.024:
            flags.append(f"traj_drift:{curve_dist:.3f}")
    elif pred_wps and not gt_wps:
        traj_err = 0.35
        flags.append("missing_traj")

    box_stats = match_bboxes_metrics(gt_boxes, pred_boxes)
    bbox_err = 1.0 - float(box_stats["f1"])
    if box_stats["missed"] > 0:
        flags.append(f"missed_box:{box_stats['missed']}")
    if box_stats["extra_high_conf"] > 0:
        flags.append(f"unlabeled_obj:{box_stats['extra_high_conf']}")
    if box_stats["class_mismatch"] > 0:
        flags.append(f"class_mismatch:{box_stats['class_mismatch']}")

    has_traj_signal = curve_dist is not None or bool(pred_wps and not gt_wps)
    has_box_signal = bool(gt_boxes or pred_boxes)
    if has_traj_signal and has_box_signal:
        score = 0.55 * traj_err + 0.45 * bbox_err
    elif has_traj_signal:
        score = traj_err
    elif has_box_signal:
        score = bbox_err
    else:
        score = 0.0

    # Boost clearly anomalous disagreements slightly so worst errors surface at the very top
    if box_stats["class_mismatch"] > 0:
        score = min(1.0, score + 0.12)

    meta = {
        "traj_ade": round(ade, 5) if ade is not None else None,
        "traj_curve_dist": round(curve_dist, 5) if curve_dist is not None else None,
        "bbox_f1": box_stats["f1"],
        "missed_boxes": box_stats["missed"],
        "extra_boxes": box_stats["extra_high_conf"],
        "class_mismatch": box_stats["class_mismatch"],
    }
    return round(min(1.0, max(0.0, score)), 4), meta, flags


def compute_uncertainty_score(
    mhp_entropy: float | None = None,
    mode_spread: float | None = None,
    laplace_std: float | None = None,
    det_confs: list[float] | None = None,
    temporal_jitter: float | None = None,
) -> tuple[float, list[str]]:
    """Active Learning uncertainty score in `[0, 1]` from MHP entropy, det ambiguity, and jitter."""
    components: list[tuple[float, float]] = []
    flags: list[str] = []

    if mhp_entropy is not None:
        ent = min(1.0, max(0.0, float(mhp_entropy)))
        components.append((ent, 0.35))
        if ent >= 0.55:
            flags.append(f"mhp_entropy:{ent:.2f}")

    if mode_spread is not None:
        spr = min(1.0, max(0.0, float(mode_spread) / 0.12))
        components.append((spr, 0.20))
        if float(mode_spread) >= 0.055:
            flags.append(f"mode_split:{mode_spread:.3f}")

    if laplace_std is not None:
        lstd = min(1.0, max(0.0, float(laplace_std) / 0.06))
        components.append((lstd, 0.15))

    if det_confs:
        # Margin closeness to 0.40 boundary signals uncertain object detections
        ambig = [max(0.0, 1.0 - abs(c - 0.40) / 0.25) for c in det_confs if 0.15 <= c <= 0.65]
        det_unc = float(np.mean(ambig)) if ambig else 0.0
        components.append((det_unc, 0.25))
        if len(ambig) > 0 and det_unc >= 0.45:
            flags.append(f"uncertain_det:{len(ambig)}")

    if temporal_jitter is not None:
        jit = min(1.0, max(0.0, float(temporal_jitter) / 0.045))
        components.append((jit, 0.25))
        if float(temporal_jitter) >= 0.022:
            flags.append(f"temporal_jitter:{temporal_jitter:.3f}")

    if not components:
        return 0.0, flags
    weight_sum = sum(w for _, w in components)
    score = sum(val * w for val, w in components) / max(weight_sum, 1e-9)
    return round(min(1.0, max(0.0, score)), 4), flags


def compute_correction_delta(
    ai_draft: dict[str, Any], saved_label: dict[str, Any]
) -> tuple[float, float]:
    """Measure human correction effort on an AI draft -> `(delta [0..1], sample_weight [1..4])`."""
    ai_boxes = ai_draft.get("bboxes") or []
    saved_boxes = saved_label.get("bboxes") or []
    ai_wps = ai_draft.get("waypoints") or []
    saved_wps = saved_label.get("waypoints") or []

    box_stats = match_bboxes_metrics(saved_boxes, ai_boxes, iou_thres=0.65, high_conf_thres=0.0)
    box_delta = 1.0 - float(box_stats["f1"]) if (ai_boxes or saved_boxes) else 0.0

    ade = compute_trajectory_ade(saved_wps, ai_wps)
    traj_delta = min(1.0, ade / 0.05) if ade is not None else 0.0

    has_box = bool(ai_boxes or saved_boxes)
    has_traj = ade is not None
    if has_box and has_traj:
        delta = 0.5 * box_delta + 0.5 * traj_delta
    elif has_traj:
        delta = traj_delta
    elif has_box:
        delta = box_delta
    else:
        delta = 0.0

    delta = round(min(1.0, max(0.0, delta)), 4)
    # Smoothly map edit delta [0..1] to training weight [1.0..4.0]
    weight = round(1.0 + 3.0 * (delta**0.85), 2) if delta >= 0.03 else 1.0
    return delta, weight


def mhp_logits_to_entropy(mode_logits: np.ndarray) -> float:
    """Normalized Shannon entropy in `[0, 1]` over M trajectory mode logits."""
    logits = np.asarray(mode_logits, dtype=np.float64).reshape(-1)
    if logits.size <= 1:
        return 0.0
    logits = logits - np.max(logits)
    probs = np.exp(logits)
    probs = probs / max(float(probs.sum()), 1e-12)
    ent = -float(np.sum(probs * np.log(np.clip(probs, 1e-12, 1.0))))
    return round(min(1.0, max(0.0, ent / math.log(logits.size))), 4)


def pack_embedding(vec: np.ndarray) -> bytes:
    """L2-normalize and pack a 1D feature vector into compact float16 bytes."""
    arr = np.asarray(vec, dtype=np.float32).reshape(-1)
    norm = float(np.linalg.norm(arr))
    if norm > 1e-9:
        arr = arr / norm
    return arr.astype(np.float16).tobytes()


def cosine_top_k(
    query_bytes: bytes,
    candidates: list[tuple[str, bytes]],
    top_k: int | None = 36,
    exclude_filename: str | None = None,
    min_sim: float = 0.0,
) -> list[tuple[str, float]]:
    """Fast vectorized cosine similarity ranking over packed float16 embeddings.

    When ``top_k`` is ``None`` or ``<= 0``, returns all candidates meeting ``min_sim``.
    """
    if not query_bytes or not candidates:
        return []
    q = np.frombuffer(query_bytes, dtype=np.float16).astype(np.float32)
    q_norm = float(np.linalg.norm(q))
    if q_norm <= 1e-9:
        return []
    q = q / q_norm
    dim = q.shape[0]

    names: list[str] = []
    rows: list[np.ndarray] = []
    for fname, blob in candidates:
        if fname == exclude_filename or not blob:
            continue
        vec = np.frombuffer(blob, dtype=np.float16)
        if vec.shape[0] != dim:
            continue
        names.append(fname)
        rows.append(vec)
    if not rows:
        return []

    mat = np.asarray(rows, dtype=np.float32)
    sims = mat @ q
    if min_sim > 0.0:
        keep = np.flatnonzero(sims >= min_sim)
        if keep.size == 0:
            return []
        order = keep[np.argsort(sims[keep])[::-1]]
    else:
        order = np.argsort(sims)[::-1]

    if top_k is not None and top_k > 0 and order.size > top_k:
        order = order[:top_k]
    return [(names[int(i)], round(float(sims[int(i)]), 4)) for i in order]
