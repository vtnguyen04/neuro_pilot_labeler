/** Modular Canvas2D layer renderers for all self-driving annotation primitives. */

import { getClassColor, getLaneColor, getPolygonColor } from '../../theme/tokens';
import { BBox, CanvasSelection, Polygon, Polyline, Waypoint } from '../../types';

export function drawPolygons(
  ctx: CanvasRenderingContext2D,
  polygons: Polygon[],
  w: number,
  h: number,
  scale: number,
  selection: CanvasSelection
): void {
  polygons.forEach((poly, idx) => {
    if (poly.points.length < 2) return;
    const isSel = selection.kind === 'polygon' && selection.index === idx;
    const color = getPolygonColor(poly.category);

    ctx.beginPath();
    poly.points.forEach((pt, i) => {
      if (i === 0) ctx.moveTo(pt.x * w, pt.y * h);
      else ctx.lineTo(pt.x * w, pt.y * h);
    });
    ctx.closePath();
    ctx.fillStyle = isSel ? `${color}55` : `${color}30`;
    ctx.fill();
    ctx.strokeStyle = isSel ? '#ffffff' : color;
    ctx.lineWidth = (isSel ? 3 : 2) / scale;
    ctx.stroke();

    poly.points.forEach((pt) => {
      ctx.fillStyle = isSel ? '#ffffff' : color;
      ctx.beginPath();
      ctx.arc(pt.x * w, pt.y * h, (isSel ? 5 : 3.5) / scale, 0, Math.PI * 2);
      ctx.fill();
    });
  });
}

export function drawLanes(
  ctx: CanvasRenderingContext2D,
  polylines: Polyline[],
  w: number,
  h: number,
  scale: number,
  selection: CanvasSelection
): void {
  polylines.forEach((lane, idx) => {
    if (lane.points.length < 2) return;
    const isSel = selection.kind === 'lane' && selection.index === idx;
    const color = getLaneColor(lane.lane_type);

    ctx.save();
    ctx.strokeStyle = isSel ? '#ffffff' : color;
    ctx.lineWidth = (isSel ? 4.5 : 3) / scale;
    if (lane.style === 'dashed') {
      ctx.setLineDash([10 / scale, 7 / scale]);
    } else if (lane.style === 'double') {
      ctx.lineWidth = (isSel ? 5.5 : 4.5) / scale;
    }
    ctx.beginPath();
    lane.points.forEach((pt, i) => {
      if (i === 0) ctx.moveTo(pt.x * w, pt.y * h);
      else ctx.lineTo(pt.x * w, pt.y * h);
    });
    ctx.stroke();
    ctx.restore();

    lane.points.forEach((pt) => {
      ctx.fillStyle = isSel ? '#ffffff' : color;
      ctx.beginPath();
      ctx.arc(pt.x * w, pt.y * h, (isSel ? 5.5 : 3.5) / scale, 0, Math.PI * 2);
      ctx.fill();
    });

    const first = lane.points[0];
    ctx.font = `600 ${11 / scale}px Inter, sans-serif`;
    const tag = lane.lane_type;
    const tw = ctx.measureText(tag).width;
    ctx.fillStyle = 'rgba(11, 13, 18, 0.85)';
    ctx.fillRect(first.x * w - 2 / scale, first.y * h - 18 / scale, tw + 8 / scale, 16 / scale);
    ctx.fillStyle = color;
    ctx.fillText(tag, first.x * w + 2 / scale, first.y * h - 6 / scale);
  });
}

