"""Clamped C2 Cubic B-Spline evaluation, uniform arc-length resampling, and least-squares fitting.

Why Clamped Cubic B-Spline over Catmull-Rom?
- Variation-diminishing: mathematically guaranteed never to zigzag or overshoot handles.
- C2 continuous (continuous curvature): matches physical vehicle steering smoothly.
- N = 4 reduces identically to Cubic Bezier (effortless normal turns); N >= 5 adds local-control
  C2 spans for S-curves, chicanes, and roundabouts without kinks.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from typing import Any

import numpy as np


def _clamp01(val: float) -> float:
    return 0.0 if val < 0.0 else (1.0 if val > 1.0 else val)


def _to_xy(points: Sequence[Any]) -> list[tuple[float, float]]:
    out: list[tuple[float, float]] = []
    for p in points:
        if isinstance(p, dict) and "x" in p and "y" in p:
            out.append((float(p["x"]), float(p["y"])))
        elif hasattr(p, "x") and hasattr(p, "y"):
            out.append((float(p.x), float(p.y)))
        elif isinstance(p, (list, tuple)) and len(p) >= 2:
            out.append((float(p[0]), float(p[1])))
    return out


def _clamped_knots(n: int, p: int) -> list[float]:
    """Open uniform clamped knot vector in [0, 1] of length n + p + 1."""
    interior_count = max(0, n - p - 1)
    interior = [(k + 1) / (interior_count + 1) for k in range(interior_count)]
    return [0.0] * (p + 1) + interior + [1.0] * (p + 1)


def _bspline_basis_row(n: int, p: int, knots: list[float], u: float) -> np.ndarray:
    """Evaluate all n B-spline basis functions N_{i,p}(u) at parameter u in [0, 1]."""
    basis = np.zeros(n, dtype=np.float64)
    if u <= 0.0:
        basis[0] = 1.0
        return basis
    if u >= 1.0:
        basis[n - 1] = 1.0
        return basis

    # Degree-0 step functions
    cur = np.zeros(n + p, dtype=np.float64)
    for i in range(n + p):
        if knots[i] <= u < knots[i + 1]:
            cur[i] = 1.0
            break

    # Cox-de Boor recursion up to degree p
    for deg in range(1, p + 1):
        nxt = np.zeros(n + p - deg, dtype=np.float64)
        for i in range(n + p - deg):
            d1 = knots[i + deg] - knots[i]
            d2 = knots[i + deg + 1] - knots[i + 1]
            left = ((u - knots[i]) / d1) * cur[i] if d1 > 1e-12 else 0.0
            right = ((knots[i + deg + 1] - u) / d2) * cur[i + 1] if d2 > 1e-12 else 0.0
            nxt[i] = left + right
        cur = nxt

    return cur[:n]


def sample_bspline(control_points: Sequence[Any], num_points: int = 33) -> list[dict[str, float]]:
    """Evaluate a Clamped C2 Cubic B-Spline and resample uniformly by arc length."""
    pts = _to_xy(control_points)
    n = len(pts)
    target = max(2, min(200, int(num_points)))
    if n < 2:
        return [{"x": round(_clamp01(x), 6), "y": round(_clamp01(y), 6)} for x, y in pts]

    if n == 2:
        (x0, y0), (x1, y1) = pts
        return [
            {
                "x": round(_clamp01(x0 + (x1 - x0) * (i / (target - 1))), 6),
                "y": round(_clamp01(y0 + (y1 - y0) * (i / (target - 1))), 6),
            }
            for i in range(target)
        ]

    p = min(3, n - 1)
    knots = _clamped_knots(n, p)
    ctrl_arr = np.asarray(pts, dtype=np.float64)

    dense_n = max(64, (n - 1) * 28)
    u_vals = np.linspace(0.0, 1.0, dense_n)
    basis_mat = np.vstack([_bspline_basis_row(n, p, knots, float(u)) for u in u_vals])
    dense = basis_mat @ ctrl_arr  # (dense_n, 2)

    diffs = np.diff(dense, axis=0)
    seg_lens = np.hypot(diffs[:, 0], diffs[:, 1])
    cum = np.concatenate([[0.0], np.cumsum(seg_lens)])
    total = float(cum[-1])
    if total < 1e-6:
        x0, y0 = _clamp01(pts[0][0]), _clamp01(pts[0][1])
        return [{"x": round(x0, 6), "y": round(y0, 6)} for _ in range(target)]

    s_targets = np.linspace(0.0, total, target)
    xs = np.interp(s_targets, cum, dense[:, 0])
    ys = np.interp(s_targets, cum, dense[:, 1])
    return [{"x": round(_clamp01(float(x)), 6), "y": round(_clamp01(float(y)), 6)} for x, y in zip(xs, ys)]


def _dist_to_segment(
    p: tuple[float, float], a: tuple[float, float], b: tuple[float, float]
) -> float:
    dx, dy = b[0] - a[0], b[1] - a[1]
    len_sq = dx * dx + dy * dy
    if len_sq < 1e-12:
        return math.hypot(p[0] - a[0], p[1] - a[1])
    t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len_sq))
    return math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))


def _max_point_to_curve_dist(pts: list[tuple[float, float]], curve: list[tuple[float, float]]) -> float:
    if not pts or not curve:
        return 0.0
    if len(curve) == 1:
        return max(math.hypot(px - curve[0][0], py - curve[0][1]) for px, py in pts)
    return max(
        min(_dist_to_segment(p, curve[i], curve[i + 1]) for i in range(len(curve) - 1))
        for p in pts
    )


def fit_bspline_handles(
    target_points: Sequence[Any], num_handles: int = 4, ridge: float = 1e-4
) -> list[dict[str, float]]:
    """Fit `num_handles` clamped Cubic B-Spline handles to `target_points` via least squares."""
    pts = _to_xy(target_points)
    m = len(pts)
    k = max(2, min(int(num_handles), m))
    if m < 2 or k == 2:
        return [
            {"x": round(_clamp01(pts[0][0]), 6), "y": round(_clamp01(pts[0][1]), 6)},
            {"x": round(_clamp01(pts[-1][0]), 6), "y": round(_clamp01(pts[-1][1]), 6)},
        ] if m >= 2 else [{"x": round(_clamp01(x), 6), "y": round(_clamp01(y), 6)} for x, y in pts]

    q = np.asarray(pts, dtype=np.float64)
    diffs = np.diff(q, axis=0)
    cum = np.concatenate([[0.0], np.cumsum(np.hypot(diffs[:, 0], diffs[:, 1]))])
    total = float(cum[-1])
    if total < 1e-6:
        return [{"x": round(_clamp01(float(q[0, 0])), 6), "y": round(_clamp01(float(q[0, 1])), 6)} for _ in range(k)]
    u_vals = cum / total

    p = min(3, k - 1)
    knots = _clamped_knots(k, p)
    basis = np.vstack([_bspline_basis_row(k, p, knots, float(u)) for u in u_vals])  # (m, k)

    # Pin endpoints C_0 = Q_0, C_{k-1} = Q_{m-1}; solve ridge least squares for interior handles
    c0, c_last = q[0], q[-1]
    rhs = q - np.outer(basis[:, 0], c0) - np.outer(basis[:, -1], c_last)
    b_mid = basis[:, 1:-1]  # (m, k-2)
    ata = b_mid.T @ b_mid + ridge * np.eye(k - 2)
    c_mid = np.linalg.solve(ata, b_mid.T @ rhs)

    ctrls = np.vstack([c0[None, :], c_mid, c_last[None, :]])
    return [
        {"x": round(_clamp01(float(x)), 6), "y": round(_clamp01(float(y)), 6)}
        for x, y in ctrls
    ]


def resample_trajectory(
    waypoints: Sequence[Any],
    control_points: Sequence[Any],
    num_waypoints: int = 33,
    fit_handles: bool = True,
    num_handles: int = 4,
    adaptive_tol: float = 0.004,
) -> tuple[list[dict[str, float]], list[dict[str, float]], float]:
    """Resample a trajectory with a C2 Clamped Cubic B-Spline.

    When `fit_handles=True`, fits `num_handles` (default 4) handles via least squares,
    automatically expanding up to 6 handles only on complex S-curves whose deviation exceeds
    `adaptive_tol` (~2.5 px at 640px width). Preserves existing B-spline handles if already fitted.
    """
    wp_xy = _to_xy(waypoints)
    cp_xy = _to_xy(control_points)
    if len(wp_xy) < 2 and len(cp_xy) < 2:
        return (
            [{"x": x, "y": y} for x, y in wp_xy],
            [{"x": x, "y": y} for x, y in cp_xy],
            0.0,
        )

    # If control_points already generate the current waypoints closely, preserve them directly!
    if len(cp_xy) >= 2 and len(wp_xy) >= 2:
        from_cp = sample_bspline(cp_xy, num_points=num_waypoints)
        if _max_point_to_curve_dist(wp_xy, _to_xy(from_cp)) < 0.005:
            handles = [{"x": round(_clamp01(x), 6), "y": round(_clamp01(y), 6)} for x, y in cp_xy]
            return from_cp, handles, _max_point_to_curve_dist(wp_xy, _to_xy(from_cp))

    src = wp_xy if len(wp_xy) >= 2 else cp_xy
    if not fit_handles:
        out = sample_bspline(src, num_points=num_waypoints)
        return out, [], _max_point_to_curve_dist(src, _to_xy(out))

    base_k = max(2, min(int(num_handles), len(src)))
    max_k = min(max(base_k, 6), len(src))
    best_wps: list[dict[str, float]] = []
    best_handles: list[dict[str, float]] = []
    best_dev = float("inf")

    for k in range(base_k, max_k + 1):
        handles = fit_bspline_handles(src, num_handles=k)
        wps = sample_bspline(handles, num_points=num_waypoints)
        dev = _max_point_to_curve_dist(src, _to_xy(wps))
        if dev < best_dev:
            best_dev, best_wps, best_handles = dev, wps, handles
        if dev <= adaptive_tol:
            break

    return best_wps, best_handles, best_dev


def anchor_trajectory_start(
    waypoints: Sequence[Any],
    control_points: Sequence[Any] = (),
    anchor_x: float = 0.50,
    anchor_y: float = 0.80,
    num_waypoints: int = 33,
    fit_handles: bool = True,
    num_handles: int = 4,
    adaptive_tol: float = 0.005,
) -> tuple[list[dict[str, float]], list[dict[str, float]], float]:
    """Smoothly re-anchor a trajectory's start point to ego car center `(anchor_x, anchor_y)`.

    - Preserves mid-to-far road centerline via quadratic ease-out shift when already near hood.
    - Prepends a smooth C2 quadratic Bezier lead-in when the original trajectory starts high on road.
    - Trims any sub-hood tail below `anchor_y` before re-anchoring and refits C2 B-Spline handles.
    """
    wp_xy = _to_xy(waypoints)
    cp_xy = _to_xy(control_points)
    pts = list(wp_xy) if len(wp_xy) >= 2 else _to_xy(sample_bspline(cp_xy, num_points=max(16, num_waypoints)))
    if len(pts) < 2:
        return (
            [{"x": round(_clamp01(x), 6), "y": round(_clamp01(y), 6)} for x, y in pts],
            [{"x": round(_clamp01(x), 6), "y": round(_clamp01(y), 6)} for x, y in cp_xy],
            0.0,
        )

    if pts[-1][1] - pts[0][1] > 0.05:
        pts.reverse()

    ax, ay = _clamp01(float(anchor_x)), _clamp01(float(anchor_y))

    # Step 1: Trim any sub-hood tail below anchor_y if the curve crosses anchor_y heading upward
    if pts[0][1] > ay and pts[-1][1] < ay:
        for i in range(len(pts) - 1):
            y_a, y_b = pts[i][1], pts[i + 1][1]
            if y_a >= ay >= y_b and abs(y_a - y_b) > 1e-6:
                t = (ay - y_a) / (y_b - y_a)
                x_cross = pts[i][0] + t * (pts[i + 1][0] - pts[i][0])
                pts = [(x_cross, ay)] + pts[i + 1 :]
                break

    x0, y0 = pts[0]
    gap_y = ay - y0

    if gap_y <= 0.06:
        arr = np.asarray(pts, dtype=np.float64)
        diffs = np.diff(arr, axis=0)
        cum = np.concatenate([[0.0], np.cumsum(np.hypot(diffs[:, 0], diffs[:, 1]))])
        total = float(cum[-1])
        s = cum / total if total > 1e-6 else np.linspace(0.0, 1.0, len(pts))
        dx, dy = ax - x0, ay - y0
        power = 2.0 if abs(dx) > 0.08 else 2.5
        w = (1.0 - s) ** power
        src = [(float(px + wi * dx), float(py + wi * dy)) for (px, py), wi in zip(pts, w)]
    else:
        join_idx = min(len(pts) - 1, max(2, len(pts) // 8))
        jx, jy = pts[join_idx]
        ctrl_x = 0.65 * ax + 0.35 * jx
        ctrl_y = 0.55 * ay + 0.45 * jy
        dist = math.hypot(jx - ax, jy - ay)
        n_lead = max(6, int(round(dist / 0.025)))
        lead = []
        for k in range(n_lead):
            u = k / n_lead
            om = 1.0 - u
            lx = om * om * ax + 2.0 * om * u * ctrl_x + u * u * jx
            ly = om * om * ay + 2.0 * om * u * ctrl_y + u * u * jy
            lead.append((lx, ly))
        src = lead + pts[join_idx:]

    src_dicts = [{"x": round(_clamp01(x), 6), "y": round(_clamp01(y), 6)} for x, y in src]
    wps, cps, dev = resample_trajectory(
        src_dicts,
        [],
        num_waypoints=num_waypoints,
        fit_handles=fit_handles,
        num_handles=num_handles,
        adaptive_tol=adaptive_tol,
    )
    if wps:
        wps[0] = {"x": round(ax, 6), "y": round(ay, 6)}
    if cps:
        cps[0] = {"x": round(ax, 6), "y": round(ay, 6)}
    return wps, cps, dev


# Backward-compatible alias
sample_catmull_rom_spline = sample_bspline
