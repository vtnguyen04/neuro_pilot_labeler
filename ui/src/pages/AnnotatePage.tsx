import { AlertCircle, ArrowLeft } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { API } from '../api';
import { AnnotatorCanvas } from '../components/canvas/AnnotatorCanvas';
import {
  buildTrajectoryTemplate,
  extractControlPoints,
  ManeuverTemplate,
  sampleCatmullRomSpline,
} from '../components/canvas/geometry';
import { FilmstripBar } from '../components/studio/FilmstripBar';
import { InspectorPanel } from '../components/studio/InspectorPanel';
import { ModeDock } from '../components/studio/ModeDock';
import { SchemaModal } from '../components/studio/SchemaModal';
import { StudioFilters, StudioHeader } from '../components/studio/StudioHeader';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ShortcutsModal } from '../components/ui/ShortcutsModal';
import { useToast } from '../components/ui/Toast';
import {
  AssistModelInfo,
  CanvasSelection,
  DEFAULT_SCENE_ATTRIBUTES,
  EMPTY_LABEL_STATE,
  LabelState,
  LayerVisibility,
  Project,
  ProjectMode,
  Sample,
  ToolMode,
} from '../types';

function isTextInputElement(el: Element | null): boolean {
  if (!el) return false;
  const htmlEl = el as HTMLElement;
  if (htmlEl.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const t = (el as HTMLInputElement).type;
    return t !== 'checkbox' && t !== 'radio' && t !== 'range' && t !== 'button';
  }
  return false;
}

