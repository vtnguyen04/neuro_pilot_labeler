import { AlertCircle, Eye, EyeOff, Minus, Plus, RefreshCw } from 'lucide-react';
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
import {
  clamp01,
  distPx,
  handleCursorClass,
  hitTestBBox,
  hitTestResizeHandlePx,
  ResizeHandle,
  sampleCatmullRomSpline,
} from './geometry';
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
  onToggleLayer: (key: keyof LayerVisibility) => void;
  selection: CanvasSelection;
  onSelect: (sel: CanvasSelection) => void;
  onUpdate: (patch: Partial<LabelState>, options?: { recordHistory?: boolean }) => void;
  onBeginDragSnapshot: () => void;
  classNames: string[];
  activeClassId: number;
  onChangeClassId: (id: number) => void;
  activeLaneType: string;
  activeLaneStyle: string;
  activePolygonIdx: number;
  polygonClasses: string[];
  numWaypoints?: number;
  depthOverlaySrc?: string | null;
  depthOpacity?: number;
  onChangeDepthOpacity?: (val: number) => void;
  modalOpen?: boolean;
  pickerTriggerToken?: number;
}

const LAYER_PILLS: { key: keyof LayerVisibility; label: string; dot: string }[] = [
  { key: 'bboxes', label: 'Box', dot: 'bg-blue-500' },
  { key: 'lanes', label: 'Lane', dot: 'bg-sky-400' },
  { key: 'polygons', label: 'Area', dot: 'bg-cyan-400' },
  { key: 'trajectory', label: 'Path', dot: 'bg-emerald-500' },
];

