import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCanvasTransform } from '../../hooks/useCanvasTransform';
import { getLaneColor, getPolygonColor } from '../../theme/tokens';
import {
  BBox,
  CanvasSelection,
  LabelState,
  LayerVisibility,
  ToolMode,
  Waypoint,
} from '../../types';
import { clamp01, sampleCatmullRomSpline } from './geometry';
import { applyDragUpdate, DragState, resolveCanvasPointerDown } from './interactions';
import { QuickClassPicker } from './QuickClassPicker';
import {
  drawBBoxes,
  drawDraftPoints,
  drawLanes,
  drawPolygons,
  drawTrajectory,
} from './renderers';

interface AnnotatorCanvasProps {
  imageSrc: string;
  labelData: LabelState;
  mode: ToolMode;
  visibility: LayerVisibility;
  selection: CanvasSelection;
  onSelect: (sel: CanvasSelection) => void;
  onUpdate: (patch: Partial<LabelState>) => void;
  classNames: string[];
  activeClassId: number;
  activeLaneType: string;
  activeLaneStyle: string;
  activePolygonIdx: number;
  polygonClasses: string[];
  numWaypoints?: number;
  depthOverlaySrc?: string | null;
  depthOpacity?: number;
}

export const AnnotatorCanvas: React.FC<AnnotatorCanvasProps> = ({
  imageSrc,
  labelData,
  mode,
  visibility,
  selection,
  onSelect,
  onUpdate,
  classNames,
  activeClassId,
  activeLaneType,
  activeLaneStyle,
  activePolygonIdx,
  polygonClasses,
  numWaypoints = 33,
  depthOverlaySrc,
  depthOpacity = 0.45,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [depthImg, setDepthImg] = useState<HTMLImageElement | null>(null);
  const { transform, setTransform, handleZoom, handlePan } = useCanvasTransform();

  const [drag, setDrag] = useState<DragState | null>(null);
  const [boxStart, setBoxStart] = useState<Waypoint | null>(null);
  const [draftPoints, setDraftPoints] = useState<Waypoint[]>([]);
  const [cursor, setCursor] = useState<Waypoint>({ x: 0.5, y: 0.5 });

  useEffect(() => {
    setDraftPoints([]);
    setBoxStart(null);
  }, [mode, imageSrc]);

  useEffect(() => {
    const el = new Image();
    el.src = imageSrc;
    el.onload = () => {
      setImg(el);
      setTransform({ scale: 1, x: 0, y: 0 });
    };
  }, [imageSrc, setTransform]);

  useEffect(() => {
    if (!depthOverlaySrc) {
      setDepthImg(null);
      return;
    }
    const el = new Image();
    el.src = depthOverlaySrc;
    el.onload = () => setDepthImg(el);
  }, [depthOverlaySrc]);

  const toWorld = useCallback(
    (clientX: number, clientY: number): Waypoint => {
      if (!canvasRef.current) return { x: 0, y: 0 };
      const rect = canvasRef.current.getBoundingClientRect();
      const lx = (clientX - rect.left - transform.x) / transform.scale;
      const ly = (clientY - rect.top - transform.y) / transform.scale;
      return {
        x: clamp01(lx / Math.max(canvasRef.current.width, 1)),
        y: clamp01(ly / Math.max(canvasRef.current.height, 1)),
      };
    },
    [transform]
  );

  const commitDraft = useCallback(() => {
    if (mode === 'lane' && draftPoints.length >= 2) {
      onUpdate({
        polylines: [
          ...labelData.polylines,
          {
            id: `lane_${Date.now()}`,
            points: draftPoints,
            lane_type: activeLaneType,
            style: activeLaneStyle,
          },
        ],
      });
      onSelect({ kind: 'lane', index: labelData.polylines.length });
    } else if (mode === 'polygon' && draftPoints.length >= 3) {
      onUpdate({
        polygons: [
          ...labelData.polygons,
          {
            id: `poly_${Date.now()}`,
            points: draftPoints,
            category: activePolygonIdx,
            label: polygonClasses[activePolygonIdx] || `region_${activePolygonIdx}`,
          },
        ],
      });
      onSelect({ kind: 'polygon', index: labelData.polygons.length });
    }
    setDraftPoints([]);
  }, [
    mode,
    draftPoints,
    labelData.polylines,
    labelData.polygons,
    activeLaneType,
    activeLaneStyle,
    activePolygonIdx,
    polygonClasses,
    onUpdate,
    onSelect,
  ]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!img || !canvas || !canvas.parentElement) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const parent = canvas.parentElement;
    const ratio = img.width / img.height;
    let cw = parent.clientWidth;
    let ch = cw / ratio;
    if (ch > parent.clientHeight) {
      ch = parent.clientHeight;
      cw = ch * ratio;
    }
    canvas.width = Math.max(1, Math.floor(cw));
    canvas.height = Math.max(1, Math.floor(ch));

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(transform.x, transform.y);
    ctx.scale(transform.scale, transform.scale);

    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    if (visibility.depth && depthImg) {
      ctx.save();
      ctx.globalAlpha = depthOpacity;
      ctx.drawImage(depthImg, 0, 0, canvas.width, canvas.height);
      ctx.restore();
    }

    if (visibility.polygons) {
      drawPolygons(ctx, labelData.polygons, canvas.width, canvas.height, transform.scale, selection);
    }
    if (visibility.lanes) {
      drawLanes(ctx, labelData.polylines, canvas.width, canvas.height, transform.scale, selection);
    }
    if (visibility.trajectory) {
      drawTrajectory(
        ctx,
        labelData.waypoints,
        labelData.control_points,
        canvas.width,
        canvas.height,
        transform.scale
      );
    }
    if (visibility.bboxes) {
      drawBBoxes(
        ctx,
        labelData.bboxes,
        canvas.width,
        canvas.height,
        transform.scale,
        classNames,
        selection
      );
    }

    if (boxStart) {
      ctx.save();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 / transform.scale;
      ctx.setLineDash([6 / transform.scale, 4 / transform.scale]);
      const x = Math.min(boxStart.x, cursor.x) * canvas.width;
      const y = Math.min(boxStart.y, cursor.y) * canvas.height;
      ctx.strokeRect(
        x,
        y,
        Math.abs(cursor.x - boxStart.x) * canvas.width,
        Math.abs(cursor.y - boxStart.y) * canvas.height
      );
      ctx.restore();
    }

    if (draftPoints.length > 0) {
      const color =
        mode === 'lane' ? getLaneColor(activeLaneType) : getPolygonColor(activePolygonIdx);
      drawDraftPoints(
        ctx,
        draftPoints,
        cursor,
        canvas.width,
        canvas.height,
        transform.scale,
        color,
        mode === 'polygon'
      );
    }

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.lineWidth = 1 / transform.scale;
    ctx.beginPath();
    ctx.moveTo(cursor.x * canvas.width, 0);
    ctx.lineTo(cursor.x * canvas.width, canvas.height);
    ctx.moveTo(0, cursor.y * canvas.height);
    ctx.lineTo(canvas.width, cursor.y * canvas.height);
    ctx.stroke();

    ctx.restore();
  }, [
    img,
    depthImg,
    depthOpacity,
    visibility,
    labelData,
    selection,
    classNames,
    transform,
    boxStart,
    draftPoints,
    cursor,
    mode,
    activeLaneType,
    activePolygonIdx,
  ]);

  useEffect(() => {
    draw();
  }, [draw]);

  const handleMouseDown = (e: React.MouseEvent) => {
    const world = toWorld(e.clientX, e.clientY);
    if (e.altKey || e.button === 1) {
      setDrag({ type: 'pan', startX: e.clientX, startY: e.clientY });
      return;
    }
    const hitR = 0.02 / transform.scale;
    if (e.button === 2) {
      if (draftPoints.length > 0) {
        commitDraft();
      } else if (mode === 'trajectory' && labelData.control_points.length > 0) {
        const ci = labelData.control_points.findIndex(
          (p) => Math.hypot(p.x - world.x, p.y - world.y) < hitR * 1.2
        );
        if (ci !== -1) {
          const nextCtrls = labelData.control_points.filter((_, idx) => idx !== ci);
          onUpdate({
            control_points: nextCtrls,
            waypoints: nextCtrls.length >= 2 ? sampleCatmullRomSpline(nextCtrls, numWaypoints) : [],
          });
        }
      }
      return;
    }

    const outcome = resolveCanvasPointerDown(
      mode,
      world,
      e.clientX,
      e.clientY,
      hitR,
      labelData,
      selection,
      draftPoints,
      numWaypoints
    );
    if (outcome.commitDraft) commitDraft();
    if (outcome.selection !== undefined) onSelect(outcome.selection);
    if (outcome.patch) onUpdate(outcome.patch);
    if (outcome.drag) setDrag(outcome.drag);
    if (outcome.addDraftPoint) setDraftPoints((prev) => [...prev, outcome.addDraftPoint!]);
    if (outcome.startBox) setBoxStart(outcome.startBox);
  };

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const world = toWorld(e.clientX, e.clientY);
      setCursor(world);
      if (!drag) return;

      if (drag.type === 'pan') {
        handlePan(e.clientX - drag.startX, e.clientY - drag.startY);
        setDrag({ type: 'pan', startX: e.clientX, startY: e.clientY });
        return;
      }

      const prevWorld =
        drag.type === 'bbox_move' ? toWorld(drag.startX, drag.startY) : world;
      const patch = applyDragUpdate(drag, world, prevWorld, labelData, numWaypoints);
      if (patch) onUpdate(patch);
      if (drag.type === 'bbox_move') {
        setDrag({ ...drag, startX: e.clientX, startY: e.clientY });
      }
    };

    const onUp = () => {
      if (boxStart) {
        const w = Math.abs(cursor.x - boxStart.x);
        const h = Math.abs(cursor.y - boxStart.y);
        if (w > 0.005 && h > 0.005) {
          const created: BBox = {
            cx: (boxStart.x + cursor.x) / 2,
            cy: (boxStart.y + cursor.y) / 2,
            w,
            h,
            category: activeClassId,
            id: `box_${Date.now()}`,
          };
          onUpdate({ bboxes: [...labelData.bboxes, created] });
          onSelect({ kind: 'bbox', index: labelData.bboxes.length });
        }
        setBoxStart(null);
      }
      setDrag(null);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [drag, boxStart, cursor, labelData, activeClassId, numWaypoints, toWorld, handlePan, onUpdate, onSelect]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT') return;
      if (e.key === 'Enter' && draftPoints.length > 0) {
        e.preventDefault();
        commitDraft();
      } else if (e.key === 'Escape') {
        setDraftPoints([]);
        setBoxStart(null);
        onSelect({ kind: null, index: null });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [draftPoints.length, commitDraft, onSelect]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement)?.closest('.studio-scrollbar')) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      handleZoom(e.deltaY, e.clientX - rect.left, e.clientY - rect.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [handleZoom]);

  const pickerPos = useMemo(() => {
    if (selection.kind !== 'bbox' || selection.index === null || !canvasRef.current) return null;
    const box = labelData.bboxes[selection.index];
    if (!box) return null;
    const canvas = canvasRef.current;
    const vx = (box.cx + box.w / 2) * canvas.width * transform.scale + transform.x + canvas.offsetLeft;
    const vy = (box.cy - box.h / 2) * canvas.height * transform.scale + transform.y + canvas.offsetTop;
    return { x: vx + 12, y: vy - 10, box };
  }, [selection, labelData.bboxes, transform]);

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full bg-[#0b0d12] overflow-hidden flex items-center justify-center select-none"
      style={{ overscrollBehavior: 'none', touchAction: 'none' }}
    >
      {img ? (
        <canvas
          ref={canvasRef}
          onMouseDown={handleMouseDown}
          onDoubleClick={() => draftPoints.length > 0 && commitDraft()}
          onContextMenu={(e) => e.preventDefault()}
          className="cursor-crosshair block"
        />
      ) : (
        <div className="flex flex-col items-center gap-3 text-slate-400">
          <div className="w-8 h-8 border-2 border-slate-700 border-t-blue-500 rounded-full animate-spin" />
          <span className="text-[13px] font-mono">Loading frame...</span>
        </div>
      )}

      {pickerPos && selection.index !== null && (
        <QuickClassPicker
          x={pickerPos.x}
          y={pickerPos.y}
          classNames={classNames}
          activeCategory={pickerPos.box.category}
          onSelectClass={(clsId) => {
            const next = [...labelData.bboxes];
            next[selection.index!] = { ...next[selection.index!], category: clsId };
            onUpdate({ bboxes: next });
            onSelect({ kind: null, index: null });
          }}
          onDelete={() => {
            const next = labelData.bboxes.filter((_, i) => i !== selection.index);
            onUpdate({ bboxes: next });
            onSelect({ kind: null, index: null });
          }}
          onClose={() => onSelect({ kind: null, index: null })}
        />
      )}

      {draftPoints.length > 0 && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-lg bg-[#11151d]/95 border border-blue-500/40 text-[13px] text-slate-200 flex items-center gap-3 shadow-lg">
          <span>
            {mode === 'lane' ? 'Drawing Lane' : 'Drawing Polygon'} ({draftPoints.length} pts)
          </span>
          <button
            type="button"
            onClick={commitDraft}
            className="px-2.5 py-0.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium"
          >
            Finish (Enter)
          </button>
          <button
            type="button"
            onClick={() => setDraftPoints([])}
            className="text-slate-400 hover:text-white"
          >
            Cancel (Esc)
          </button>
        </div>
      )}

      <div className="absolute bottom-3 right-3 px-3 py-1.5 rounded-md bg-[#11151d]/90 border border-white/10 text-[13px] font-mono text-slate-300 flex items-center gap-3 pointer-events-none">
        <span>{(transform.scale * 100).toFixed(0)}%</span>
        <span className="text-slate-600">|</span>
        <span>
          {cursor.x.toFixed(3)}, {cursor.y.toFixed(3)}
        </span>
      </div>
    </div>
  );
};
