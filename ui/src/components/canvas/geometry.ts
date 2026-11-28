/** Pure normalized-coordinate geometry utilities shared by all canvas tools & previews. */

import { BBox, Waypoint } from '../../types';

export const clamp01 = (val: number): number => Math.max(0, Math.min(1, val));

export type ResizeHandle = 'tl' | 't' | 'tr' | 'r' | 'br' | 'b' | 'bl' | 'l';

export const evalCubicBezier = (
  p0: Waypoint,
  p1: Waypoint,
  p2: Waypoint,
  p3: Waypoint,
  t: number
): Waypoint => {
  const mt = 1 - t;
  return {
    x: mt ** 3 * p0.x + 3 * mt ** 2 * t * p1.x + 3 * mt * t ** 2 * p2.x + t ** 3 * p3.x,
    y: mt ** 3 * p0.y + 3 * mt ** 2 * t * p1.y + 3 * mt * t ** 2 * p2.y + t ** 3 * p3.y,
  };
};

export const sampleCubicBezier = (ctrls: Waypoint[], numPoints = 33): Waypoint[] => {
  if (ctrls.length !== 4) return ctrls;
  const [p0, p1, p2, p3] = ctrls;
  const out: Waypoint[] = [];
  for (let i = 0; i < numPoints; i++) {
    out.push(evalCubicBezier(p0, p1, p2, p3, i / Math.max(numPoints - 1, 1)));
  }
  return out;
};

/** Open uniform clamped knot vector in [0, 1] of length n + p + 1. */
function clampedKnots(n: number, p: number): number[] {
  const knots: number[] = [];
  for (let i = 0; i <= p; i++) knots.push(0);
  const interior = Math.max(0, n - p - 1);
  for (let k = 1; k <= interior; k++) knots.push(k / (interior + 1));
  for (let i = 0; i <= p; i++) knots.push(1);
  return knots;
}

/** Cox-de Boor B-spline basis evaluation N_{0..n-1, p}(u) at u in [0, 1]. */
function evalBSplineBasis(n: number, p: number, knots: number[], u: number): number[] {
  const basis = new Array<number>(n).fill(0);
  if (u <= 0) {
    basis[0] = 1;
    return basis;
  }
  if (u >= 1) {
    basis[n - 1] = 1;
    return basis;
  }
  let cur = new Array<number>(n + p).fill(0);
  for (let i = 0; i < n + p; i++) {
    if (knots[i] <= u && u < knots[i + 1]) {
      cur[i] = 1;
      break;
    }
  }
  for (let deg = 1; deg <= p; deg++) {
    const len = n + p - deg;
    const nxt = new Array<number>(len).fill(0);
    for (let i = 0; i < len; i++) {
      const d1 = knots[i + deg] - knots[i];
      const d2 = knots[i + deg + 1] - knots[i + 1];
      const left = d1 > 1e-12 ? ((u - knots[i]) / d1) * cur[i] : 0;
      const right = d2 > 1e-12 ? ((knots[i + deg + 1] - u) / d2) * cur[i + 1] : 0;
      nxt[i] = left + right;
    }
    cur = nxt;
  }
  return cur.slice(0, n);
}

/**
 * Evaluate a Clamped C2 Cubic B-Spline over arbitrary N >= 2 control points,
 * resampled uniformly by arc length to `numPoints` waypoints.
 */
export const sampleBSpline = (ctrls: Waypoint[], numPoints = 33): Waypoint[] => {
  const n = ctrls.length;
  const target = Math.max(2, Math.min(200, Math.round(numPoints)));
  if (n < 2) return ctrls;

  if (n === 2) {
    const [a, b] = ctrls;
    return Array.from({ length: target }, (_, i) => {
      const t = i / (target - 1);
      return { x: clamp01(a.x + (b.x - a.x) * t), y: clamp01(a.y + (b.y - a.y) * t) };
    });
  }

  const p = Math.min(3, n - 1);
  const knots = clampedKnots(n, p);
  const denseN = Math.max(64, (n - 1) * 28);
  const dense: Waypoint[] = new Array(denseN);

  for (let step = 0; step < denseN; step++) {
    const u = step / (denseN - 1);
    const b = evalBSplineBasis(n, p, knots, u);
    let x = 0;
    let y = 0;
    for (let i = 0; i < n; i++) {
      x += b[i] * ctrls[i].x;
      y += b[i] * ctrls[i].y;
    }
    dense[step] = { x, y };
  }

  const cumLen = new Float64Array(denseN);
  for (let i = 1; i < denseN; i++) {
    cumLen[i] =
      cumLen[i - 1] + Math.hypot(dense[i].x - dense[i - 1].x, dense[i].y - dense[i - 1].y);
  }
  const totalLen = cumLen[denseN - 1];
  if (totalLen < 1e-6) {
    return Array.from({ length: target }, () => ({
      x: clamp01(ctrls[0].x),
      y: clamp01(ctrls[0].y),
    }));
  }

  const out: Waypoint[] = [];
  let j = 0;
  for (let i = 0; i < target; i++) {
    const sTarget = (i / (target - 1)) * totalLen;
    while (j < denseN - 2 && cumLen[j + 1] < sTarget) j++;
    const segLen = cumLen[j + 1] - cumLen[j];
    const frac = segLen > 1e-9 ? (sTarget - cumLen[j]) / segLen : 0;
    out.push({
      x: clamp01(dense[j].x + (dense[j + 1].x - dense[j].x) * frac),
      y: clamp01(dense[j].y + (dense[j + 1].y - dense[j].y) * frac),
    });
  }
  return out;
};

