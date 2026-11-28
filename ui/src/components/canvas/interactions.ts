/** Pure pointer hit-test and drag mutation helpers for AnnotatorCanvas. */

import { CanvasSelection, LabelState, ToolMode, Waypoint } from '../../types';
import {
  clamp01,
  distToSegment,
  findSplineInsertIndex,
  hitTestBBox,
  hitTestResizeHandle,
  pointInPolygon,
  sampleCatmullRomSpline,
} from './geometry';

export type DragState =
  | { type: 'pan'; startX: number; startY: number }
  | { type: 'bbox_move'; index: number; startX: number; startY: number }
  | { type: 'bbox_resize'; index: number; handle: 'tl' | 'tr' | 'bl' | 'br' }
  | { type: 'lane_pt'; laneIdx: number; ptIdx: number }
  | { type: 'poly_pt'; polyIdx: number; ptIdx: number }
  | { type: 'ctrl_pt'; ptIdx: number }
  | { type: 'wp_pt'; ptIdx: number };

export function applyDragUpdate(
  drag: DragState,
  world: Waypoint,
  prevWorld: Waypoint,
  labelData: LabelState,
  numWaypoints = 33
): Partial<LabelState> | null {
  if (drag.type === 'bbox_move') {
    const next = [...labelData.bboxes];
    const b = next[drag.index];
    if (!b) return null;
    const cx = Math.max(b.w / 2, Math.min(1 - b.w / 2, b.cx + (world.x - prevWorld.x)));
    const cy = Math.max(b.h / 2, Math.min(1 - b.h / 2, b.cy + (world.y - prevWorld.y)));
    next[drag.index] = { ...b, cx, cy };
    return { bboxes: next };
  }

  if (drag.type === 'bbox_resize') {
    const next = [...labelData.bboxes];
    const b = next[drag.index];
    if (!b) return null;
    let x1 = b.cx - b.w / 2;
    let y1 = b.cy - b.h / 2;
    let x2 = b.cx + b.w / 2;
    let y2 = b.cy + b.h / 2;
    if (drag.handle.includes('l')) x1 = world.x;
    if (drag.handle.includes('r')) x2 = world.x;
    if (drag.handle.includes('t')) y1 = world.y;
    if (drag.handle.includes('b')) y2 = world.y;
    const fx1 = clamp01(Math.min(x1, x2));
    const fx2 = clamp01(Math.max(x1, x2));
    const fy1 = clamp01(Math.min(y1, y2));
    const fy2 = clamp01(Math.max(y1, y2));
    next[drag.index] = {
      ...b,
      cx: (fx1 + fx2) / 2,
      cy: (fy1 + fy2) / 2,
      w: fx2 - fx1,
      h: fy2 - fy1,
    };
    return { bboxes: next };
  }

  if (drag.type === 'lane_pt') {
    return {
      polylines: labelData.polylines.map((ln, idx) =>
        idx !== drag.laneIdx
          ? ln
          : { ...ln, points: ln.points.map((p, pi) => (pi === drag.ptIdx ? world : p)) }
      ),
    };
  }

  if (drag.type === 'poly_pt') {
    return {
      polygons: labelData.polygons.map((pg, idx) =>
        idx !== drag.polyIdx
          ? pg
          : { ...pg, points: pg.points.map((p, pi) => (pi === drag.ptIdx ? world : p)) }
      ),
    };
  }

  if (drag.type === 'ctrl_pt') {
    const nextCtrls = labelData.control_points.map((p, i) => (i === drag.ptIdx ? world : p));
    return {
      control_points: nextCtrls,
      waypoints: nextCtrls.length >= 2 ? sampleCatmullRomSpline(nextCtrls, numWaypoints) : [],
    };
  }

  if (drag.type === 'wp_pt') {
    const nextWps = labelData.waypoints.map((p, i) => (i === drag.ptIdx ? world : p));
    return { waypoints: nextWps, control_points: [] };
  }

  return null;
}

export interface PointerDownOutcome {
  drag?: DragState;
  selection?: CanvasSelection;
  patch?: Partial<LabelState>;
  addDraftPoint?: Waypoint;
  commitDraft?: boolean;
  startBox?: Waypoint;
}

