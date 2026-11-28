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
import { StudioHeader } from '../components/studio/StudioHeader';
import {
  AssistModelInfo,
  CanvasSelection,
  DEFAULT_SCENE_ATTRIBUTES,
  EMPTY_LABEL_STATE,
  LabelState,
  LayerVisibility,
  Project,
  Sample,
  ToolMode,
} from '../types';

export const AnnotatePage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { id } = useParams<{ id: string }>();
  const projectId = id ? parseInt(id, 10) : 1;
  const initialFile = searchParams.get('file');

  const [project, setProject] = useState<Project | null>(null);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [selectedFilename, setSelectedFilename] = useState<string | null>(null);
  const [labelData, setLabelData] = useState<LabelState>(EMPTY_LABEL_STATE);
  const [history, setHistory] = useState<LabelState[]>([]);
  const [mode, setMode] = useState<ToolMode>('bbox');
  const [selection, setSelection] = useState<CanvasSelection>({ kind: null, index: null });
  const [filter, setFilter] = useState<'all' | 'labeled' | 'unlabeled'>(
    initialFile ? 'all' : 'unlabeled'
  );
  const [visibility, setVisibility] = useState<LayerVisibility>({
    bboxes: true,
    lanes: true,
    polygons: true,
    trajectory: true,
    depth: false,
  });

  const [activeClassId, setActiveClassId] = useState(0);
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
  const [stripCollapsed, setStripCollapsed] = useState(false);

  const [assistModels, setAssistModels] = useState<AssistModelInfo[]>([]);
  const [selectedAssist, setSelectedAssist] = useState<string[]>(['autospeed2', 'autosteer2']);
  const [assistConf, setAssistConf] = useState(0.45);
  const [assistRunning, setAssistRunning] = useState(false);
  const [depthOverlay, setDepthOverlay] = useState<string | null>(null);
  const [depthOpacity, setDepthOpacity] = useState(0.45);

  const lastSavedJson = useRef('');
  const initialized = useRef(false);

  const loadProject = useCallback(async () => {
    const [proj, models] = await Promise.all([
      API.labels.getProject(projectId),
      API.assist.listModels().catch(() => []),
    ]);
    setProject(proj);
    setAssistModels(models);
    if (proj.lane_types.length > 0) setActiveLaneType(proj.lane_types[0]);
    const readyIds = models.filter((m) => m.available && m.mode !== 'depth').map((m) => m.id);
    if (readyIds.length > 0) setSelectedAssist(readyIds.slice(0, 2));
  }, [projectId]);

  const loadSamples = useCallback(async () => {
    const list = await API.labels.list({
      limit: 5000,
      project_id: projectId,
      is_labeled: filter === 'all' ? undefined : filter === 'labeled',
    });
    if (list.length === 0 && filter === 'unlabeled' && !initialized.current) {
      setFilter('all');
      return;
    }
    setSamples(list);
  }, [projectId, filter]);

  useEffect(() => {
    loadProject().catch(console.error);
  }, [loadProject]);

  useEffect(() => {
    loadSamples().catch(console.error);
  }, [loadSamples]);

  const handleSave = useCallback(
    async (silent = false) => {
      if (!selectedFilename || loadingFrame) return;
      if (!silent) setSaveStatus('saving');
      try {
        await API.labels.save(selectedFilename, labelData);
        lastSavedJson.current = JSON.stringify(labelData);
        const hasAny =
          labelData.bboxes.length > 0 ||
          labelData.polylines.length > 0 ||
          labelData.polygons.length > 0 ||
          labelData.waypoints.length > 0;
        setSamples((prev) =>
          prev.map((s) => (s.filename === selectedFilename ? { ...s, is_labeled: hasAny } : s))
        );
        setSaveStatus('saved');
        setTimeout(() => setSaveStatus('idle'), 1500);
      } catch {
        setSaveStatus('error');
      }
    },
    [selectedFilename, labelData, loadingFrame]
  );

  const handleSelectSample = useCallback(
    async (filename: string) => {
      if (selectedFilename && !loadingFrame && JSON.stringify(labelData) !== lastSavedJson.current) {
        await handleSave(true);
      }
      setLoadingFrame(true);
      setSelectedFilename(filename);
      setSelection({ kind: null, index: null });
      setDepthOverlay(null);
      try {
        const res = await API.labels.get(filename);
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
        setHistory([]);
        setSearchParams({ file: filename }, { replace: true });
      } finally {
        setLoadingFrame(false);
      }
    },
    [selectedFilename, loadingFrame, labelData, handleSave, setSearchParams]
  );

  useEffect(() => {
    if (samples.length === 0) return;
    if (!initialized.current) {
      const target =
        initialFile && samples.some((s) => s.filename === initialFile)
          ? initialFile
          : samples[0].filename;
      handleSelectSample(target).catch(console.error);
      initialized.current = true;
    } else if (
      selectedFilename &&
      !samples.some((s) => s.filename === selectedFilename) &&
      !loadingFrame
    ) {
      handleSelectSample(samples[0].filename).catch(console.error);
    }
  }, [samples, initialFile, selectedFilename, loadingFrame, handleSelectSample]);

  const handleUpdate = useCallback(
    (patch: Partial<LabelState>) => {
      setHistory((prev) => [structuredClone(labelData), ...prev].slice(0, 40));
      setLabelData((prev) => ({ ...prev, ...patch }));
    },
    [labelData]
  );

  const handleUndo = useCallback(() => {
    if (history.length === 0) return;
    setLabelData(history[0]);
    setHistory((prev) => prev.slice(1));
  }, [history]);

  useEffect(() => {
    if (!selectedFilename || !autoSave || loadingFrame) return;
    if (JSON.stringify(labelData) === lastSavedJson.current) return;
    const timer = setTimeout(() => {
      handleSave(true).catch(console.error);
    }, 350);
    return () => clearTimeout(timer);
  }, [labelData, selectedFilename, autoSave, loadingFrame, handleSave]);

  const currentIndex = samples.findIndex((s) => s.filename === selectedFilename);

  const goStep = useCallback(
    (delta: number) => {
      if (samples.length === 0) return;
      const nextIdx = (currentIndex + delta + samples.length) % samples.length;
      handleSelectSample(samples[nextIdx].filename).catch(console.error);
    },
    [samples, currentIndex, handleSelectSample]
  );

  const handlePropagatePrev = useCallback(async () => {
    if (!selectedFilename || currentIndex <= 0) return;
    const prevFile = samples[currentIndex - 1].filename;
    const merged = await API.labels.propagate(selectedFilename, prevFile);
    handleUpdate({
      bboxes: merged.bboxes || [],
      polylines: merged.polylines || [],
      polygons: merged.polygons || [],
      command: merged.command ?? labelData.command,
      scene_attributes: { ...DEFAULT_SCENE_ATTRIBUTES, ...(merged.scene_attributes || {}) },
    });
  }, [selectedFilename, currentIndex, samples, handleUpdate, labelData.command]);

  const handleRunAssist = useCallback(
    async (withDepth: boolean) => {
      if (!selectedFilename) return;
      setAssistRunning(true);
      try {
        const modelsToRun = withDepth ? ['scene3d'] : selectedAssist;
        const draft = await API.assist.predict(selectedFilename, modelsToRun, assistConf, withDepth);
        if (draft.depth_overlay) {
          setDepthOverlay(draft.depth_overlay);
          setVisibility((v) => ({ ...v, depth: true }));
        }
        if (!withDepth) {
          handleUpdate({
            bboxes: draft.bboxes.length > 0 ? [...labelData.bboxes, ...draft.bboxes] : labelData.bboxes,
            polylines:
              draft.polylines.length > 0
                ? [...labelData.polylines, ...draft.polylines]
                : labelData.polylines,
            waypoints: draft.waypoints.length > 0 ? draft.waypoints : labelData.waypoints,
            scene_attributes: { ...labelData.scene_attributes, ...draft.scene_attributes },
          });
        }
      } catch (err) {
        alert(`AI Assist: ${err instanceof Error ? err.message : 'Failed'}`);
      } finally {
        setAssistRunning(false);
      }
    },
    [selectedFilename, selectedAssist, assistConf, labelData, handleUpdate]
  );

  const handleSpawnTemplate = useCallback(
    (tpl: ManeuverTemplate) => {
      handleUpdate(buildTrajectoryTemplate(tpl, numWaypoints));
      setMode('trajectory');
    },
    [handleUpdate, numWaypoints]
  );

  const handleChangeNumWaypoints = useCallback(
    (raw: number) => {
      const n = Math.max(2, Math.min(100, Math.round(raw)));
      setNumWaypoints(n);
      localStorage.setItem('neuropilot_num_waypoints', String(n));
      if (labelData.control_points.length >= 2) {
        handleUpdate({ waypoints: sampleCatmullRomSpline(labelData.control_points, n) });
      } else if (labelData.waypoints.length >= 2) {
        handleUpdate({ waypoints: sampleCatmullRomSpline(labelData.waypoints, n) });
      }
    },
    [labelData.control_points, labelData.waypoints, handleUpdate]
  );

  const handleFitHandles = useCallback(() => {
    if (labelData.waypoints.length < 2) return;
    const ctrls = extractControlPoints(labelData.waypoints, 4);
    handleUpdate({
      control_points: ctrls,
      waypoints: sampleCatmullRomSpline(ctrls, numWaypoints),
    });
    setMode('trajectory');
  }, [labelData.waypoints, numWaypoints, handleUpdate]);

  const handleDeleteFrame = useCallback(async () => {
    if (!selectedFilename || !window.confirm(`Delete frame ${selectedFilename}?`)) return;
    await API.labels.delete(selectedFilename);
    const remaining = samples.filter((s) => s.filename !== selectedFilename);
    setSamples(remaining);
    if (remaining.length > 0) {
      const next = remaining[Math.min(currentIndex, remaining.length - 1)];
      await handleSelectSample(next.filename);
    } else {
      setSelectedFilename(null);
      setLabelData(EMPTY_LABEL_STATE);
    }
  }, [selectedFilename, samples, currentIndex, handleSelectSample]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && k === 's') {
        e.preventDefault();
        handleSave().catch(console.error);
      } else if (e.key === 'ArrowRight' || k === 'd') goStep(1);
      else if (e.key === 'ArrowLeft' || k === 'a') goStep(-1);
      else if (k === 'v') setMode('select');
      else if (k === 'b') setMode('bbox');
      else if (k === 'l') setMode('lane');
      else if (k === 'g') setMode('polygon');
      else if (k === 't') setMode('trajectory');
      else if (k === 'p') handlePropagatePrev().catch(console.error);
      else if (k === '1') handleSpawnTemplate('straight');
      else if (k === '2') handleSpawnTemplate('left');
      else if (k === '3') handleSpawnTemplate('right');
      else if (k === '4') handleSpawnTemplate('lc_left');
      else if (k === '5') handleSpawnTemplate('lc_right');
      else if (k === '6') handleSpawnTemplate('s_left_right');
      else if (k === '7') handleSpawnTemplate('s_right_left');
      else if (k === 'x' && e.shiftKey) handleDeleteFrame().catch(console.error);
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selection.kind && selection.index !== null) {
        if (selection.kind === 'bbox') {
          handleUpdate({ bboxes: labelData.bboxes.filter((_, i) => i !== selection.index) });
        } else if (selection.kind === 'lane') {
          handleUpdate({ polylines: labelData.polylines.filter((_, i) => i !== selection.index) });
        } else if (selection.kind === 'polygon') {
          handleUpdate({ polygons: labelData.polygons.filter((_, i) => i !== selection.index) });
        }
        setSelection({ kind: null, index: null });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    handleUndo,
    handleSave,
    goStep,
    handlePropagatePrev,
    handleSpawnTemplate,
    handleDeleteFrame,
    selection,
    labelData,
    handleUpdate,
  ]);

  if (!project) {
    return (
      <div className="h-screen w-screen bg-[#0b0d12] flex items-center justify-center text-slate-400 text-sm">
        Loading workspace...
      </div>
    );
  }

  return (
    <div className="h-screen w-screen bg-[#0b0d12] text-slate-100 flex flex-col overflow-hidden">
      <StudioHeader
        projectName={project.name}
        filename={selectedFilename}
        currentIndex={currentIndex}
        totalSamples={samples.length}
        filter={filter}
        onChangeFilter={(f) => {
          setFilter(f);
          initialized.current = false;
        }}
        autoSave={autoSave}
        onToggleAutoSave={() => setAutoSave((v) => !v)}
        saveStatus={saveStatus}
        canUndo={history.length > 0}
        canPropagate={currentIndex > 0}
        isAssistRunning={assistRunning}
        onBack={() => navigate(`/dataset/${projectId}`)}
        onPrev={() => goStep(-1)}
        onNext={() => goStep(1)}
        onUndo={handleUndo}
        onPropagatePrev={() => handlePropagatePrev().catch(console.error)}
        onQuickAssist={() => handleRunAssist(false).catch(console.error)}
        onReset={async () => {
          if (selectedFilename && window.confirm('Clear all labels on this frame?')) {
            await API.labels.reset(selectedFilename);
            await handleSelectSample(selectedFilename);
          }
        }}
        onDelete={() => handleDeleteFrame().catch(console.error)}
        onSave={() => handleSave().catch(console.error)}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <ModeDock
          mode={mode}
          enabledModes={project.modes}
          onChangeMode={setMode}
          visibility={visibility}
          onToggleLayer={(key) => setVisibility((v) => ({ ...v, [key]: !v[key] }))}
          hasDepthOverlay={Boolean(depthOverlay)}
          depthOpacity={depthOpacity}
          onChangeDepthOpacity={setDepthOpacity}
          onOpenSchema={() => setSchemaOpen(true)}
        />

        <main className="flex-1 min-w-0 relative">
          {selectedFilename ? (
            <AnnotatorCanvas
              imageSrc={`/api/v1/labels/image/${encodeURIComponent(selectedFilename)}`}
              labelData={labelData}
              mode={mode}
              visibility={visibility}
              selection={selection}
              onSelect={setSelection}
              onUpdate={handleUpdate}
              classNames={project.classes}
              activeClassId={activeClassId}
              activeLaneType={activeLaneType}
              activeLaneStyle={activeLaneStyle}
              activePolygonIdx={activePolygonIdx}
              polygonClasses={project.polygon_classes}
              numWaypoints={numWaypoints}
              depthOverlaySrc={depthOverlay}
              depthOpacity={depthOpacity}
            />
          ) : (
            <div className="h-full flex items-center justify-center text-sm text-slate-500">
              No frames match the current filter.
            </div>
          )}
        </main>

        <InspectorPanel
          project={project}
          mode={mode}
          labelData={labelData}
          selection={selection}
          onSelect={setSelection}
          onUpdate={handleUpdate}
          activeClassId={activeClassId}
          onChangeClassId={setActiveClassId}
          activeLaneType={activeLaneType}
          onChangeLaneType={setActiveLaneType}
          activeLaneStyle={activeLaneStyle}
          onChangeLaneStyle={setActiveLaneStyle}
          activePolygonIdx={activePolygonIdx}
          onChangePolygonIdx={setActivePolygonIdx}
          numWaypoints={numWaypoints}
          onChangeNumWaypoints={handleChangeNumWaypoints}
          onFitHandles={handleFitHandles}
          onReloadFrame={() => selectedFilename && handleSelectSample(selectedFilename).catch(console.error)}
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
          isAssistRunning={assistRunning}
          onRunAssist={(withDepth) => handleRunAssist(withDepth).catch(console.error)}
        />
      </div>

      <FilmstripBar
        samples={samples}
        currentIndex={currentIndex}
        selectedFilename={selectedFilename}
        collapsed={stripCollapsed}
        onToggleCollapse={() => setStripCollapsed((v) => !v)}
        onSelect={(fn) => handleSelectSample(fn).catch(console.error)}
      />

      {schemaOpen && (
        <SchemaModal
          project={project}
          onClose={() => setSchemaOpen(false)}
          onSave={async (patch) => {
            const updated = await API.labels.updateProjectConfig(projectId, patch);
            setProject(updated);
          }}
        />
      )}
    </div>
  );
};