export function drawBBoxes(
  ctx: CanvasRenderingContext2D,
  bboxes: BBox[],
  w: number,
  h: number,
  scale: number,
  classNames: string[],
  selection: CanvasSelection
): void {
  bboxes.forEach((box, idx) => {
    const isSel = selection.kind === 'bbox' && selection.index === idx;
    const color = box.is_cipo ? '#ef4444' : getClassColor(box.category);
    const x = (box.cx - box.w / 2) * w;
    const y = (box.cy - box.h / 2) * h;
    const bw = box.w * w;
    const bh = box.h * h;

    ctx.strokeStyle = isSel ? '#ffffff' : color;
    ctx.lineWidth = (isSel ? 3 : 2) / scale;
    ctx.strokeRect(x, y, bw, bh);
    ctx.fillStyle = isSel ? 'rgba(255,255,255,0.16)' : `${color}22`;
    ctx.fillRect(x, y, bw, bh);

    if (isSel) {
      const hs = 5 / scale;
      ctx.fillStyle = '#ffffff';
      [
        [x, y],
        [x + bw, y],
        [x, y + bh],
        [x + bw, y + bh],
      ].forEach(([px, py]) => ctx.fillRect(px - hs, py - hs, hs * 2, hs * 2));
    }

    const baseName = classNames[box.category] || `cls_${box.category}`;
    const trackSuffix = box.track_id != null ? ` #${box.track_id}` : '';
    const cipoPrefix = box.is_cipo ? '[CIPO] ' : '';
    const label = `${cipoPrefix}${baseName}${trackSuffix}`;

    ctx.font = `600 ${12 / scale}px Inter, sans-serif`;
    const tw = ctx.measureText(label).width;
    const lh = 20 / scale;
    ctx.fillStyle = isSel ? '#ffffff' : color;
    ctx.fillRect(x, y - lh, tw + 10 / scale, lh);
    ctx.fillStyle = '#0b0d12';
    ctx.fillText(label, x + 5 / scale, y - 5 / scale);
  });
}

export function drawTrajectory(
  ctx: CanvasRenderingContext2D,
  waypoints: Waypoint[],
  controlPoints: Waypoint[],
  w: number,
  h: number,
  scale: number
): void {
  if (waypoints.length >= 2) {
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 4 / scale;
    ctx.beginPath();
    waypoints.forEach((p, i) => {
      if (i === 0) ctx.moveTo(p.x * w, p.y * h);
      else ctx.lineTo(p.x * w, p.y * h);
    });
    ctx.stroke();

    const wpRadius = (waypoints.length > 24 ? 2.1 : 3.0) / scale;
    waypoints.forEach((p) => {
      ctx.fillStyle = '#ecfdf5';
      ctx.beginPath();
      ctx.arc(p.x * w, p.y * h, wpRadius, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  if (controlPoints.length > 0) {
    if (controlPoints.length >= 2) {
      ctx.save();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
      ctx.lineWidth = 1.5 / scale;
      ctx.setLineDash([5 / scale, 5 / scale]);
      ctx.beginPath();
      controlPoints.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x * w, pt.y * h);
        else ctx.lineTo(pt.x * w, pt.y * h);
      });
      ctx.stroke();
      ctx.restore();
    }

    const lastIdx = controlPoints.length - 1;
    controlPoints.forEach((p, i) => {
      const isStart = i === 0;
      const isEnd = i === lastIdx && lastIdx > 0;
      ctx.fillStyle = isStart ? '#10b981' : isEnd ? '#38bdf8' : '#f59e0b';
      const r = (isStart || isEnd ? 7 : 5.5) / scale;
      ctx.beginPath();
      ctx.arc(p.x * w, p.y * h, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5 / scale;
      ctx.stroke();

      ctx.font = `700 ${9 / scale}px Inter, sans-serif`;
      ctx.fillStyle = '#0b0d12';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), p.x * w, p.y * h);
    });
    ctx.textAlign = 'start';
    ctx.textBaseline = 'alphabetic';
  }
}

export function drawDraftPoints(
  ctx: CanvasRenderingContext2D,
  points: Waypoint[],
  cursor: Waypoint,
  w: number,
  h: number,
  scale: number,
  color: string,
  closePreview: boolean
): void {
  if (points.length === 0) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5 / scale;
  ctx.setLineDash([6 / scale, 4 / scale]);
  ctx.beginPath();
  points.forEach((pt, i) => {
    if (i === 0) ctx.moveTo(pt.x * w, pt.y * h);
    else ctx.lineTo(pt.x * w, pt.y * h);
  });
  ctx.lineTo(cursor.x * w, cursor.y * h);
  if (closePreview && points.length >= 2) ctx.closePath();
  ctx.stroke();
  ctx.restore();

  points.forEach((pt, i) => {
    ctx.fillStyle = i === 0 && closePreview ? '#ffffff' : color;
    ctx.beginPath();
    ctx.arc(pt.x * w, pt.y * h, (i === 0 ? 5.5 : 4) / scale, 0, Math.PI * 2);
    ctx.fill();
  });
}
