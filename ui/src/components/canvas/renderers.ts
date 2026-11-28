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
    ctx.fillStyle = isSel ? `${color}4d` : `${color}28`;
    ctx.fill();
    ctx.strokeStyle = isSel ? '#ffffff' : color;
    ctx.lineWidth = (isSel ? 2.5 : 1.75) / scale;
    ctx.stroke();

    poly.points.forEach((pt) => {
      ctx.fillStyle = isSel ? '#ffffff' : color;
      ctx.beginPath();
      ctx.arc(pt.x * w, pt.y * h, (isSel ? 4.5 : 3) / scale, 0, Math.PI * 2);
      ctx.fill();
      if (isSel) {
        ctx.strokeStyle = '#0a0b0d';
        ctx.lineWidth = 1 / scale;
        ctx.stroke();
      }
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
    ctx.lineWidth = (isSel ? 4 : 2.75) / scale;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (lane.style === 'dashed') {
      ctx.setLineDash([10 / scale, 7 / scale]);
    } else if (lane.style === 'double') {
      ctx.lineWidth = (isSel ? 5 : 4) / scale;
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
      ctx.arc(pt.x * w, pt.y * h, (isSel ? 5 : 3.2) / scale, 0, Math.PI * 2);
      ctx.fill();
      if (isSel) {
        ctx.strokeStyle = '#0a0b0d';
        ctx.lineWidth = 1 / scale;
        ctx.stroke();
      }
    });

    const first = lane.points[0];
    ctx.font = `600 ${11.5 / scale}px Inter, system-ui, sans-serif`;
    const tag = lane.lane_type;
    const tw = ctx.measureText(tag).width;
    const padX = 5 / scale;
    const lh = 17 / scale;
    const tx = Math.max(2 / scale, Math.min(w - tw - padX * 2 - 2 / scale, first.x * w));
    const ty = first.y * h - lh - 3 / scale < 0 ? first.y * h + 4 / scale : first.y * h - lh - 3 / scale;
    ctx.fillStyle = 'rgba(10, 11, 13, 0.88)';
    ctx.fillRect(tx, ty, tw + padX * 2, lh);
    ctx.fillStyle = color;
    ctx.fillRect(tx, ty, 2.5 / scale, lh);
    ctx.fillStyle = '#f3f4f6';
    ctx.fillText(tag, tx + padX + 1 / scale, ty + lh - 4.5 / scale);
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

    ctx.fillStyle = isSel ? 'rgba(59, 130, 246, 0.14)' : `${color}1c`;
    ctx.fillRect(x, y, bw, bh);

    ctx.strokeStyle = isSel ? '#ffffff' : color;
    ctx.lineWidth = (isSel ? 2.5 : 1.8) / scale;
    ctx.strokeRect(x, y, bw, bh);

    // 8 resize handles (4 corners + 4 edge midpoints)
    if (isSel) {
      const hs = 4.5 / scale;
      const handles: [number, number][] = [
        [x, y],
        [x + bw / 2, y],
        [x + bw, y],
        [x + bw, y + bh / 2],
        [x + bw, y + bh],
        [x + bw / 2, y + bh],
        [x, y + bh],
        [x, y + bh / 2],
      ];
      handles.forEach(([px, py]) => {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(px - hs, py - hs, hs * 2, hs * 2);
        ctx.strokeStyle = '#0a0b0d';
        ctx.lineWidth = 1.2 / scale;
        ctx.strokeRect(px - hs, py - hs, hs * 2, hs * 2);
      });
    }

    const baseName = classNames[box.category] || `cls_${box.category}`;
    const trackSuffix = box.track_id != null ? ` #${box.track_id}` : '';
    const cipoPrefix = box.is_cipo ? 'CIPO · ' : '';
    const label = `${cipoPrefix}${baseName}${trackSuffix}`;

    ctx.font = `600 ${12 / scale}px Inter, system-ui, sans-serif`;
    const tw = ctx.measureText(label).width;
    const lh = 19 / scale;
    const padX = 6 / scale;
    const badgeW = tw + padX * 2 + 4 / scale;
    const lx = Math.max(0, Math.min(w - badgeW, x));
    // Flip label inside box top if box touches top edge of image
    const ly = y - lh < 1 / scale ? Math.min(h - lh, y + 1 / scale) : y - lh;

    ctx.fillStyle = isSel ? 'rgba(20, 22, 26, 0.96)' : 'rgba(10, 11, 13, 0.88)';
    ctx.fillRect(lx, ly, badgeW, lh);
    ctx.fillStyle = color;
    ctx.fillRect(lx, ly, 3 / scale, lh);
    ctx.fillStyle = isSel ? '#ffffff' : '#f3f4f6';
    ctx.fillText(label, lx + padX + 2 / scale, ly + lh - 5 / scale);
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
    ctx.save();
    ctx.strokeStyle = 'rgba(10, 11, 13, 0.55)';
    ctx.lineWidth = 6 / scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    waypoints.forEach((p, i) => {
      if (i === 0) ctx.moveTo(p.x * w, p.y * h);
      else ctx.lineTo(p.x * w, p.y * h);
    });
    ctx.stroke();

    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 3.5 / scale;
    ctx.stroke();
    ctx.restore();

    const wpRadius = (waypoints.length > 24 ? 2.0 : 2.8) / scale;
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
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.5)';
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
      const r = (isStart || isEnd ? 7.5 : 6) / scale;
      ctx.beginPath();
      ctx.arc(p.x * w, p.y * h, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0a0b0d';
      ctx.lineWidth = 1.6 / scale;
      ctx.stroke();

      ctx.font = `700 ${9.5 / scale}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = '#0a0b0d';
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
  ctx.lineWidth = 2.25 / scale;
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
    ctx.strokeStyle = '#0a0b0d';
    ctx.lineWidth = 1.2 / scale;
    ctx.stroke();
  });
}