export const sampleCatmullRomSpline = sampleBSpline;

export const smoothControlHandles = (ctrls: Waypoint[], strength = 0.45): Waypoint[] => {
  if (ctrls.length <= 2) return ctrls.map((p) => ({ ...p }));
  return ctrls.map((pt, i) => {
    if (i === 0 || i === ctrls.length - 1) return { ...pt };
    const avgX = 0.5 * (ctrls[i - 1].x + ctrls[i + 1].x);
    const avgY = 0.5 * (ctrls[i - 1].y + ctrls[i + 1].y);
    return {
      x: clamp01(pt.x + (avgX - pt.x) * strength),
      y: clamp01(pt.y + (avgY - pt.y) * strength),
    };
  });
};

function solveSmallSystem(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    [M[col], M[pivot]] = [M[pivot], M[col]];
    const diag = M[col][col] || 1e-9;
    for (let j = col; j <= n; j++) M[col][j] /= diag;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j <= n; j++) M[r][j] -= factor * M[col][j];
    }
  }
  return M.map((row) => row[n]);
}

export const fitBSplineHandles = (waypoints: Waypoint[], numHandles = 4): Waypoint[] => {
  const m = waypoints.length;
  const k = Math.max(2, Math.min(Math.round(numHandles), m));
  if (m < 2) return waypoints.map((p) => ({ ...p }));
  if (k === 2) return [{ ...waypoints[0] }, { ...waypoints[m - 1] }];

  const cum = new Float64Array(m);
  for (let i = 1; i < m; i++) {
    cum[i] =
      cum[i - 1] + Math.hypot(waypoints[i].x - waypoints[i - 1].x, waypoints[i].y - waypoints[i - 1].y);
  }
  const total = cum[m - 1] || 1e-6;
  const p = Math.min(3, k - 1);
  const knots = clampedKnots(k, p);
  const basisRows = Array.from({ length: m }, (_, i) => evalBSplineBasis(k, p, knots, cum[i] / total));

  const mid = k - 2;
  const c0 = waypoints[0];
  const cLast = waypoints[m - 1];
  const ata = Array.from({ length: mid }, () => new Array<number>(mid).fill(0));
  const rhsX = new Array<number>(mid).fill(0);
  const rhsY = new Array<number>(mid).fill(0);

  for (let i = 0; i < m; i++) {
    const b = basisRows[i];
    const rx = waypoints[i].x - b[0] * c0.x - b[k - 1] * cLast.x;
    const ry = waypoints[i].y - b[0] * c0.y - b[k - 1] * cLast.y;
    for (let r = 0; r < mid; r++) {
      rhsX[r] += b[r + 1] * rx;
      rhsY[r] += b[r + 1] * ry;
      for (let c = 0; c < mid; c++) ata[r][c] += b[r + 1] * b[c + 1];
    }
  }
  for (let r = 0; r < mid; r++) ata[r][r] += 1e-4;

  const mx = solveSmallSystem(ata, rhsX);
  const my = solveSmallSystem(ata, rhsY);
  const handles: Waypoint[] = [{ ...c0 }];
  for (let r = 0; r < mid; r++) handles.push({ x: clamp01(mx[r]), y: clamp01(my[r]) });
  handles.push({ ...cLast });
  return handles;
};

export const extractControlPoints = fitBSplineHandles;

