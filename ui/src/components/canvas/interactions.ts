/** Pure pointer hit-test and drag mutation helpers for AnnotatorCanvas. */

import {
  BBox,
  CanvasSelection,
  LabelState,
  LayerVisibility,
  ToolMode,
  Waypoint,
} from '../../types';
import {
  clamp01,
  distPx,
  distToSegmentPx,
  findSplineInsertIndexPx,
  fitBSplineHandles,
  hitTestBBox,
  hitTestResizeHandlePx,
  pointInPolygon,
  ResizeHandle,
  sampleCatmullRomSpline,
} from './geometry';

const MIN_BOX_SIZE = 0.002;

export type DragState =
  | { type: 'pan'; startX: number; startY: number }
  | {
      type: 'bbox_move';
      index: number;
      startWorld: Waypoint;
      origBox: BBox;
      startClientX: number;
      startClientY: number;
    }
  | { type: 'bbox_resize'; index: number; handle: ResizeHandle; origBox: BBox }
  | { type: 'lane_pt'; laneIdx: number; ptIdx: number }
  | { type: 'poly_pt'; polyIdx: number; ptIdx: number }
  | { type: 'ctrl_pt'; ptIdx: number }
  | { type: 'wp_pt'; ptIdx: number };

export function applyDragUpdate(
  drag: DragState,
  world: Waypoint,
  labelData: LabelState,
  numWaypoints = 33
): Partial<LabelState> | null {
  if (drag.type === 'bbox_move') {
    const next = [...labelData.bboxes];
    const b = next[drag.index];
    if (!b) return null;
    const dx = world.x - drag.startWorld.x;
    const dy = world.y - drag.startWorld.y;
    const cx = Math.max(
      drag.origBox.w / 2,
      Math.min(1 - drag.origBox.w / 2, drag.origBox.cx + dx)
    );
    const cy = Math.max(
      drag.origBox.h / 2,
      Math.min(1 - drag.origBox.h / 2, drag.origBox.cy + dy)
    );
    next[drag.index] = { ...b, cx, cy };
    return { bboxes: next };
  }

  if (drag.type === 'bbox_resize') {
    const next = [...labelData.bboxes];
    const b = next[drag.index];
    if (!b) return null;
    let x1 = drag.origBox.cx - drag.origBox.w / 2;
    let y1 = drag.origBox.cy - drag.origBox.h / 2;
    let x2 = drag.origBox.cx + drag.origBox.w / 2;
    let y2 = drag.origBox.cy + drag.origBox.h / 2;

    if (drag.handle.includes('l')) x1 = world.x;
    if (drag.handle.includes('r')) x2 = world.x;
    if (drag.handle.includes('t')) y1 = world.y;
    if (drag.handle.includes('b')) y2 = world.y;

    let fx1 = clamp01(Math.min(x1, x2));
    let fx2 = clamp01(Math.max(x1, x2));
    let fy1 = clamp01(Math.min(y1, y2));
    let fy2 = clamp01(Math.max(y1, y2));

    if (fx2 - fx1 < MIN_BOX_SIZE) {
      if (fx1 + MIN_BOX_SIZE <= 1) fx2 = fx1 + MIN_BOX_SIZE;
      else fx1 = Math.max(0, fx2 - MIN_BOX_SIZE);
    }
    if (fy2 - fy1 < MIN_BOX_SIZE) {
      if (fy1 + MIN_BOX_SIZE <= 1) fy2 = fy1 + MIN_BOX_SIZE;
      else fy1 = Math.max(0, fy2 - MIN_BOX_SIZE);
    }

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
  canvasW: number,
  canvasH: number,
  scale: number,
  labelData: LabelState,
  selection: CanvasSelection,
  draftPoints: Waypoint[],
  visibility: LayerVisibility,
  numWaypoints = 33,
  clientX = 0,
  clientY = 0,
  shiftKey = false
): PointerDownOutcome {
  const vertexHitPx = 10;

  if (mode === 'trajectory') {
    if (!visibility.trajectory) return {};

    // 1. Hit existing spline control handle -> drag it
    const ci = labelData.control_points.findIndex(
      (p) => distPx(p, world, canvasW, canvasH, scale) < vertexHitPx
    );
    if (ci !== -1) return { drag: { type: 'ctrl_pt', ptIdx: ci } };

    // 2. Click directly on the spline curve -> insert a new handle at that exact segment & drag it
    if (labelData.control_points.length >= 2) {
      const insertIdx = findSplineInsertIndexPx(
        world,
        labelData.control_points,
        canvasW,
        canvasH,
        scale,
        12
      );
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

    // 3. Legacy frame without control handles -> drag existing waypoints or fit handles on curve click
    if (labelData.control_points.length === 0 && labelData.waypoints.length >= 2) {
      const wi = labelData.waypoints.findIndex(
        (p) => distPx(p, world, canvasW, canvasH, scale) < vertexHitPx
      );
      if (wi !== -1) return { drag: { type: 'wp_pt', ptIdx: wi } };

      const nearCurve = labelData.waypoints.some(
        (pt, i) =>
          i < labelData.waypoints.length - 1 &&
          distToSegmentPx(world, pt, labelData.waypoints[i + 1], canvasW, canvasH, scale) < 12
      );
      if (nearCurve) {
        const fitted = fitBSplineHandles(labelData.waypoints, 4);
        return {
          patch: {
            control_points: fitted,
            waypoints: sampleCatmullRomSpline(fitted, numWaypoints),
          },
        };
      }
      // Do not silently destroy legacy waypoints on an accidental stray click
      return {};
    }

    // 4. Click empty space -> append N-th control point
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
    if (!visibility.lanes) return {};
    if (draftPoints.length === 0) {
      for (let li = 0; li < labelData.polylines.length; li++) {
        const pi = labelData.polylines[li].points.findIndex(
          (p) => distPx(p, world, canvasW, canvasH, scale) < vertexHitPx
        );
        if (pi !== -1) {
          return {
            selection: { kind: 'lane', index: li },
            drag: { type: 'lane_pt', laneIdx: li, ptIdx: pi },
          };
        }
      }
    }
    return { addDraftPoint: world };
  }

  if (mode === 'polygon') {
    if (!visibility.polygons) return {};
    if (
      draftPoints.length >= 3 &&
      distPx(draftPoints[0], world, canvasW, canvasH, scale) < 14
    ) {
      return { commitDraft: true };
    }
    if (draftPoints.length === 0) {
      for (let pi = 0; pi < labelData.polygons.length; pi++) {
        const vi = labelData.polygons[pi].points.findIndex(
          (p) => distPx(p, world, canvasW, canvasH, scale) < vertexHitPx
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

  // BBox mode: click existing box to select/move/resize directly; click empty space or Shift+Drag to draw
  if (mode === 'bbox') {
    if (!visibility.bboxes) return {};
    if (!shiftKey) {
      if (
        selection.kind === 'bbox' &&
        selection.index !== null &&
        labelData.bboxes[selection.index]
      ) {
        const box = labelData.bboxes[selection.index];
        const handle = hitTestResizeHandlePx(world, box, canvasW, canvasH, scale, 11);
        if (handle) {
          return {
            drag: {
              type: 'bbox_resize',
              index: selection.index,
              handle,
              origBox: { ...box },
            },
          };
        }
      }
      const boxIdx = hitTestBBox(world, labelData.bboxes);
      if (boxIdx !== -1) {
        return {
          selection: { kind: 'bbox', index: boxIdx },
          drag: {
            type: 'bbox_move',
            index: boxIdx,
            startWorld: { ...world },
            origBox: { ...labelData.bboxes[boxIdx] },
            startClientX: clientX,
            startClientY: clientY,
          },
        };
      }
    }
    return { startBox: world, selection: { kind: null, index: null } };
  }

  // Select mode: hit-test ONLY visible layers
  if (visibility.bboxes) {
    if (
      selection.kind === 'bbox' &&
      selection.index !== null &&
      labelData.bboxes[selection.index]
    ) {
      const box = labelData.bboxes[selection.index];
      const handle = hitTestResizeHandlePx(world, box, canvasW, canvasH, scale, 11);
      if (handle) {
        return {
          drag: {
            type: 'bbox_resize',
            index: selection.index,
            handle,
            origBox: { ...box },
          },
        };
      }
    }

    const boxIdx = hitTestBBox(world, labelData.bboxes);
    if (boxIdx !== -1) {
      return {
        selection: { kind: 'bbox', index: boxIdx },
        drag: {
          type: 'bbox_move',
          index: boxIdx,
          startWorld: { ...world },
          origBox: { ...labelData.bboxes[boxIdx] },
          startClientX: clientX,
          startClientY: clientY,
        },
      };
    }
  }

  if (visibility.lanes) {
    for (let li = 0; li < labelData.polylines.length; li++) {
      const pi = labelData.polylines[li].points.findIndex(
        (p) => distPx(p, world, canvasW, canvasH, scale) < vertexHitPx
      );
      if (pi !== -1) {
        return {
          selection: { kind: 'lane', index: li },
          drag: { type: 'lane_pt', laneIdx: li, ptIdx: pi },
        };
      }
    }
    const laneIdx = labelData.polylines.findIndex((ln) =>
      ln.points.some(
        (pt, idx) =>
          idx < ln.points.length - 1 &&
          distToSegmentPx(world, pt, ln.points[idx + 1], canvasW, canvasH, scale) < 10
      )
    );
    if (laneIdx !== -1) return { selection: { kind: 'lane', index: laneIdx } };
  }

  if (visibility.polygons) {
    for (let pi = 0; pi < labelData.polygons.length; pi++) {
      const vi = labelData.polygons[pi].points.findIndex(
        (p) => distPx(p, world, canvasW, canvasH, scale) < vertexHitPx
      );
      if (vi !== -1) {
        return {
          selection: { kind: 'polygon', index: pi },
          drag: { type: 'poly_pt', polyIdx: pi, ptIdx: vi },
        };
      }
    }
    const polyIdx = labelData.polygons.findIndex((pg) => pointInPolygon(world, pg.points));
    if (polyIdx !== -1) return { selection: { kind: 'polygon', index: polyIdx } };
  }

  return { selection: { kind: null, index: null } };
}