export const AnnotatePage: React.FC = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const { id } = useParams<{ id: string }>();
  const projectId = id ? parseInt(id, 10) : NaN;
  const initialFile = searchParams.get('file');

  const [project, setProject] = useState<Project | null>(null);
  const [projectError, setProjectError] = useState<string | null>(null);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [samplesLoaded, setSamplesLoaded] = useState(false);
  const [selectedFilename, setSelectedFilename] = useState<string | null>(null);
  const [labelData, setLabelData] = useState<LabelState>(EMPTY_LABEL_STATE);
  const [past, setPast] = useState<LabelState[]>([]);
  const [future, setFuture] = useState<LabelState[]>([]);
  const [mode, setMode] = useState<ToolMode>('bbox');
  const [selection, setSelection] = useState<CanvasSelection>({ kind: null, index: null });

  const [filters, setFilters] = useState<StudioFilters>(() => {
    const st = searchParams.get('status');
    const cls = searchParams.get('class_id');
    const cmd = searchParams.get('command');
    const traj = searchParams.get('has_traj');
    return {
      status:
        st === 'labeled' || st === 'unlabeled' || st === 'all'
          ? st
          : initialFile
            ? 'all'
            : 'unlabeled',
      classId: cls !== null && cls !== '' ? parseInt(cls, 10) : null,
      command: cmd !== null && cmd !== '' ? parseInt(cmd, 10) : null,
      hasTrajectory: traj === 'true' ? true : traj === 'false' ? false : null,
    };
  });

  const [visibility, setVisibility] = useState<LayerVisibility>({
    bboxes: true,
    lanes: true,
    polygons: true,
    trajectory: true,
    depth: false,
  });

  const [activeClassId, setActiveClassId] = useState<number>(() => {
    const saved = parseInt(localStorage.getItem('neuropilot_active_class') || '0', 10);
    return Number.isFinite(saved) && saved >= 0 ? saved : 0;
  });
  const [activeLaneType, setActiveLaneType] = useState('left_ego');
  const [activeLaneStyle, setActiveLaneStyle] = useState('solid');
  const [activePolygonIdx, setActivePolygonIdx] = useState(0);
  const [numWaypoints, setNumWaypoints] = useState<number>(() => {
    const saved = parseInt(localStorage.getItem('neuropilot_num_waypoints') || '33', 10);
    return Number.isFinite(saved) && saved >= 2 && saved <= 100 ? saved : 33;
  });

  const [autoSave, setAutoSave] = useState(true);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [loadingFrame, setLoadingFrame] = useState(false);
  const [schemaOpen, setSchemaOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [pickerTriggerToken, setPickerTriggerToken] = useState(0);
  const [stripCollapsed, setStripCollapsed] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerHeight < 800 : false
  );

  const [confirmState, setConfirmState] = useState<
    | null
    | { kind: 'reset' }
    | { kind: 'delete' }
    | { kind: 'unsaved_switch'; targetFilename: string }
    | { kind: 'unsaved_back' }
  >(null);

  const [assistModels, setAssistModels] = useState<AssistModelInfo[]>([]);
  const [selectedAssist, setSelectedAssist] = useState<string[]>([]);
  const [assistConf, setAssistConf] = useState(0.35);
  const [assistIncludeBBoxes, setAssistIncludeBBoxes] = useState(true);
  const [assistIncludeWaypoints, setAssistIncludeWaypoints] = useState(true);
  const [assistReplace, setAssistReplace] = useState(true);
  const [customAssistCkpt, setCustomAssistCkpt] = useState<string>(
    () => localStorage.getItem('neuropilot_custom_ckpt') || ''
  );
  const [assistRunning, setAssistRunning] = useState(false);
  const [depthOverlay, setDepthOverlay] = useState<string | null>(null);
  const [depthOpacity, setDepthOpacity] = useState(0.45);

  const lastSavedJson = useRef('');
  const initialAutoFallbackDone = useRef(Boolean(searchParams.get('status')) || Boolean(initialFile));
  const selectedFilenameRef = useRef<string | null>(null);
  const labelDataRef = useRef<LabelState>(EMPTY_LABEL_STATE);
  const frameReqIdRef = useRef(0);
  const frameAbortRef = useRef<AbortController | null>(null);

  selectedFilenameRef.current = selectedFilename;
  labelDataRef.current = labelData;

  const isDirty =
    Boolean(selectedFilename) &&
    !loadingFrame &&
    JSON.stringify(labelData) !== lastSavedJson.current;

  const handleChangeClassId = useCallback((idVal: number) => {
    setActiveClassId(idVal);
    localStorage.setItem('neuropilot_active_class', String(idVal));
  }, []);

  // Reset workspace cleanly if projectId changes
  useEffect(() => {
    setProject(null);
    setProjectError(null);
    setSamples([]);
    setSamplesLoaded(false);
    setSelectedFilename(null);
    setLabelData(EMPTY_LABEL_STATE);
    setPast([]);
    setFuture([]);
    setSelection({ kind: null, index: null });
    setDepthOverlay(null);
    lastSavedJson.current = '';
  }, [projectId]);

  const loadProject = useCallback(async () => {
    if (!Number.isFinite(projectId)) {
      setProjectError('Invalid project ID.');
      return;
    }
    try {
      const [proj, models] = await Promise.all([
        API.labels.getProject(projectId),
        API.assist.listModels().catch(() => []),
      ]);
      setProject(proj);
      setProjectError(null);
      setAssistModels(models);
      if (proj.lane_types.length > 0) setActiveLaneType(proj.lane_types[0]);
      setActiveClassId((prev) => (proj.classes.length > 0 ? Math.min(prev, proj.classes.length - 1) : 0));
      setActivePolygonIdx((prev) =>
        proj.polygon_classes.length > 0 ? Math.min(prev, proj.polygon_classes.length - 1) : 0
      );
      // Gate active tool mode against project.modes
      setMode((cur) => {
        if (cur === 'select' || proj.modes.length === 0) return cur;
        if (proj.modes.includes(cur as ProjectMode)) return cur;
        const firstDraw = (['bbox', 'lane', 'polygon', 'trajectory'] as const).find((m) =>
          proj.modes.includes(m)
        );
        return firstDraw || 'select';
      });
      const readyIds = models.filter((m) => m.available && m.mode !== 'depth').map((m) => m.id);
      if (readyIds.includes('pilot_mhp_v2')) {
        setSelectedAssist(['pilot_mhp_v2']);
      } else {
        setSelectedAssist(readyIds.slice(0, 2));
      }
    } catch (err) {
      setProjectError(err instanceof Error ? err.message : 'Project not found.');
    }
  }, [projectId]);

  useEffect(() => {
    loadProject();
  }, [loadProject]);

  // Load filtered queue with AbortController (never races or snaps back unexpectedly)
  useEffect(() => {
    if (!Number.isFinite(projectId)) return;
    const ac = new AbortController();
    setSamplesLoaded(false);
    API.labels
      .list(
        {
          limit: 5000,
          project_id: projectId,
          is_labeled: filters.status === 'all' ? undefined : filters.status === 'labeled',
          class_id: filters.classId ?? undefined,
          command: filters.command ?? undefined,
          has_control_points: filters.hasTrajectory ?? undefined,
        },
        ac.signal
      )
      .then((list) => {
        if (ac.signal.aborted) return;
        // On initial default mount ONLY, fall back from Todo -> All if 0 unlabeled frames remain
        if (
          !initialAutoFallbackDone.current &&
          list.length === 0 &&
          filters.status === 'unlabeled' &&
          filters.classId === null &&
          filters.command === null &&
          filters.hasTrajectory === null
        ) {
          initialAutoFallbackDone.current = true;
          setFilters((prev) => ({ ...prev, status: 'all' }));
          return;
        }
        initialAutoFallbackDone.current = true;
        setSamples(list);
        setSamplesLoaded(true);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setSamplesLoaded(true);
        toast(err instanceof Error ? err.message : 'Failed to load samples', 'error');
      });
    return () => ac.abort();
  }, [projectId, filters, toast]);

  const handleSave = useCallback(
    async (silent = false): Promise<boolean> => {
      const targetFile = selectedFilenameRef.current;
      const snapshot = labelDataRef.current;
      if (!targetFile || loadingFrame) return true;
      if (!silent) setSaveStatus('saving');
      try {
        const res = await API.labels.save(targetFile, snapshot);
        if (selectedFilenameRef.current === targetFile) {
          lastSavedJson.current = JSON.stringify(snapshot);
        }
        const labeledVal = res.is_labeled ?? true;
        setSamples((prev) =>
          prev.map((s) => (s.filename === targetFile ? { ...s, is_labeled: labeledVal } : s))
        );
        setSaveStatus('saved');
        window.setTimeout(() => setSaveStatus((s) => (s === 'saved' ? 'idle' : s)), 1400);
        return true;
      } catch (err) {
        setSaveStatus('error');
        toast(`Save failed: ${err instanceof Error ? err.message : 'Error'}`, 'error');
        return false;
      }
    },
    [loadingFrame, toast]
  );

  const loadFrameDirectly = useCallback(
    async (filename: string) => {
      frameAbortRef.current?.abort();
      const ac = new AbortController();
      frameAbortRef.current = ac;
      const reqId = ++frameReqIdRef.current;

      setLoadingFrame(true);
      setSelectedFilename(filename);
      setSelection({ kind: null, index: null });
      setDepthOverlay(null);

      try {
        const res = await API.labels.get(filename, ac.signal);
        if (ac.signal.aborted || reqId !== frameReqIdRef.current) return;
        const next: LabelState = {
          command: res.command ?? 0,
          bboxes: res.bboxes ?? [],
          waypoints: res.waypoints ?? [],
          control_points: res.control_points ?? [],
          trajectory_3d: res.trajectory_3d ?? [],
          camera_calibration: res.camera_calibration ?? null,
          polylines: res.polylines ?? [],
          polygons: res.polygons ?? [],
          scene_attributes: { ...DEFAULT_SCENE_ATTRIBUTES, ...(res.scene_attributes || {}) },
        };
        setLabelData(next);
        lastSavedJson.current = JSON.stringify(next);
        setPast([]);
        setFuture([]);
        setSearchParams(
          (prev) => {
            const p = new URLSearchParams(prev);
            p.set('file', filename);
            return p;
          },
          { replace: true }
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        toast(`Failed to load frame: ${err instanceof Error ? err.message : 'Error'}`, 'error');
      } finally {
        if (reqId === frameReqIdRef.current) setLoadingFrame(false);
      }
    },
    [setSearchParams, toast]
  );

  const handleSelectSample = useCallback(
    async (filename: string, options?: { skipSave?: boolean }) => {
      const skipSave = options?.skipSave ?? false;
      if (!skipSave && selectedFilenameRef.current && !loadingFrame) {
        const dirty = JSON.stringify(labelDataRef.current) !== lastSavedJson.current;
        if (dirty) {
          if (autoSave) {
            const ok = await handleSave(true);
            if (!ok) return;
          } else {
            setConfirmState({ kind: 'unsaved_switch', targetFilename: filename });
            return;
          }
        }
      }
      await loadFrameDirectly(filename);
    },
    [loadingFrame, autoSave, handleSave, loadFrameDirectly]
  );

  // Sync active frame whenever filtered sample queue finishes loading
  useEffect(() => {
    if (!samplesLoaded) return;
    if (samples.length === 0) {
      setSelectedFilename(null);
      setLabelData(EMPTY_LABEL_STATE);
      lastSavedJson.current = '';
      setPast([]);
      setFuture([]);
      return;
    }
    if (!selectedFilename) {
      const target =
        initialFile && samples.some((s) => s.filename === initialFile)
          ? initialFile
          : samples[0].filename;
      loadFrameDirectly(target);
    } else if (!samples.some((s) => s.filename === selectedFilename) && !loadingFrame) {
      loadFrameDirectly(samples[0].filename);
    }
  }, [samples, samplesLoaded, initialFile, selectedFilename, loadingFrame, loadFrameDirectly]);

  const handleBeginDragSnapshot = useCallback(() => {
    setPast((prev) => [structuredClone(labelDataRef.current), ...prev].slice(0, 50));
    setFuture([]);
  }, []);

  const handleUpdate = useCallback(
    (patch: Partial<LabelState>, options?: { recordHistory?: boolean }) => {
      const record = options?.recordHistory ?? true;
      if (record) {
        setPast((prev) => [structuredClone(labelDataRef.current), ...prev].slice(0, 50));
        setFuture([]);
      }
      setLabelData((prev) => ({ ...prev, ...patch }));
    },
    []
  );

  const handleUndo = useCallback(() => {
    setPast((prevPast) => {
      if (prevPast.length === 0) return prevPast;
      const [top, ...rest] = prevPast;
      setFuture((prevFut) => [structuredClone(labelDataRef.current), ...prevFut].slice(0, 50));
      setLabelData(top);
      setSelection({ kind: null, index: null });
      return rest;
    });
  }, []);

  const handleRedo = useCallback(() => {
    setFuture((prevFut) => {
      if (prevFut.length === 0) return prevFut;
      const [top, ...rest] = prevFut;
      setPast((prevPast) => [structuredClone(labelDataRef.current), ...prevPast].slice(0, 50));
      setLabelData(top);
      setSelection({ kind: null, index: null });
      return rest;
    });
  }, []);

  // Debounced auto-save when Auto mode is active
  useEffect(() => {
    if (!selectedFilename || !autoSave || loadingFrame) return;
    if (JSON.stringify(labelData) === lastSavedJson.current) return;
    const timer = window.setTimeout(() => {
      handleSave(true);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [labelData, selectedFilename, autoSave, loadingFrame, handleSave]);

  // Warn on tab close / reload if dirty edits exist
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (
        selectedFilenameRef.current &&
        JSON.stringify(labelDataRef.current) !== lastSavedJson.current
      ) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  const currentIndex = samples.findIndex((s) => s.filename === selectedFilename);

  const goStep = useCallback(
    (delta: number) => {
      if (samples.length === 0) return;
      const base = currentIndex >= 0 ? currentIndex : 0;
      const nextIdx = (base + delta + samples.length) % samples.length;
      handleSelectSample(samples[nextIdx].filename);
    },
    [samples, currentIndex, handleSelectSample]
  );

  const handleBack = useCallback(async () => {
    if (isDirty) {
      if (autoSave) {
        await handleSave(true);
      } else {
        setConfirmState({ kind: 'unsaved_back' });
        return;
      }
    }
    navigate(`/dataset/${projectId}`);
  }, [isDirty, autoSave, handleSave, navigate, projectId]);

  const handlePropagatePrev = useCallback(async () => {
    if (!selectedFilename || currentIndex <= 0) return;
    const prevFile = samples[currentIndex - 1].filename;
    try {
      const merged = await API.labels.propagate(selectedFilename, prevFile);
      if (selectedFilenameRef.current !== selectedFilename) return;
      handleUpdate({
        bboxes: merged.bboxes || [],
        polylines: merged.polylines || [],
        polygons: merged.polygons || [],
        command: merged.command ?? labelDataRef.current.command,
        scene_attributes: { ...DEFAULT_SCENE_ATTRIBUTES, ...(merged.scene_attributes || {}) },
      });
      toast('Copied annotations from previous frame', 'success');
    } catch (err) {
      toast(`Copy failed: ${err instanceof Error ? err.message : 'Error'}`, 'error');
    }
  }, [selectedFilename, currentIndex, samples, handleUpdate, toast]);

  const handleDuplicateFrame = useCallback(async () => {
    if (!selectedFilename) return;
    const dot = selectedFilename.lastIndexOf('.');
    const stem = dot > 0 ? selectedFilename.slice(0, dot) : selectedFilename;
    const ext = dot > 0 ? selectedFilename.slice(dot) : '.jpg';
    const newName = `${stem}_dup${Date.now().toString().slice(-4)}${ext}`;
    try {
      if (isDirty) await handleSave(true);
      await API.labels.duplicate(selectedFilename, newName);
      toast(`Duplicated as ${newName}`, 'success');
      // Reload queue and select duplicated frame
      const list = await API.labels.list({
        limit: 5000,
        project_id: projectId,
        is_labeled: filters.status === 'all' ? undefined : filters.status === 'labeled',
        class_id: filters.classId ?? undefined,
        command: filters.command ?? undefined,
        has_control_points: filters.hasTrajectory ?? undefined,
      });
      setSamples(list);
      if (list.some((s) => s.filename === newName)) {
        await loadFrameDirectly(newName);
      }
    } catch (err) {
      toast(`Duplicate failed: ${err instanceof Error ? err.message : 'Error'}`, 'error');
    }
  }, [selectedFilename, isDirty, handleSave, projectId, filters, loadFrameDirectly, toast]);

  const handleChangeCustomAssistCkpt = useCallback((path: string) => {
    setCustomAssistCkpt(path);
    localStorage.setItem('neuropilot_custom_ckpt', path);
  }, []);

  const handleRunAssist = useCallback(
    async (withDepth: boolean) => {
      const targetFile = selectedFilenameRef.current;
      if (!targetFile) return;
      const customPath = !withDepth ? customAssistCkpt.trim() : '';
      const modelsToRun = withDepth
        ? ['scene3d']
        : customPath
          ? ['custom']
          : selectedAssist.filter((idVal) =>
              assistModels.some((m) => m.id === idVal && m.available)
            );
      if (modelsToRun.length === 0) {
        toast('Select a ready AI model or specify a custom .pt checkpoint path.', 'warning');
        return;
      }
      setAssistRunning(true);
      try {
        const curAtStart = labelDataRef.current;
        const draft = await API.assist.predict(targetFile, {
          models: modelsToRun,
          confThres: assistConf,
          command: curAtStart.command,
          includeBBoxes: withDepth ? false : assistIncludeBBoxes,
          includeWaypoints: withDepth ? false : assistIncludeWaypoints,
          includeDepthOverlay: withDepth,
          checkpointPath: customPath || null,
        });
        // Guard: ignore result if user navigated away mid-inference
        if (selectedFilenameRef.current !== targetFile) return;
        if (draft.depth_overlay) {
          setDepthOverlay(draft.depth_overlay);
          setVisibility((v) => ({ ...v, depth: true }));
        }
        if (!withDepth) {
          const cur = labelDataRef.current;
          const ranSet = new Set(draft.ran_models || modelsToRun);
          const bboxCapable =
            ranSet.has('pilot_mhp_v2') || ranSet.has('custom') || ranSet.has('autospeed2');
          const nextBBoxes =
            assistIncludeBBoxes && (draft.bboxes.length > 0 || bboxCapable)
              ? assistReplace
                ? draft.bboxes
                : [...cur.bboxes, ...draft.bboxes]
              : cur.bboxes;
          const nextPolylines =
            draft.polylines.length > 0
              ? assistReplace
                ? draft.polylines
                : [...cur.polylines, ...draft.polylines]
              : cur.polylines;
          const nextWps =
            assistIncludeWaypoints && draft.waypoints.length > 0 ? draft.waypoints : cur.waypoints;
          const nextCtrls =
            assistIncludeWaypoints && draft.waypoints.length >= 2
              ? draft.control_points && draft.control_points.length >= 2
                ? draft.control_points
                : extractControlPoints(draft.waypoints, 4)
              : cur.control_points;

          handleUpdate({
            bboxes: nextBBoxes,
            polylines: nextPolylines,
            waypoints: nextWps,
            control_points: nextCtrls,
            scene_attributes: { ...cur.scene_attributes, ...draft.scene_attributes },
          });

          const parts: string[] = [];
          if (assistIncludeBBoxes) parts.push(`${draft.bboxes.length} boxes`);
          if (assistIncludeWaypoints && draft.waypoints.length > 0) {
            parts.push(`${draft.waypoints.length} waypoints`);
          }
          if (draft.polylines.length > 0) parts.push(`${draft.polylines.length} lanes`);
          const tag = customPath ? 'custom .pt' : (draft.ran_models || modelsToRun).join(', ');
          toast(`AI Assist (${tag}): ${parts.join(', ') || 'completed'}`, 'success');
        } else {
          toast('Depth overlay generated.', 'success');
        }
      } catch (err) {
        toast(`AI Assist: ${err instanceof Error ? err.message : 'Failed'}`, 'error');
      } finally {
        setAssistRunning(false);
      }
    },
    [
      selectedAssist,
      assistModels,
      assistConf,
      assistIncludeBBoxes,
      assistIncludeWaypoints,
      assistReplace,
      customAssistCkpt,
      handleUpdate,
      toast,
    ]
  );

  const handleSpawnTemplate = useCallback(
    (tpl: ManeuverTemplate) => {
      if (project && project.modes.length > 0 && !project.modes.includes('trajectory')) return;
      handleUpdate(buildTrajectoryTemplate(tpl, numWaypoints));
      setMode('trajectory');
    },
    [project, handleUpdate, numWaypoints]
  );

  const handleChangeNumWaypoints = useCallback(
    (raw: number) => {
      const n = Math.max(2, Math.min(100, Math.round(raw)));
      setNumWaypoints(n);
      localStorage.setItem('neuropilot_num_waypoints', String(n));
      const cur = labelDataRef.current;
      if (cur.control_points.length >= 2) {
        handleUpdate({ waypoints: sampleCatmullRomSpline(cur.control_points, n) });
      } else if (cur.waypoints.length >= 2) {
        handleUpdate({ waypoints: sampleCatmullRomSpline(cur.waypoints, n) });
      }
    },
    [handleUpdate]
  );

  const handleFitHandles = useCallback(() => {
    const cur = labelDataRef.current;
    if (cur.waypoints.length < 2) return;
    const ctrls = extractControlPoints(cur.waypoints, 4);
    handleUpdate({
      control_points: ctrls,
      waypoints: sampleCatmullRomSpline(ctrls, numWaypoints),
    });
    setMode('trajectory');
  }, [numWaypoints, handleUpdate]);

  const executeResetFrame = useCallback(async () => {
    const targetFile = selectedFilenameRef.current;
    if (!targetFile) return;
    try {
      await API.labels.reset(targetFile);
      setSamples((prev) =>
        prev.map((s) => (s.filename === targetFile ? { ...s, is_labeled: false } : s))
      );
      setConfirmState(null);
      await loadFrameDirectly(targetFile);
      toast('Cleared all labels on frame.', 'info');
    } catch (err) {
      toast(`Reset failed: ${err instanceof Error ? err.message : 'Error'}`, 'error');
    }
  }, [loadFrameDirectly, toast]);

  const executeDeleteFrame = useCallback(async () => {
    const targetFile = selectedFilenameRef.current;
    if (!targetFile) return;
    try {
      await API.labels.delete(targetFile);
      const remaining = samples.filter((s) => s.filename !== targetFile);
      const safeIdx = Math.max(0, currentIndex);
      setSamples(remaining);
      setConfirmState(null);
      if (remaining.length > 0) {
        const next = remaining[Math.min(safeIdx, remaining.length - 1)];
        await loadFrameDirectly(next.filename);
      } else {
        setSelectedFilename(null);
        setLabelData(EMPTY_LABEL_STATE);
        lastSavedJson.current = '';
        setSearchParams(
          (prev) => {
            const p = new URLSearchParams(prev);
            p.delete('file');
            return p;
          },
          { replace: true }
        );
      }
      toast(`Deleted ${targetFile}`, 'success');
    } catch (err) {
      toast(`Delete failed: ${err instanceof Error ? err.message : 'Error'}`, 'error');
    }
  }, [samples, currentIndex, loadFrameDirectly, setSearchParams, toast]);

  const anyModalOpen = schemaOpen || shortcutsOpen || confirmState !== null;

  const canUseMode = useCallback(
    (m: ToolMode) => {
      if (m === 'select' || !project || project.modes.length === 0) return true;
      return project.modes.includes(m as ProjectMode);
    },
    [project]
  );

  // Strict, modifier-safe, IME-safe (e.code), modal-aware studio keyboard handler
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (anyModalOpen) return;

      const code = e.code;
      const k = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;

      // Global Ctrl/Cmd+S works even inside inputs and with Vietnamese IME active
      if (mod && (code === 'KeyS' || k === 's')) {
        e.preventDefault();
        handleSave();
        return;
      }

      if (isTextInputElement(document.activeElement)) return;

      // Undo / Redo
      if (mod && (code === 'KeyZ' || k === 'z')) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && (code === 'KeyY' || k === 'y')) {
        e.preventDefault();
        handleRedo();
        return;
      }

      // Never let browser/OS Ctrl/Meta/Alt combos trigger single-key shortcuts
      if (mod || e.altKey) return;

      if (e.key === '?' || (e.shiftKey && code === 'Slash')) {
        e.preventDefault();
        setShortcutsOpen(true);
        return;
      }

      if (e.shiftKey && (code === 'KeyX' || k === 'x')) {
        e.preventDefault();
        if (selectedFilenameRef.current) setConfirmState({ kind: 'delete' });
        return;
      }

      if (e.shiftKey) return;

      if (code === 'ArrowRight' || e.key === 'ArrowRight' || code === 'KeyD' || k === 'd') {
        e.preventDefault();
        goStep(1);
      } else if (code === 'ArrowLeft' || e.key === 'ArrowLeft' || code === 'KeyA' || k === 'a') {
        e.preventDefault();
        goStep(-1);
      } else if (code === 'KeyS' || k === 's') {
        e.preventDefault();
        handleSave();
      } else if (code === 'KeyV' || k === 'v') {
        e.preventDefault();
        setMode('select');
      } else if ((code === 'KeyB' || code === 'KeyQ' || k === 'b' || k === 'q') && canUseMode('bbox')) {
        e.preventDefault();
        setMode('bbox');
      } else if ((code === 'KeyL' || k === 'l') && canUseMode('lane')) {
        e.preventDefault();
        setMode('lane');
      } else if ((code === 'KeyG' || k === 'g') && canUseMode('polygon')) {
        e.preventDefault();
        setMode('polygon');
      } else if ((code === 'KeyT' || code === 'KeyW' || k === 't' || k === 'w') && canUseMode('trajectory')) {
        e.preventDefault();
        setMode('trajectory');
      } else if (code === 'KeyF' || k === 'f') {
        e.preventDefault();
        setStripCollapsed((v) => !v);
      } else if (code === 'KeyP' || k === 'p') {
        e.preventDefault();
        handlePropagatePrev();
      } else if (code === 'KeyC' || k === 'c') {
        if (selection.kind === 'bbox' && selection.index !== null) {
          e.preventDefault();
          setPickerTriggerToken((n) => n + 1);
        } else if (mode === 'trajectory') {
          e.preventDefault();
          handleUpdate({ waypoints: [], control_points: [] });
        }
      } else if (mode === 'trajectory' && canUseMode('trajectory')) {
        if (code === 'Digit1' || k === '1') {
          e.preventDefault();
          handleSpawnTemplate('straight');
        } else if (code === 'Digit2' || k === '2') {
          e.preventDefault();
          handleSpawnTemplate('left');
        } else if (code === 'Digit3' || k === '3') {
          e.preventDefault();
          handleSpawnTemplate('right');
        } else if (code === 'Digit4' || k === '4') {
          e.preventDefault();
          handleSpawnTemplate('lc_left');
        } else if (code === 'Digit5' || k === '5') {
          e.preventDefault();
          handleSpawnTemplate('lc_right');
        } else if (code === 'Digit6' || k === '6') {
          e.preventDefault();
          handleSpawnTemplate('s_left_right');
        } else if (code === 'Digit7' || k === '7') {
          e.preventDefault();
          handleSpawnTemplate('s_right_left');
        }
      }

      if (
        (code === 'Delete' || code === 'Backspace' || e.key === 'Delete' || e.key === 'Backspace') &&
        selection.kind &&
        selection.index !== null
      ) {
        e.preventDefault();
        const cur = labelDataRef.current;
        if (selection.kind === 'bbox') {
          handleUpdate({ bboxes: cur.bboxes.filter((_, i) => i !== selection.index) });
        } else if (selection.kind === 'lane') {
          handleUpdate({ polylines: cur.polylines.filter((_, i) => i !== selection.index) });
        } else if (selection.kind === 'polygon') {
          handleUpdate({ polygons: cur.polygons.filter((_, i) => i !== selection.index) });
        }
        setSelection({ kind: null, index: null });
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    anyModalOpen,
    handleSave,
    handleUndo,
    handleRedo,
    goStep,
    canUseMode,
    handlePropagatePrev,
    handleSpawnTemplate,
    handleUpdate,
    selection,
    mode,
  ]);

  if (projectError) {
    return (
      <div className="h-screen w-screen bg-[#0a0b0d] flex flex-col items-center justify-center gap-4 p-6 text-center">
        <AlertCircle className="w-8 h-8 text-rose-400" />
        <div>
          <h1 className="text-base font-semibold text-zinc-100">Unable to open studio</h1>
          <p className="text-[13px] text-zinc-400 mt-1">{projectError}</p>
        </div>
        <button type="button" onClick={() => navigate('/')} className="btn-secondary">
          <ArrowLeft className="w-4 h-4" />
          Back to Projects
        </button>
      </div>
    );
  }

  if (!project) {
    return (
      <div className="h-screen w-screen bg-[#0a0b0d] flex flex-col items-center justify-center gap-3 text-zinc-400 text-[13px]">
        <div className="w-7 h-7 border-2 border-white/10 border-t-blue-500 rounded-full animate-spin" />
        <span>Loading studio workspace...</span>
      </div>
    );
  }

  const currentSample = currentIndex >= 0 ? samples[currentIndex] : null;

  return (
    <div className="h-screen w-screen bg-[#0a0b0d] text-zinc-100 flex flex-col overflow-hidden">
      <StudioHeader
        projectName={project.name}
        filename={selectedFilename}
        isLabeled={Boolean(currentSample?.is_labeled)}
        isDirty={isDirty}
        currentIndex={currentIndex}
        totalSamples={samples.length}
        filters={filters}
        onChangeFilters={setFilters}
        classes={project.classes}
        commands={project.commands}
        currentCommand={labelData.command}
        onChangeCommand={(cmd) => handleUpdate({ command: cmd })}
        autoSave={autoSave}
        onToggleAutoSave={() => setAutoSave((v) => !v)}
        saveStatus={saveStatus}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        canPropagate={currentIndex > 0}
        isAssistRunning={assistRunning}
        onBack={handleBack}
        onPrev={() => goStep(-1)}
        onNext={() => goStep(1)}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onPropagatePrev={handlePropagatePrev}
        onQuickAssist={() => handleRunAssist(false)}
        onDuplicate={handleDuplicateFrame}
        onReset={() => selectedFilename && setConfirmState({ kind: 'reset' })}
        onDelete={() => selectedFilename && setConfirmState({ kind: 'delete' })}
        onSave={() => handleSave()}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <ModeDock
          mode={mode}
          enabledModes={project.modes}
          onChangeMode={setMode}
          stripCollapsed={stripCollapsed}
          onToggleStrip={() => setStripCollapsed((v) => !v)}
          onOpenSchema={() => setSchemaOpen(true)}
        />

        <main className="flex-1 min-w-0 relative">
          {selectedFilename ? (
            <AnnotatorCanvas
              imageSrc={`/api/v1/labels/image/${encodeURIComponent(selectedFilename)}`}
              labelData={labelData}
              mode={mode}
              visibility={visibility}
              onToggleLayer={(key) => setVisibility((v) => ({ ...v, [key]: !v[key] }))}
              selection={selection}
              onSelect={setSelection}
              onUpdate={handleUpdate}
              onBeginDragSnapshot={handleBeginDragSnapshot}
              classNames={project.classes}
              activeClassId={activeClassId}
              onChangeClassId={handleChangeClassId}
              activeLaneType={activeLaneType}
              activeLaneStyle={activeLaneStyle}
              activePolygonIdx={activePolygonIdx}
              polygonClasses={project.polygon_classes}
              numWaypoints={numWaypoints}
              depthOverlaySrc={depthOverlay}
              depthOpacity={depthOpacity}
              onChangeDepthOpacity={setDepthOpacity}
              modalOpen={anyModalOpen}
              pickerTriggerToken={pickerTriggerToken}
            />
          ) : (
            <div className="h-full canvas-dot-grid flex flex-col items-center justify-center gap-3 text-center p-6">
              <p className="text-sm font-medium text-zinc-300">
                {samplesLoaded ? 'No frames match the current queue filters.' : 'Loading frames...'}
              </p>
              {samplesLoaded && (
                <button
                  type="button"
                  onClick={() =>
                    setFilters({
                      status: 'all',
                      classId: null,
                      command: null,
                      hasTrajectory: null,
                    })
                  }
                  className="btn-secondary"
                >
                  Show All Frames
                </button>
              )}
            </div>
          )}
        </main>

        <InspectorPanel
          project={project}
          mode={mode}
          onChangeMode={setMode}
          labelData={labelData}
          selection={selection}
          onSelect={setSelection}
          onUpdate={handleUpdate}
          activeClassId={activeClassId}
          onChangeClassId={handleChangeClassId}
          activeLaneType={activeLaneType}
          onChangeLaneType={setActiveLaneType}
          activeLaneStyle={activeLaneStyle}
          onChangeLaneStyle={setActiveLaneStyle}
          activePolygonIdx={activePolygonIdx}
          onChangePolygonIdx={setActivePolygonIdx}
          numWaypoints={numWaypoints}
          onChangeNumWaypoints={handleChangeNumWaypoints}
          onFitHandles={handleFitHandles}
          onReloadFrame={() => {
            if (selectedFilenameRef.current) {
              loadFrameDirectly(selectedFilenameRef.current);
            }
          }}
          onSpawnTemplate={handleSpawnTemplate}
          assistModels={assistModels}
          selectedAssistModels={selectedAssist}
          onToggleAssistModel={(mid) =>
            setSelectedAssist((prev) =>
              prev.includes(mid) ? prev.filter((x) => x !== mid) : [...prev, mid]
            )
          }
          assistConf={assistConf}
          onChangeAssistConf={setAssistConf}
          assistIncludeBBoxes={assistIncludeBBoxes}
          onToggleAssistBBoxes={() => setAssistIncludeBBoxes((v) => !v)}
          assistIncludeWaypoints={assistIncludeWaypoints}
          onToggleAssistWaypoints={() => setAssistIncludeWaypoints((v) => !v)}
          assistReplace={assistReplace}
          onToggleAssistReplace={() => setAssistReplace((v) => !v)}
          customAssistCkpt={customAssistCkpt}
          onChangeCustomAssistCkpt={handleChangeCustomAssistCkpt}
          activeCommandName={project.commands[labelData.command] || `CMD_${labelData.command}`}
          isAssistRunning={assistRunning}
          onRunAssist={(withDepth) => handleRunAssist(withDepth)}
        />
      </div>

      <FilmstripBar
        samples={samples}
        currentIndex={currentIndex}
        selectedFilename={selectedFilename}
        collapsed={stripCollapsed}
        onToggleCollapse={() => setStripCollapsed((v) => !v)}
        onSelect={(fn) => handleSelectSample(fn)}
      />

      {schemaOpen && (
        <SchemaModal
          project={project}
          onClose={() => setSchemaOpen(false)}
          onDeleteClass={async (idx) => {
            await API.labels.deleteClass(projectId, idx);
            const refreshed = await API.labels.getProject(projectId);
            setProject(refreshed);
            setActiveClassId((cur) =>
              refreshed.classes.length > 0 ? Math.min(cur, refreshed.classes.length - 1) : 0
            );
            if (selectedFilenameRef.current) {
              await loadFrameDirectly(selectedFilenameRef.current);
            }
            toast('Class deleted and existing bounding boxes remapped.', 'success');
          }}
          onSave={async (patch) => {
            const updated = await API.labels.updateProjectConfig(projectId, patch);
            setProject(updated);
            toast('Project schema updated.', 'success');
          }}
        />
      )}

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      <ConfirmDialog
        open={confirmState?.kind === 'reset'}
        title="Clear Frame Labels"
        description={`Remove all bounding boxes, lanes, polygons, and trajectory waypoints from "${selectedFilename}"?`}
        confirmLabel="Clear Labels"
        variant="danger"
        onCancel={() => setConfirmState(null)}
        onConfirm={executeResetFrame}
      />

      <ConfirmDialog
        open={confirmState?.kind === 'delete'}
        title="Delete Frame Permanently"
        description={`Delete "${selectedFilename}" and its annotations from this project?`}
        confirmLabel="Delete Frame"
        variant="danger"
        onCancel={() => setConfirmState(null)}
        onConfirm={executeDeleteFrame}
      />

      <ConfirmDialog
        open={confirmState?.kind === 'unsaved_switch' || confirmState?.kind === 'unsaved_back'}
        title="Unsaved Changes"
        description="You are in Manual save mode and this frame has unsaved edits. Save before leaving?"
        confirmLabel="Save & Continue"
        cancelLabel="Discard"
        variant="primary"
        onCancel={() => {
          const st = confirmState;
          setConfirmState(null);
          if (st?.kind === 'unsaved_switch') {
            loadFrameDirectly(st.targetFilename);
          } else if (st?.kind === 'unsaved_back') {
            navigate(`/dataset/${projectId}`);
          }
        }}
        onConfirm={async () => {
          const st = confirmState;
          const ok = await handleSave(false);
          if (!ok) return;
          setConfirmState(null);
          if (st?.kind === 'unsaved_switch') {
            loadFrameDirectly(st.targetFilename);
          } else if (st?.kind === 'unsaved_back') {
            navigate(`/dataset/${projectId}`);
          }
        }}
      />
    </div>
  );
};
