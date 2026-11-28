import { ImageOff } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { getClassColor, getLaneColor, getPolygonColor } from '../../theme/tokens';
import { BBox, LabelState, Polygon, Polyline, Waypoint } from '../../types';
import { sampleCatmullRomSpline } from '../canvas/geometry';

export interface SamplePreviewInput extends Partial<LabelState> {
  filename: string;
  data?: string | Partial<LabelState> | null;
}

export interface PredPreviewOverlay {
  bboxes?: BBox[];
  waypoints?: Waypoint[];
}

interface SampleMiniPreviewProps {
  sample: SamplePreviewInput;
  maxDim?: number;
  predOverlay?: PredPreviewOverlay | null;
}

function parseSampleLabel(sample: SamplePreviewInput): Partial<LabelState> | null {
  try {
    if (typeof sample.data === 'string' && sample.data.length > 0) {
      return JSON.parse(sample.data) as Partial<LabelState>;
    }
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

export const SampleMiniPreview: React.FC<SampleMiniPreviewProps> = ({
  sample,
  maxDim = 360,
  predOverlay = null,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [inView, setInView] = useState(false);
  const [failed, setFailed] = useState(false);

  // Defer thumbnail decode until card scrolls near viewport
  useEffect(() => {
    const el = containerRef.current;
    if (!el || inView) return;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          io.disconnect();
        }
      },
      { rootMargin: '250px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [inView]);

  useEffect(() => {
    if (!inView) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cancelled = false;
    setFailed(false);
    const img = new Image();
    img.decoding = 'async';
    img.src = `/api/v1/labels/image/${encodeURIComponent(sample.filename)}?w=${maxDim}`;
    img.onerror = () => {
      if (!cancelled) setFailed(true);
    };
    img.onload = () => {
      if (cancelled) return;
      const natW = img.naturalWidth || 320;
      const natH = img.naturalHeight || 240;
      const scale = Math.min(1, maxDim / Math.max(natW, natH));
      const w = Math.max(1, Math.round(natW * scale));
      const h = Math.max(1, Math.round(natH * scale));
      canvas.width = w;
      canvas.height = h;
      ctx.drawImage(img, 0, 0, w, h);

      const data = parseSampleLabel(sample);
      if (data) {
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
      }

      if (predOverlay) {
        ctx.save();
        ctx.setLineDash([4, 3]);
        (predOverlay.bboxes || []).forEach((b: BBox) => {
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 1.5;
          ctx.strokeRect((b.cx - b.w / 2) * w, (b.cy - b.h / 2) * h, b.w * w, b.h * h);
        });
        const predWps = predOverlay.waypoints || [];
        if (predWps.length >= 2) {
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 2;
          ctx.beginPath();
          predWps.forEach((p, idx) =>
            idx === 0 ? ctx.moveTo(p.x * w, p.y * h) : ctx.lineTo(p.x * w, p.y * h)
          );
          ctx.stroke();
        }
        ctx.restore();
      }
    };
    return () => {
      cancelled = true;
    };
  }, [sample, inView, maxDim, predOverlay]);

  if (failed) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-zinc-600 text-[13px]">
        <ImageOff className="w-5 h-5" />
        <span>Missing</span>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="w-full h-full flex items-center justify-center">
      <canvas
        ref={canvasRef}
        className="w-full h-full object-contain opacity-95 group-hover:opacity-100 transition-opacity"
      />
    </div>
  );
};