export function resolveCanvasPointerDown(
  mode: ToolMode,
  world: Waypoint,
  clientX: number,
  clientY: number,
  hitR: number,
  labelData: LabelState,
  selection: CanvasSelection,
  draftPoints: Waypoint[],
  numWaypoints = 33
): PointerDownOutcome {
  if (mode === 'trajectory') {
    // 1. Hit existing spline control handle -> drag it
    const ci = labelData.control_points.findIndex(
      (p) => Math.hypot(p.x - world.x, p.y - world.y) < hitR
    );
    if (ci !== -1) return { drag: { type: 'ctrl_pt', ptIdx: ci } };

    // 2. Click directly on the spline curve -> insert a new handle at that exact segment & drag it
    if (labelData.control_points.length >= 2) {
      const insertIdx = findSplineInsertIndex(world, labelData.control_points, hitR * 1.15);
      if (insertIdx !== -1) {
        const nextCtrls = [
          ...labelData.control_points.slice(0, insertIdx),
          world,
          ...labelData.control_points.slice(insertIdx),
        ];
        return {
          drag: { type: 'ctrl_pt', ptIdx: insertIdx },
          patch: {
            control_points: nextCtrls,
            waypoints: sampleCatmullRomSpline(nextCtrls, numWaypoints),
          },
        };
      }
    }

    // 3. Legacy frame without control handles -> allow dragging individual waypoints
    if (labelData.control_points.length === 0) {
      const wi = labelData.waypoints.findIndex(
        (p) => Math.hypot(p.x - world.x, p.y - world.y) < hitR
      );
      if (wi !== -1) return { drag: { type: 'wp_pt', ptIdx: wi } };
    }

    // 4. Click empty space -> append arbitrary N-th control point (unlimited for S-curves / roundabouts)
    const nextCtrls = [...labelData.control_points, world];
    return {
      patch: {
        control_points: nextCtrls,
        waypoints:
          nextCtrls.length >= 2
            ? sampleCatmullRomSpline(nextCtrls, numWaypoints)
            : labelData.waypoints,
      },
    };
  }

  if (mode === 'lane') {
    for (let li = 0; li < labelData.polylines.length; li++) {
      const pi = labelData.polylines[li].points.findIndex(
        (p) => Math.hypot(p.x - world.x, p.y - world.y) < hitR
      );
      if (pi !== -1) {
        return {
          selection: { kind: 'lane', index: li },
          drag: { type: 'lane_pt', laneIdx: li, ptIdx: pi },
        };
      }
    }
    return { addDraftPoint: world };
  }

  if (mode === 'polygon') {
    if (
      draftPoints.length >= 3 &&
      Math.hypot(draftPoints[0].x - world.x, draftPoints[0].y - world.y) < hitR * 1.3
    ) {
      return { commitDraft: true };
    }
    if (draftPoints.length === 0) {
      for (let pi = 0; pi < labelData.polygons.length; pi++) {
        const vi = labelData.polygons[pi].points.findIndex(
          (p) => Math.hypot(p.x - world.x, p.y - world.y) < hitR
        );
        if (vi !== -1) {
          return {
            selection: { kind: 'polygon', index: pi },
            drag: { type: 'poly_pt', polyIdx: pi, ptIdx: vi },
          };
        }
      }
    }
    return { addDraftPoint: world };
  }

  // Select or BBox mode
  if (selection.kind === 'bbox' && selection.index !== null && labelData.bboxes[selection.index]) {
    const handle = hitTestResizeHandle(world, labelData.bboxes[selection.index], hitR);
    if (handle) return { drag: { type: 'bbox_resize', index: selection.index, handle } };
  }

  const boxIdx = hitTestBBox(world, labelData.bboxes);
  if (boxIdx !== -1) {
    return {
      selection: { kind: 'bbox', index: boxIdx },
      drag: { type: 'bbox_move', index: boxIdx, startX: clientX, startY: clientY },
    };
  }

  if (mode === 'select') {
    const laneIdx = labelData.polylines.findIndex((ln) =>
      ln.points.some(
        (pt, idx) => idx < ln.points.length - 1 && distToSegment(world, pt, ln.points[idx + 1]) < hitR
      )
    );
    if (laneIdx !== -1) return { selection: { kind: 'lane', index: laneIdx } };

    const polyIdx = labelData.polygons.findIndex((pg) => pointInPolygon(world, pg.points));
    if (polyIdx !== -1) return { selection: { kind: 'polygon', index: polyIdx } };

    return { selection: { kind: null, index: null } };
  }

  return { startBox: world, selection: { kind: null, index: null } };
}