export const anchorTrajectoryStart = (
  waypoints: Waypoint[],
  anchorX = 0.5,
  anchorY = 0.8,
  numPoints = 33
): { control_points: Waypoint[]; waypoints: Waypoint[] } => {
  if (waypoints.length < 2) {
    return {
      control_points: waypoints.map((p) => ({ ...p })),
      waypoints: waypoints.map((p) => ({ ...p })),
    };
  }
  let pts = waypoints.map((p) => ({ x: p.x, y: p.y }));
  if (pts[pts.length - 1].y - pts[0].y > 0.05) pts.reverse();

  const ax = clamp01(anchorX);
  const ay = clamp01(anchorY);

  if (pts[0].y > ay && pts[pts.length - 1].y < ay) {
    for (let i = 0; i < pts.length - 1; i++) {
      const ya = pts[i].y;
      const yb = pts[i + 1].y;
      if (ya >= ay && ay >= yb && Math.abs(ya - yb) > 1e-6) {
        const t = (ay - ya) / (yb - ya);
        const xCross = pts[i].x + t * (pts[i + 1].x - pts[i].x);
        pts = [{ x: xCross, y: ay }, ...pts.slice(i + 1)];
        break;
      }
    }
  }

  const p0 = pts[0];
  const gapY = ay - p0.y;
  let src: Waypoint[];

  if (gapY <= 0.06) {
    const cum = new Float64Array(pts.length);
    for (let i = 1; i < pts.length; i++) {
      cum[i] = cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    }
    const total = cum[pts.length - 1] || 1e-6;
    const dx = ax - p0.x;
    const dy = ay - p0.y;
    const power = Math.abs(dx) > 0.08 ? 2.0 : 2.5;
    src = pts.map((pt, i) => {
      const w = (1 - cum[i] / total) ** power;
      return { x: clamp01(pt.x + w * dx), y: clamp01(pt.y + w * dy) };
    });
  } else {
    const joinIdx = Math.min(pts.length - 1, Math.max(2, Math.floor(pts.length / 8)));
    const jp = pts[joinIdx];
    const cx = 0.65 * ax + 0.35 * jp.x;
    const cy = 0.55 * ay + 0.45 * jp.y;
    const dist = Math.hypot(jp.x - ax, jp.y - ay);
    const nLead = Math.max(6, Math.round(dist / 0.025));
    const lead: Waypoint[] = [];
    for (let k = 0; k < nLead; k++) {
      const u = k / nLead;
      const om = 1 - u;
      lead.push({
        x: clamp01(om * om * ax + 2 * om * u * cx + u * u * jp.x),
        y: clamp01(om * om * ay + 2 * om * u * cy + u * u * jp.y),
      });
    }
    src = [...lead, ...pts.slice(joinIdx)];
  }

  const control_points = fitBSplineHandles(src, 4);
  control_points[0] = { x: ax, y: ay };
  const nextWps = sampleBSpline(control_points, numPoints);
  if (nextWps.length > 0) nextWps[0] = { x: ax, y: ay };
  return { control_points, waypoints: nextWps };
};

export const distPx = (
  a: Waypoint,
  b: Waypoint,
  canvasW: number,
  canvasH: number,
  scale: number
): number => Math.hypot((a.x - b.x) * canvasW * scale, (a.y - b.y) * canvasH * scale);

export const distToSegmentPx = (
  p: Waypoint,
  a: Waypoint,
  b: Waypoint,
  canvasW: number,
  canvasH: number,
  scale: number
): number => {
  const px = p.x * canvasW * scale;
  const py = p.y * canvasH * scale;
  const ax = a.x * canvasW * scale;
  const ay = a.y * canvasH * scale;
  const bx = b.x * canvasW * scale;
  const by = b.y * canvasH * scale;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
};

export const findSplineInsertIndexPx = (
  world: Waypoint,
  ctrls: Waypoint[],
  canvasW: number,
  canvasH: number,
  scale: number,
  hitRadiusPx = 11
): number => {
  const n = ctrls.length;
  if (n < 2) return -1;
  const curve = sampleBSpline(ctrls, Math.max(24, n * 8));
  let bestDist = hitRadiusPx;
  let bestU = -1;
  for (let i = 0; i < curve.length - 1; i++) {
    const d = distToSegmentPx(world, curve[i], curve[i + 1], canvasW, canvasH, scale);
    if (d < bestDist) {
      bestDist = d;
      bestU = (i + 0.5) / (curve.length - 1);
    }
  }
  if (bestU < 0) return -1;
  return Math.max(1, Math.min(n - 1, Math.round(bestU * (n - 1))));
};

