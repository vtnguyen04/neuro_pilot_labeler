import { ImageOff } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { getClassColor, getLaneColor, getPolygonColor } from '../../theme/tokens';
import { BBox, LabelState, Polygon, Polyline, Sample, Waypoint } from '../../types';
import { sampleCatmullRomSpline } from '../canvas/geometry';

interface SampleMiniPreviewProps {
  sample: Sample;
}

function parseSampleLabel(sample: Sample): Partial<LabelState> | null {
  try {
    if (typeof sample.data === 'string') return JSON.parse(sample.data) as Partial<LabelState>;
    if (typeof sample.data === 'object' && sample.data !== null) return sample.data;
    return {
      bboxes: sample.bboxes,
      waypoints: sample.waypoints,
      control_points: sample.control_points,
      polylines: sample.polylines,
      polygons: sample.polygons,
    };
  } catch {
    return null;
  }
}

export const SampleMiniPreview: React.FC<SampleMiniPreviewProps> = ({ sample }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cancelled = false;
    setFailed(false);
    const img = new Image();
    img.src = `/api/v1/labels/image/${encodeURIComponent(sample.filename)}`;
    img.onerror = () => {
      if (!cancelled) setFailed(true);
    };
    img.onload = () => {
      if (cancelled) return;
      const natW = img.naturalWidth || 320;
      const natH = img.naturalHeight || 240;
      const maxDim = 400;
      const scale = Math.min(1, maxDim / Math.max(natW, natH));
      const w = Math.max(1, Math.round(natW * scale));
      const h = Math.max(1, Math.round(natH * scale));
      canvas.width = w;
      canvas.height = h;
      ctx.drawImage(img, 0, 0, w, h);

      const data = parseSampleLabel(sample);
      if (!data) return;

      (data.polygons || []).forEach((pg: Polygon) => {
        if (pg.points.length < 3) return;
        const color = getPolygonColor(pg.category);
        ctx.beginPath();
        pg.points.forEach((pt, idx) =>
          idx === 0 ? ctx.moveTo(pt.x * w, pt.y * h) : ctx.lineTo(pt.x * w, pt.y * h)
        );
        ctx.closePath();
        ctx.fillStyle = `${color}40`;
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      });

      (data.polylines || []).forEach((ln: Polyline) => {
        if (ln.points.length < 2) return;
        ctx.strokeStyle = getLaneColor(ln.lane_type);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ln.points.forEach((pt, idx) =>
          idx === 0 ? ctx.moveTo(pt.x * w, pt.y * h) : ctx.lineTo(pt.x * w, pt.y * h)
        );
        ctx.stroke();
      });

      (data.bboxes || []).forEach((b: BBox) => {
        ctx.strokeStyle = b.is_cipo ? '#ef4444' : getClassColor(b.category);
        ctx.lineWidth = b.is_cipo ? 2.5 : 2;
        ctx.strokeRect((b.cx - b.w / 2) * w, (b.cy - b.h / 2) * h, b.w * w, b.h * h);
      });

      const rawWps: Waypoint[] = data.waypoints || [];
      const rawCtrls: Waypoint[] = data.control_points || [];
      const path =
        rawWps.length >= 2
          ? rawWps
          : rawCtrls.length >= 2
            ? sampleCatmullRomSpline(rawCtrls, 24)
            : [];
      if (path.length >= 2) {
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        path.forEach((p, idx) =>
          idx === 0 ? ctx.moveTo(p.x * w, p.y * h) : ctx.lineTo(p.x * w, p.y * h)
        );
        ctx.stroke();
      }
    };
    return () => {
      cancelled = true;
    };
  }, [sample]);

  if (failed) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-zinc-600 text-[13px]">
        <ImageOff className="w-5 h-5" />
        <span>Missing</span>
      </div>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-full object-contain opacity-95 group-hover:opacity-100 transition-opacity"
    />
  );
};