export const AnnotatorCanvas: React.FC<AnnotatorCanvasProps> = ({
  imageSrc,
  labelData,
  mode,
  visibility,
  onToggleLayer,
  selection,
  onSelect,
  onUpdate,
  onBeginDragSnapshot,
  classNames,
  activeClassId,
  onChangeClassId,
  activeLaneType,
  activeLaneStyle,
  activePolygonIdx,
  polygonClasses,
  numWaypoints = 33,
  depthOverlaySrc,
  depthOpacity = 0.45,
  onChangeDepthOpacity,
  modalOpen = false,
  pickerTriggerToken = 0,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [imgLoadingSlow, setImgLoadingSlow] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [imgReloadKey, setImgReloadKey] = useState(0);
  const [depthImg, setDepthImg] = useState<HTMLImageElement | null>(null);
  const [containerSize, setContainerSize] = useState({ w: 800, h: 600 });

  const { transform, handleZoom, zoomToFactor, handlePan, resetTransform } = useCanvasTransform();

  const [drag, setDrag] = useState<DragState | null>(null);
  const [boxStart, setBoxStart] = useState<Waypoint | null>(null);
  const [draftPoints, setDraftPoints] = useState<Waypoint[]>([]);
  const [cursor, setCursor] = useState<Waypoint>({ x: 0.5, y: 0.5 });
  const [spacePressed, setSpacePressed] = useState(false);
  const [shiftPressed, setShiftPressed] = useState(false);
  const [hoverHandle, setHoverHandle] = useState<ResizeHandle | null>(null);
  const [hoverBox, setHoverBox] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [newlyCreatedIdx, setNewlyCreatedIdx] = useState<number | null>(null);

  // Refs for fresh values inside global mouse listeners without re-binding every pixel
  const dragRef = useRef<DragState | null>(null);
  const dragSnapshottedRef = useRef(false);
  const boxStartRef = useRef<Waypoint | null>(null);
  const labelDataRef = useRef(labelData);
  dragRef.current = drag;
  boxStartRef.current = boxStart;
  labelDataRef.current = labelData;

  // Reset transient drawing state on mode/image switch
  useEffect(() => {
    setDraftPoints([]);
    setBoxStart(null);
    setPickerOpen(false);
    setNewlyCreatedIdx(null);
  }, [mode, imageSrc]);

  // Close picker when selection is cleared or not a bbox
  useEffect(() => {
    if (selection.kind !== 'bbox' || selection.index === null) {
      setPickerOpen(false);
      setNewlyCreatedIdx(null);
    }
  }, [selection]);

  // Explicit external trigger (C hotkey in AnnotatePage)
  useEffect(() => {
    if (pickerTriggerToken > 0 && selection.kind === 'bbox' && selection.index !== null) {
      setPickerOpen(true);
    }
  }, [pickerTriggerToken, selection]);

  // ResizeObserver on container so canvas scales smoothly on window resize / filmstrip toggle
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const sync = () => {
      setContainerSize({
        w: Math.max(1, Math.floor(el.clientWidth)),
        h: Math.max(1, Math.floor(el.clientHeight)),
      });
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Load main frame image seamlessly without blank-spinner flicker on cached/fast switches
  useEffect(() => {
    let cancelled = false;
    setImgError(false);
    setImgLoadingSlow(false);
    const slowTimer = window.setTimeout(() => {
      if (!cancelled) setImgLoadingSlow(true);
    }, 180);

    const el = new Image();
    el.decoding = 'async';
    el.onload = () => {
      if (cancelled) return;
      window.clearTimeout(slowTimer);
      setImgLoadingSlow(false);
      setImg(el);
      resetTransform();
    };
    el.onerror = () => {
      if (cancelled) return;
      window.clearTimeout(slowTimer);
      setImgLoadingSlow(false);
      setImg(null);
      setImgError(true);
    };
    el.src = imgReloadKey > 0 ? `${imageSrc}?retry=${imgReloadKey}` : imageSrc;
    if (el.complete && el.naturalWidth > 0) {
      window.clearTimeout(slowTimer);
      setImgLoadingSlow(false);
      setImg(el);
      resetTransform();
    }
    return () => {
      cancelled = true;
      window.clearTimeout(slowTimer);
    };
  }, [imageSrc, imgReloadKey, resetTransform]);

  // Load optional Scene3D depth overlay
  useEffect(() => {
    if (!depthOverlaySrc) {
      setDepthImg(null);
      return;
    }
    let cancelled = false;
    const el = new Image();
    el.onload = () => {
      if (!cancelled) setDepthImg(el);
    };
    el.src = depthOverlaySrc;
    return () => {
      cancelled = true;
    };
  }, [depthOverlaySrc]);

  // Fitted CSS pixel dimensions of the image canvas inside container
  const cssSize = useMemo(() => {
    if (!img || img.naturalWidth === 0 || img.naturalHeight === 0) {
      return { w: containerSize.w, h: containerSize.h };
    }
    const pad = 16;
    const availW = Math.max(1, containerSize.w - pad);
    const availH = Math.max(1, containerSize.h - pad);
    const ratio = img.naturalWidth / img.naturalHeight;
    let cw = availW;
    let ch = cw / ratio;
    if (ch > availH) {
      ch = availH;
      cw = ch * ratio;
    }
    return { w: Math.max(1, Math.floor(cw)), h: Math.max(1, Math.floor(ch)) };
  }, [img, containerSize]);

  const toWorld = useCallback(
    (clientX: number, clientY: number, clamp = true): Waypoint => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0.5, y: 0.5 };
      const rect = canvas.getBoundingClientRect();
      const lx = (clientX - rect.left - transform.x) / transform.scale;
      const ly = (clientY - rect.top - transform.y) / transform.scale;
      const wx = lx / Math.max(cssSize.w, 1);
      const wy = ly / Math.max(cssSize.h, 1);
      return clamp ? { x: clamp01(wx), y: clamp01(wy) } : { x: wx, y: wy };
    },
    [transform, cssSize]
  );

  const commitDraft = useCallback(() => {
    if (mode === 'lane' && draftPoints.length >= 2) {
      const uid = `lane_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      onUpdate({
        polylines: [
          ...labelData.polylines,
          {
            id: uid,
            points: draftPoints,
            lane_type: activeLaneType,
            style: activeLaneStyle,
          },
        ],
      });
      onSelect({ kind: 'lane', index: labelData.polylines.length });
    } else if (mode === 'polygon' && draftPoints.length >= 3) {
      const uid = `poly_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      onUpdate({
        polygons: [
          ...labelData.polygons,
          {
            id: uid,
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

  // Allocate DPR-scaled backing store ONLY when cssSize or DPR changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !img) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.round(cssSize.w * dpr));
    const targetH = Math.max(1, Math.round(cssSize.h * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    canvas.style.width = `${cssSize.w}px`;
    canvas.style.height = `${cssSize.h}px`;
  }, [cssSize, img]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!img || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = canvas.width / Math.max(cssSize.w, 1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssSize.w, cssSize.h);

    ctx.save();
    ctx.translate(transform.x, transform.y);
    ctx.scale(transform.scale, transform.scale);

    ctx.drawImage(img, 0, 0, cssSize.w, cssSize.h);
    if (visibility.depth && depthImg) {
      ctx.save();
      ctx.globalAlpha = depthOpacity;
      ctx.drawImage(depthImg, 0, 0, cssSize.w, cssSize.h);
      ctx.restore();
    }

    if (visibility.polygons) {
      drawPolygons(ctx, labelData.polygons, cssSize.w, cssSize.h, transform.scale, selection);
    }
    if (visibility.lanes) {
      drawLanes(ctx, labelData.polylines, cssSize.w, cssSize.h, transform.scale, selection);
    }
    if (visibility.trajectory) {
      drawTrajectory(
        ctx,
        labelData.waypoints,
        labelData.control_points,
        cssSize.w,
        cssSize.h,
        transform.scale
      );
    }
    if (visibility.bboxes) {
      drawBBoxes(
        ctx,
        labelData.bboxes,
        cssSize.w,
        cssSize.h,
        transform.scale,
        classNames,
        selection
      );
    }

    if (boxStart) {
      ctx.save();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8 / transform.scale;
      ctx.setLineDash([6 / transform.scale, 4 / transform.scale]);
      const x = Math.min(boxStart.x, cursor.x) * cssSize.w;
      const y = Math.min(boxStart.y, cursor.y) * cssSize.h;
      const bw = Math.abs(cursor.x - boxStart.x) * cssSize.w;
      const bh = Math.abs(cursor.y - boxStart.y) * cssSize.h;
      ctx.fillStyle = 'rgba(59, 130, 246, 0.14)';
      ctx.fillRect(x, y, bw, bh);
      ctx.strokeRect(x, y, bw, bh);
      ctx.restore();
    }

    if (draftPoints.length > 0) {
      const color =
        mode === 'lane' ? getLaneColor(activeLaneType) : getPolygonColor(activePolygonIdx);
      drawDraftPoints(
        ctx,
        draftPoints,
        cursor,
        cssSize.w,
        cssSize.h,
        transform.scale,
        color,
        mode === 'polygon'
      );
    }

    // Subtle precision crosshair only when actively drawing (hide when hovering box/handle to edit)
    if (!spacePressed && mode !== 'select' && !drag && !hoverHandle && !(hoverBox && !shiftPressed)) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.lineWidth = 1 / transform.scale;
      ctx.beginPath();
      ctx.moveTo(cursor.x * cssSize.w, 0);
      ctx.lineTo(cursor.x * cssSize.w, cssSize.h);
      ctx.moveTo(0, cursor.y * cssSize.h);
      ctx.lineTo(cssSize.w, cursor.y * cssSize.h);
      ctx.stroke();
    }

    ctx.restore();
  }, [
    img,
    cssSize,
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
    spacePressed,
    shiftPressed,
    hoverHandle,
    hoverBox,
    drag,
  ]);

  useEffect(() => {
    draw();
  }, [draw]);

  const handleMouseDown = (e: React.MouseEvent) => {
    // Release focus from any sidebar input/select so studio shortcuts (A/D/B/S) never stay stuck
    const activeEl = document.activeElement;
    if (activeEl instanceof HTMLElement && activeEl !== document.body) {
      activeEl.blur();
    }
    setPickerOpen(false);
    setNewlyCreatedIdx(null);

    if (spacePressed || e.altKey || e.button === 1) {
      e.preventDefault();
      const panDrag: DragState = { type: 'pan', startX: e.clientX, startY: e.clientY };
      dragRef.current = panDrag;
      setDrag(panDrag);
      return;
    }

    const world = toWorld(e.clientX, e.clientY);

    if (e.button === 2) {
      if (draftPoints.length > 0) {
        commitDraft();
      } else if (mode === 'trajectory' && visibility.trajectory && labelData.control_points.length > 0) {
        const ci = labelData.control_points.findIndex(
          (p) => distPx(p, world, cssSize.w, cssSize.h, transform.scale) < 12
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

    if (e.button !== 0) return;

    const outcome = resolveCanvasPointerDown(
      mode,
      world,
      cssSize.w,
      cssSize.h,
      transform.scale,
      labelData,
      selection,
      draftPoints,
      visibility,
      numWaypoints,
      e.clientX,
      e.clientY,
      e.shiftKey
    );

    if (outcome.commitDraft) commitDraft();
    if (outcome.selection !== undefined) onSelect(outcome.selection);
    if (outcome.drag && outcome.drag.type !== 'pan') {
      if (outcome.drag.type === 'bbox_move') {
        // Defer undo snapshot until pointer actually moves >= 3px so single-click select stays clean
        dragSnapshottedRef.current = false;
      } else {
        onBeginDragSnapshot();
        dragSnapshottedRef.current = true;
      }
    }
    if (outcome.patch) {
      onUpdate(outcome.patch, { recordHistory: !outcome.drag });
    }
    if (outcome.drag) {
      dragRef.current = outcome.drag;
      setDrag(outcome.drag);
    }
    if (outcome.addDraftPoint) {
      setDraftPoints((prev) => {
        const last = prev[prev.length - 1];
        if (last && distPx(last, outcome.addDraftPoint!, cssSize.w, cssSize.h, transform.scale) < 5) {
          return prev;
        }
        return [...prev, outcome.addDraftPoint!];
      });
    }
    if (outcome.startBox) {
      boxStartRef.current = outcome.startBox;
      setBoxStart(outcome.startBox);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    if (draftPoints.length > 0) {
      commitDraft();
      return;
    }
    if (visibility.bboxes) {
      const world = toWorld(e.clientX, e.clientY);
      const hitIdx = labelData.bboxes.reduce((best, b, idx) => {
        const inside =
          Math.abs(b.cx - world.x) <= b.w / 2 && Math.abs(b.cy - world.y) <= b.h / 2;
        if (!inside) return best;
        if (best === -1) return idx;
        return b.w * b.h < labelData.bboxes[best].w * labelData.bboxes[best].h ? idx : best;
      }, -1);
      if (hitIdx !== -1) {
        onSelect({ kind: 'bbox', index: hitIdx });
        setNewlyCreatedIdx(null);
        setPickerOpen(true);
      }
    }
  };

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const curDrag = dragRef.current;
      const world = toWorld(e.clientX, e.clientY);
      setCursor(world);

      if (!curDrag) {
        if (visibility.bboxes && (mode === 'bbox' || mode === 'select')) {
          if (
            selection.kind === 'bbox' &&
            selection.index !== null &&
            labelDataRef.current.bboxes[selection.index]
          ) {
            const h = hitTestResizeHandlePx(
              world,
              labelDataRef.current.bboxes[selection.index],
              cssSize.w,
              cssSize.h,
              transform.scale,
              11
            );
            setHoverHandle(h);
          } else {
            setHoverHandle(null);
          }
          setHoverBox(hitTestBBox(world, labelDataRef.current.bboxes) !== -1);
        } else {
          setHoverHandle(null);
          setHoverBox(false);
        }
        return;
      }

      if (curDrag.type === 'pan') {
        handlePan(e.clientX - curDrag.startX, e.clientY - curDrag.startY);
        const nextPan: DragState = { type: 'pan', startX: e.clientX, startY: e.clientY };
        dragRef.current = nextPan;
        setDrag(nextPan);
        return;
      }

      if (curDrag.type === 'bbox_move' && !dragSnapshottedRef.current) {
        if (Math.hypot(e.clientX - curDrag.startClientX, e.clientY - curDrag.startClientY) < 3) {
          return;
        }
        onBeginDragSnapshot();
        dragSnapshottedRef.current = true;
      }

      const unclampedWorld = curDrag.type === 'bbox_move' ? toWorld(e.clientX, e.clientY, false) : world;
      const patch = applyDragUpdate(curDrag, unclampedWorld, labelDataRef.current, numWaypoints);
      if (patch) onUpdate(patch, { recordHistory: false });
    };

    const onUp = (e: MouseEvent) => {
      const start = boxStartRef.current;
      if (start) {
        const end = toWorld(e.clientX, e.clientY);
        const w = Math.abs(end.x - start.x);
        const h = Math.abs(end.y - start.y);
        if (w > 0.0015 && h > 0.0015) {
          const created: BBox = {
            cx: (start.x + end.x) / 2,
            cy: (start.y + end.y) / 2,
            w,
            h,
            category: activeClassId,
            id: `box_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          };
          const newIdx = labelDataRef.current.bboxes.length;
          onUpdate({ bboxes: [...labelDataRef.current.bboxes, created] });
          onSelect({ kind: 'bbox', index: newIdx });
          setNewlyCreatedIdx(newIdx);
          if (classNames.length > 0) setPickerOpen(true);
        }
        boxStartRef.current = null;
        setBoxStart(null);
      }
      if (dragRef.current) {
        dragRef.current = null;
        dragSnapshottedRef.current = false;
        setDrag(null);
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [
    toWorld,
    handlePan,
    onUpdate,
    onSelect,
    onBeginDragSnapshot,
    activeClassId,
    classNames.length,
    numWaypoints,
    visibility.bboxes,
    mode,
    selection,
    cssSize,
    transform.scale,
  ]);

  // Canvas-specific keys: Space pan, 0 fit-zoom, Enter commit draft, Backspace undo draft point, Esc cancel
  useEffect(() => {
    const isTypingTarget = () => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName;
      if (tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable) return true;
      if (tag === 'INPUT') {
        const t = (el as HTMLInputElement).type;
        return t !== 'checkbox' && t !== 'radio' && t !== 'range' && t !== 'button';
      }
      return false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setShiftPressed(true);
      if (modalOpen || isTypingTarget()) return;

      if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setSpacePressed(true);
        return;
      }
      if ((e.code === 'Digit0' || e.key === '0') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        resetTransform();
        return;
      }
      if ((e.code === 'Enter' || e.key === 'Enter') && draftPoints.length > 0) {
        e.preventDefault();
        commitDraft();
        return;
      }
      if (
        (e.code === 'Backspace' || e.code === 'Delete' || e.key === 'Backspace' || e.key === 'Delete') &&
        draftPoints.length > 0
      ) {
        e.preventDefault();
        e.stopPropagation();
        setDraftPoints((prev) => prev.slice(0, -1));
        return;
      }
      if (e.code === 'Escape' || e.key === 'Escape') {
        if (draftPoints.length > 0) {
          setDraftPoints([]);
          return;
        }
        if (boxStart) {
          setBoxStart(null);
          return;
        }
        if (pickerOpen && newlyCreatedIdx !== null && labelData.bboxes[newlyCreatedIdx]) {
          // Restore dc93af4 behavior: Esc right after drawing cancels the accidental box
          onUpdate({ bboxes: labelData.bboxes.filter((_, i) => i !== newlyCreatedIdx) });
          setNewlyCreatedIdx(null);
          setPickerOpen(false);
          onSelect({ kind: null, index: null });
          return;
        }
        if (pickerOpen) {
          setPickerOpen(false);
          return;
        }
        onSelect({ kind: null, index: null });
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
      if (e.key === 'Shift') setShiftPressed(false);
    };
    const onBlur = () => {
      setSpacePressed(false);
      setShiftPressed(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    modalOpen,
    draftPoints.length,
    boxStart,
    pickerOpen,
    newlyCreatedIdx,
    labelData.bboxes,
    commitDraft,
    onSelect,
    onUpdate,
    resetTransform,
  ]);

  // Wheel zoom anchored strictly to canvasRef bounding rect (zero letterbox drift)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement)?.closest('.studio-scrollbar')) return;
      e.preventDefault();
      const canvas = canvasRef.current;
      const rect = canvas ? canvas.getBoundingClientRect() : el.getBoundingClientRect();
      handleZoom(e.deltaY, e.clientX - rect.left, e.clientY - rect.top, e.deltaMode);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [handleZoom]);

  const pickerPos = useMemo(() => {
    if (!pickerOpen || drag || selection.kind !== 'bbox' || selection.index === null) return null;
    const canvas = canvasRef.current;
    const box = labelData.bboxes[selection.index];
    if (!box || !canvas) return null;
    const vx = (box.cx + box.w / 2) * cssSize.w * transform.scale + transform.x + canvas.offsetLeft;
    const vy = (box.cy - box.h / 2) * cssSize.h * transform.scale + transform.y + canvas.offsetTop;
    return { x: vx + 10, y: vy, box };
  }, [pickerOpen, drag, selection, labelData.bboxes, transform, cssSize]);

  const canvasCursorClass = useMemo(() => {
    if (drag?.type === 'pan') return 'cursor-grabbing';
    if (spacePressed) return 'cursor-grab';
    if (drag?.type === 'bbox_move') return 'cursor-move';
    if (drag?.type === 'bbox_resize') return handleCursorClass(drag.handle);
    if (hoverHandle) return handleCursorClass(hoverHandle);
    if (hoverBox && !(mode === 'bbox' && shiftPressed)) return 'cursor-move';
    if (mode === 'select') return 'cursor-default';
    return 'cursor-crosshair';
  }, [drag, spacePressed, hoverHandle, hoverBox, shiftPressed, mode]);

  const zoomPct = Math.round(transform.scale * 100);

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full canvas-dot-grid overflow-hidden flex items-center justify-center select-none"
      style={{ overscrollBehavior: 'none', touchAction: 'none' }}
    >
      {imgError ? (
        <div className="flex flex-col items-center gap-3 p-6 rounded-xl bg-[#14161a] border border-white/[0.1] text-center max-w-sm">
          <AlertCircle className="w-7 h-7 text-rose-400" />
          <div>
            <p className="text-sm font-medium text-zinc-100">Failed to load frame image</p>
            <p className="text-[13px] text-zinc-400 mt-1">
              The image file could not be fetched from storage.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setImgReloadKey((k) => k + 1)}
            className="btn-secondary"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      ) : img ? (
        <>
          <canvas
            ref={canvasRef}
            onMouseDown={handleMouseDown}
            onDoubleClick={handleDoubleClick}
            onContextMenu={(e) => e.preventDefault()}
            className={`block ring-1 ring-white/[0.09] shadow-[0_12px_40px_rgba(0,0,0,0.55)] ${canvasCursorClass}`}
          />
          {imgLoadingSlow && (
            <div className="pointer-events-none absolute top-3 right-3 px-2.5 py-1 rounded-full bg-[#14161a]/90 border border-white/[0.1] flex items-center gap-2 text-[13px] text-zinc-300">
              <div className="w-3.5 h-3.5 border-2 border-white/15 border-t-blue-500 rounded-full animate-spin" />
              <span className="font-mono">Loading...</span>
            </div>
          )}
        </>
      ) : (
        <div className="flex flex-col items-center gap-3 text-zinc-400">
          <div className="w-7 h-7 border-2 border-white/10 border-t-blue-500 rounded-full animate-spin" />
          <span className="text-[13px] font-mono">Loading frame...</span>
        </div>
      )}

      {pickerPos && selection.index !== null && (
        <QuickClassPicker
          x={pickerPos.x}
          y={pickerPos.y}
          containerWidth={containerSize.w}
          containerHeight={containerSize.h}
          classNames={classNames}
          activeCategory={pickerPos.box.category}
          onSelectClass={(clsId) => {
            const next = [...labelData.bboxes];
            next[selection.index!] = { ...next[selection.index!], category: clsId };
            onUpdate({ bboxes: next });
            onChangeClassId(clsId);
            setNewlyCreatedIdx(null);
            setPickerOpen(false);
          }}
          onDelete={() => {
            const next = labelData.bboxes.filter((_, i) => i !== selection.index);
            onUpdate({ bboxes: next });
            setNewlyCreatedIdx(null);
            setPickerOpen(false);
            onSelect({ kind: null, index: null });
          }}
          onClose={() => {
            if (newlyCreatedIdx !== null && labelData.bboxes[newlyCreatedIdx]) {
              onUpdate({ bboxes: labelData.bboxes.filter((_, i) => i !== newlyCreatedIdx) });
              onSelect({ kind: null, index: null });
            }
            setNewlyCreatedIdx(null);
            setPickerOpen(false);
          }}
        />
      )}

      {draftPoints.length > 0 && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-full bg-[#14161a]/95 border border-blue-500/40 backdrop-blur-md text-[13px] text-zinc-200 flex items-center gap-2.5 shadow-[0_8px_24px_rgba(0,0,0,0.5)]">
          <span className="font-medium">
            {mode === 'lane' ? 'Lane' : 'Polygon'} ·{' '}
            <span className="font-mono num text-zinc-300">{draftPoints.length} pts</span>
          </span>
          <button
            type="button"
            onClick={commitDraft}
            disabled={(mode === 'lane' && draftPoints.length < 2) || (mode === 'polygon' && draftPoints.length < 3)}
            className="px-2.5 py-0.5 rounded-full bg-blue-600 hover:bg-blue-500 text-white font-medium disabled:opacity-40"
          >
            Finish (Enter)
          </button>
          <button
            type="button"
            onClick={() => setDraftPoints((prev) => prev.slice(0, -1))}
            className="text-zinc-300 hover:text-white"
          >
            Undo pt
          </button>
          <button
            type="button"
            onClick={() => setDraftPoints([])}
            className="text-zinc-400 hover:text-zinc-100"
          >
            Cancel (Esc)
          </button>
        </div>
      )}

      {/* Floating Bottom-Center Interactive Canvas HUD Pill */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 max-w-[calc(100%-24px)] px-2 py-1 rounded-full bg-[#14161a]/95 border border-white/[0.11] backdrop-blur-md shadow-[0_8px_28px_rgba(0,0,0,0.55)] flex items-center gap-1.5 text-[13px] z-20">
        <div className="flex items-center">
          <button
            type="button"
            onClick={() => zoomToFactor(0.8, cssSize.w / 2, cssSize.h / 2)}
            title="Zoom out"
            aria-label="Zoom out"
            className="p-1 rounded-full text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08]"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={resetTransform}
            title="Reset zoom to fit (0)"
            className="px-2 py-0.5 rounded-full font-mono num text-zinc-200 hover:bg-white/[0.08] min-w-[52px] text-center"
          >
            {zoomPct}%
          </button>
          <button
            type="button"
            onClick={() => zoomToFactor(1.25, cssSize.w / 2, cssSize.h / 2)}
            title="Zoom in"
            aria-label="Zoom in"
            className="p-1 rounded-full text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08]"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        <span className="w-px h-4 bg-white/[0.1] shrink-0" />

        <div className="flex items-center gap-0.5">
          {LAYER_PILLS.map((item) => {
            const on = visibility[item.key];
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onToggleLayer(item.key)}
                title={`Toggle ${item.label} layer`}
                className={`px-2 py-0.5 rounded-full flex items-center gap-1.5 transition-colors ${
                  on
                    ? 'bg-white/[0.08] text-zinc-100'
                    : 'text-zinc-500 hover:text-zinc-300 line-through'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${on ? item.dot : 'bg-zinc-600'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
          {depthOverlaySrc && (
            <div className="flex items-center gap-1.5 pl-1">
              <button
                type="button"
                onClick={() => onToggleLayer('depth')}
                title="Toggle Depth overlay"
                className={`px-2 py-0.5 rounded-full flex items-center gap-1 transition-colors ${
                  visibility.depth
                    ? 'bg-amber-500/20 text-amber-200 border border-amber-500/30'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {visibility.depth ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                <span>Depth</span>
              </button>
              {visibility.depth && onChangeDepthOpacity && (
                <input
                  type="range"
                  min={0.15}
                  max={0.9}
                  step={0.05}
                  value={depthOpacity}
                  onChange={(e) => {
                    onChangeDepthOpacity(parseFloat(e.target.value));
                    e.currentTarget.blur();
                  }}
                  aria-label="Depth overlay opacity"
                  className="w-14 accent-amber-400 cursor-pointer"
                />
              )}
            </div>
          )}
        </div>

        <span className="hidden sm:inline-block w-px h-4 bg-white/[0.1] shrink-0" />

        <span className="hidden sm:inline font-mono num text-zinc-400 px-1.5 min-w-[104px] text-center">
          {cursor.x.toFixed(3)}, {cursor.y.toFixed(3)}
        </span>
      </div>
    </div>
  );
};