export type ManeuverTemplate =
  | 'straight'
  | 'left'
  | 'right'
  | 'lc_left'
  | 'lc_right'
  | 's_left_right'
  | 's_right_left';

export const buildTrajectoryTemplate = (
  type: ManeuverTemplate,
  numPoints = 33
): { control_points: Waypoint[]; waypoints: Waypoint[] } => {
  const presets: Record<ManeuverTemplate, Waypoint[]> = {
    straight: [
      { x: 0.5, y: 0.92 },
      { x: 0.5, y: 0.74 },
      { x: 0.5, y: 0.56 },
      { x: 0.5, y: 0.38 },
    ],
    left: [
      { x: 0.5, y: 0.92 },
      { x: 0.48, y: 0.68 },
      { x: 0.36, y: 0.52 },
      { x: 0.16, y: 0.48 },
    ],
    right: [
      { x: 0.5, y: 0.92 },
      { x: 0.52, y: 0.68 },
      { x: 0.64, y: 0.52 },
      { x: 0.84, y: 0.48 },
    ],
    lc_left: [
      { x: 0.5, y: 0.92 },
      { x: 0.48, y: 0.72 },
      { x: 0.35, y: 0.58 },
      { x: 0.34, y: 0.38 },
    ],
    lc_right: [
      { x: 0.5, y: 0.92 },
      { x: 0.52, y: 0.72 },
      { x: 0.65, y: 0.58 },
      { x: 0.66, y: 0.38 },
    ],
    s_left_right: [
      { x: 0.5, y: 0.92 },
      { x: 0.42, y: 0.78 },
      { x: 0.28, y: 0.66 },
      { x: 0.52, y: 0.54 },
      { x: 0.7, y: 0.44 },
      { x: 0.58, y: 0.34 },
    ],
    s_right_left: [
      { x: 0.5, y: 0.92 },
      { x: 0.58, y: 0.78 },
      { x: 0.72, y: 0.66 },
      { x: 0.48, y: 0.54 },
      { x: 0.3, y: 0.44 },
      { x: 0.42, y: 0.34 },
    ],
  };
  const control_points = presets[type].map((p) => ({ ...p }));
  return { control_points, waypoints: sampleBSpline(control_points, numPoints) };
};

export const pointInPolygon = (pt: Waypoint, vertices: Waypoint[]): boolean => {
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const xi = vertices[i].x;
    const yi = vertices[i].y;
    const xj = vertices[j].x;
    const yj = vertices[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
};

export const hitTestBBox = (world: Waypoint, bboxes: BBox[]): number =>
  bboxes.reduce((bestIdx, box, idx) => {
    const inside =
      Math.abs(box.cx - world.x) <= box.w / 2 && Math.abs(box.cy - world.y) <= box.h / 2;
    if (!inside) return bestIdx;
    if (bestIdx === -1) return idx;
    return box.w * box.h < bboxes[bestIdx].w * bboxes[bestIdx].h ? idx : bestIdx;
  }, -1);

export const hitTestResizeHandlePx = (
  world: Waypoint,
  box: BBox,
  canvasW: number,
  canvasH: number,
  scale: number,
  radiusPx = 9
): ResizeHandle | null => {
  const x1 = box.cx - box.w / 2;
  const y1 = box.cy - box.h / 2;
  const x2 = box.cx + box.w / 2;
  const y2 = box.cy + box.h / 2;
  const mx = box.cx;
  const my = box.cy;

  const handles: [ResizeHandle, Waypoint][] = [
    ['tl', { x: x1, y: y1 }],
    ['tr', { x: x2, y: y1 }],
    ['bl', { x: x1, y: y2 }],
    ['br', { x: x2, y: y2 }],
    ['t', { x: mx, y: y1 }],
    ['b', { x: mx, y: y2 }],
    ['l', { x: x1, y: my }],
    ['r', { x: x2, y: my }],
  ];

  let best: ResizeHandle | null = null;
  let bestD = radiusPx;
  for (const [key, pt] of handles) {
    const d = distPx(world, pt, canvasW, canvasH, scale);
    if (d < bestD) {
      bestD = d;
      best = key;
    }
  }
  return best;
};

export const handleCursorClass = (handle: ResizeHandle | null): string => {
  if (!handle) return '';
  if (handle === 'tl' || handle === 'br') return 'cursor-nwse-resize';
  if (handle === 'tr' || handle === 'bl') return 'cursor-nesw-resize';
  if (handle === 't' || handle === 'b') return 'cursor-ns-resize';
  return 'cursor-ew-resize';
};
