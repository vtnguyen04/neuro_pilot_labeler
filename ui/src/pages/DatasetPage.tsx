import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Eraser,
  MoreHorizontal,
  Radar,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { API, ListSamplesParams } from '../api';
import { SampleMiniPreview } from '../components/dataset/SampleMiniPreview';
import { MainLayout } from '../components/layout/MainLayout';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { useToast } from '../components/ui/Toast';
import { UploadModal } from '../components/UploadModal';
import { getClassColor, WEATHER_OPTIONS } from '../theme/tokens';
import { Project, Sample, Stats } from '../types';

const PAGE_LIMIT = 48;

export const DatasetPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const projectId = id ? parseInt(id, 10) : NaN;
  const navigate = useNavigate();
  const { toast } = useToast();

  const [project, setProject] = useState<Project | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [loadingSamples, setLoadingSamples] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [showUpload, setShowUpload] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'labeled' | 'unlabeled'>('all');
  const [filterClass, setFilterClass] = useState<number | null>(null);
  const [filterCommand, setFilterCommand] = useState<number | null>(null);
  const [filterTraj, setFilterTraj] = useState<boolean | null>(null);
  const [filterLanes, setFilterLanes] = useState<boolean | null>(null);
  const [filterPolys, setFilterPolys] = useState<boolean | null>(null);
  const [filterWeather, setFilterWeather] = useState<string>('');

  const [bulkMode, setBulkMode] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());
  const [busyAction, setBusyAction] = useState(false);
  const [confirmKind, setConfirmKind] = useState<null | 'bulk' | 'filtered' | 'delete_project'>(
    null
  );

  const moreRef = useRef<HTMLDivElement>(null);
  const listAbortRef = useRef<AbortController | null>(null);
  const dragState = useRef<{ active: boolean; mode: 'add' | 'remove' | null }>({
    active: false,
    mode: null,
  });

  // Debounce filename search (250ms)
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(searchInput.trim()), 250);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);

  const loadMeta = useCallback(async () => {
    if (!Number.isFinite(projectId)) {
      setMetaError('Invalid project ID.');
      return;
    }
    setMetaError(null);
    try {
      const [proj, st] = await Promise.all([
        API.labels.getProject(projectId),
        API.labels.getStats(projectId),
      ]);
      setProject(proj);
      setStats(st);
    } catch (err) {
      setMetaError(err instanceof Error ? err.message : 'Failed to load project.');
    }
  }, [projectId]);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  const buildFilterParams = useCallback(
    (offset = 0): ListSamplesParams => ({
      limit: PAGE_LIMIT,
      offset,
      project_id: projectId,
      is_labeled: filterStatus === 'all' ? undefined : filterStatus === 'labeled',
      class_id: filterClass ?? undefined,
      command: filterCommand ?? undefined,
      has_control_points: filterTraj ?? undefined,
      has_lanes: filterLanes ?? undefined,
      has_polygons: filterPolys ?? undefined,
      weather: filterWeather || undefined,
      search: debouncedSearch || undefined,
    }),
    [
      projectId,
      filterStatus,
      filterClass,
      filterCommand,
      filterTraj,
      filterLanes,
      filterPolys,
      filterWeather,
      debouncedSearch,
    ]
  );

  const loadSamples = useCallback(
    async (offset = 0, append = false) => {
      if (!Number.isFinite(projectId)) return;
      listAbortRef.current?.abort();
      const ac = new AbortController();
      listAbortRef.current = ac;
      setLoadingSamples(true);
      try {
        const list = await API.labels.list(buildFilterParams(offset), ac.signal);
        if (ac.signal.aborted) return;
        setSamples((prev) => (append ? [...prev, ...list] : list));
        setHasMore(list.length === PAGE_LIMIT);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        toast(err instanceof Error ? err.message : 'Failed to load frames', 'error');
      } finally {
        if (!ac.signal.aborted) setLoadingSamples(false);
      }
    },
    [projectId, buildFilterParams, toast]
  );

  useEffect(() => {
    loadSamples(0, false);
  }, [loadSamples]);

  const activeFilterSummary = useMemo(() => {
    const parts: string[] = [];
    if (filterStatus !== 'all') parts.push(`Status: ${filterStatus}`);
    if (filterClass !== null) parts.push(`Class: ${project?.classes[filterClass] ?? filterClass}`);
    if (filterCommand !== null) {
      parts.push(`Command: ${project?.commands[filterCommand] ?? filterCommand}`);
    }
    if (filterTraj !== null) parts.push(`Trajectory: ${filterTraj ? 'Yes' : 'No'}`);
    if (filterLanes !== null) parts.push(`Lanes: ${filterLanes ? 'Yes' : 'No'}`);
    if (filterPolys !== null) parts.push(`Polygons: ${filterPolys ? 'Yes' : 'No'}`);
    if (filterWeather) parts.push(`Weather: ${filterWeather}`);
    if (debouncedSearch) parts.push(`Search: "${debouncedSearch}"`);
    return parts;
  }, [
    filterStatus,
    filterClass,
    filterCommand,
    filterTraj,
    filterLanes,
    filterPolys,
    filterWeather,
    debouncedSearch,
    project,
  ]);

  const resetFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setFilterStatus('all');
    setFilterClass(null);
    setFilterCommand(null);
    setFilterTraj(null);
    setFilterLanes(null);
    setFilterPolys(null);
    setFilterWeather('');
  };

  const buildStudioUrl = (filename?: string) => {
    const q = new URLSearchParams();
    if (filename) q.set('file', filename);
    if (filterStatus !== 'all') q.set('status', filterStatus);
    if (filterClass !== null) q.set('class_id', String(filterClass));
    if (filterCommand !== null) q.set('command', String(filterCommand));
    if (filterTraj !== null) q.set('has_traj', String(filterTraj));
    const qs = q.toString();
    return `/annotate/${projectId}${qs ? `?${qs}` : ''}`;
  };

  const executeBulkDelete = async () => {
    if (selectedFiles.size === 0) return;
    setBusyAction(true);
    try {
      const res = await API.labels.deleteBatch(Array.from(selectedFiles));
      toast(`Deleted ${res.deleted_count} selected frames.`, 'success');
      setSelectedFiles(new Set());
      setBulkMode(false);
      setConfirmKind(null);
      await Promise.all([loadMeta(), loadSamples(0, false)]);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Bulk delete failed', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const executeDeleteFiltered = async () => {
    setBusyAction(true);
    try {
      const res = await API.labels.deleteByFilter(buildFilterParams(0));
      toast(
        `Deleted ${res.deleted_count ?? 0} frames (${res.files_removed ?? 0} files removed).`,
        'success'
      );
      setConfirmKind(null);
      await Promise.all([loadMeta(), loadSamples(0, false)]);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Filtered delete failed', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const executeDeleteProject = async () => {
    setBusyAction(true);
    try {
      await API.labels.deleteProject(projectId);
      toast(`Deleted project "${project?.name}".`, 'success');
      navigate('/');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Project delete failed', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const parseBoolSelect = (val: string): boolean | null => (val === '' ? null : val === 'true');

  if (metaError) {
    return (
      <MainLayout>
        <div className="h-full flex flex-col items-center justify-center gap-4 p-6 text-center">
          <AlertCircle className="w-8 h-8 text-rose-400" />
          <div>
            <p className="text-[15px] font-semibold text-zinc-100">Dataset unavailable</p>
            <p className="text-[13px] text-zinc-400 mt-1">{metaError}</p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => navigate('/')} className="btn-secondary">
              <ArrowLeft className="w-4 h-4" />
              Projects
            </button>
            <button type="button" onClick={loadMeta} className="btn-primary">
              Retry
            </button>
          </div>
        </div>
      </MainLayout>
    );
  }

  if (!stats || !project) {
    return (
      <MainLayout>
        <div className="h-full flex items-center justify-center text-[13px] text-zinc-400">
          Loading dataset...
        </div>
      </MainLayout>
    );
  }

  const progress = stats.total > 0 ? (stats.labeled / stats.total) * 100 : 0;
  const remaining = Math.max(0, stats.total - stats.labeled);

  return (
    <MainLayout>
      <div className="p-6 space-y-4 max-w-[1600px] mx-auto pb-20">
        {/* Compact Header */}
        <header className="flex flex-wrap justify-between items-center gap-3 pb-4 border-b border-white/[0.08]">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-[22px] font-semibold text-zinc-100 tracking-tight truncate">
                {project.name}
              </h1>
              <span className="px-2 py-0.5 rounded bg-[#14161a] border border-white/[0.1] text-[13px] font-mono text-zinc-300">
                {project.preset}
              </span>
            </div>
            <p className="text-[13px] text-zinc-400 mt-0.5">
              Layers: {project.modes.join(' · ')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate(`/analytics/${projectId}`)}
              className="btn-secondary"
            >
              <BarChart3 className="w-4 h-4 text-zinc-400" />
              Analytics
            </button>
            <button type="button" onClick={() => setShowUpload(true)} className="btn-secondary">
              <Upload className="w-4 h-4" />
              Upload
            </button>
            <button
              type="button"
              onClick={() => navigate(buildStudioUrl())}
              className="btn-primary"
            >
              Open Studio
              <ArrowUpRight className="w-4 h-4" />
            </button>

            <div className="relative" ref={moreRef}>
              <button
                type="button"
                onClick={() => setMoreOpen((v) => !v)}
                aria-label="More dataset actions"
                className="h-8 w-8 rounded-lg border border-white/[0.1] bg-[#14161a] hover:bg-[#1b1e24] text-zinc-300 flex items-center justify-center"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
              {moreOpen && (
                <div className="absolute right-0 mt-1.5 w-56 rounded-xl bg-[#14161a] border border-white/[0.12] shadow-2xl p-1.5 z-40 text-[13px]">
                  <button
                    type="button"
                    disabled={activeFilterSummary.length === 0 || loadingSamples}
                    onClick={() => {
                      setMoreOpen(false);
                      setConfirmKind('filtered');
                    }}
                    title={
                      activeFilterSummary.length === 0
                        ? 'Apply at least one filter before deleting filtered frames'
                        : 'Delete all frames matching current filters'
                    }
                    className="w-full px-2.5 py-2 rounded-lg text-left text-amber-200 hover:bg-amber-500/10 flex items-center gap-2 disabled:opacity-35"
                  >
                    <Eraser className="w-4 h-4 text-amber-400" />
                    <span>Delete Filtered Frames</span>
                  </button>
                  <div className="my-1 border-t border-white/[0.07]" />
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      setConfirmKind('delete_project');
                    }}
                    className="w-full px-2.5 py-2 rounded-lg text-left text-rose-300 hover:bg-rose-500/15 flex items-center gap-2"
                  >
                    <Trash2 className="w-4 h-4 text-rose-400" />
                    <span>Delete Project...</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Compact 1-Row Summary Strip (Reclaims ~140px above the fold) */}
        <section className="studio-card px-4 py-3 flex flex-wrap items-center gap-x-6 gap-y-2.5">
          <div className="flex items-center gap-3 min-w-[240px]">
            <div>
              <div className="text-[13px] text-zinc-400">Labeled</div>
              <div className="text-[15px] font-semibold font-mono num text-zinc-100">
                {stats.labeled.toLocaleString()}{' '}
                <span className="text-zinc-500 font-normal">/ {stats.total.toLocaleString()}</span>
              </div>
            </div>
            <div className="w-28 space-y-1">
              <div className="flex justify-between text-[13px] font-mono num">
                <span className="text-emerald-400">{progress.toFixed(1)}%</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                <div className="h-full bg-blue-500" style={{ width: `${progress}%` }} />
              </div>
            </div>
          </div>

          <div className="h-8 w-px bg-white/[0.08] hidden sm:block" />

          <div>
            <div className="text-[13px] text-zinc-400">Remaining</div>
            <div className="text-[15px] font-semibold font-mono num text-amber-300">
              {remaining.toLocaleString()}
            </div>
          </div>

          <div className="h-8 w-px bg-white/[0.08] hidden md:block" />

          <div className="flex-1 min-w-[220px] flex items-center gap-1.5 flex-wrap py-0.5">
            <span className="text-[13px] text-zinc-500 shrink-0 mr-0.5">
              Classes ({project.classes.length}):
            </span>
            {project.classes.map((cls, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setFilterClass(filterClass === idx ? null : idx)}
                className={`px-2 py-0.5 rounded text-[13px] flex items-center gap-1.5 shrink-0 border transition-colors ${
                  filterClass === idx
                    ? 'border-blue-500/70 bg-blue-500/15 text-blue-200'
                    : 'border-white/[0.08] bg-[#101114] text-zinc-300 hover:border-white/[0.16]'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: getClassColor(idx) }}
                />
                <span>{cls}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Unified Filter Toolbar */}
        <section className="studio-card p-3 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#101114] border border-white/[0.1] flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-zinc-500 shrink-0" />
              <input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search filename..."
                className="w-full bg-transparent text-[13px] text-zinc-100 placeholder:text-zinc-500 outline-none"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  aria-label="Clear search"
                  className="text-zinc-500 hover:text-zinc-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value as 'all' | 'labeled' | 'unlabeled')}
              className="studio-input py-1.5 text-[13px]"
            >
              <option value="all">Status: All</option>
              <option value="unlabeled">Unlabeled</option>
              <option value="labeled">Labeled</option>
            </select>

            <select
              value={filterClass ?? ''}
              onChange={(e) =>
                setFilterClass(e.target.value === '' ? null : parseInt(e.target.value, 10))
              }
              className="studio-input py-1.5 text-[13px]"
            >
              <option value="">Class: Any</option>
              {project.classes.map((c, i) => (
                <option key={i} value={i}>
                  {i}: {c}
                </option>
              ))}
            </select>

            <select
              value={filterCommand ?? ''}
              onChange={(e) =>
                setFilterCommand(e.target.value === '' ? null : parseInt(e.target.value, 10))
              }
              className="studio-input py-1.5 text-[13px]"
            >
              <option value="">Command: Any</option>
              {project.commands.map((cmd, i) => (
                <option key={i} value={i}>
                  {i}: {cmd}
                </option>
              ))}
            </select>

            <select
              value={filterTraj === null ? '' : String(filterTraj)}
              onChange={(e) => setFilterTraj(parseBoolSelect(e.target.value))}
              className="studio-input py-1.5 text-[13px]"
            >
              <option value="">Path: Any</option>
              <option value="true">Has Path</option>
              <option value="false">No Path</option>
            </select>

            <select
              value={filterLanes === null ? '' : String(filterLanes)}
              onChange={(e) => setFilterLanes(parseBoolSelect(e.target.value))}
              className="studio-input py-1.5 text-[13px]"
            >
              <option value="">Lanes: Any</option>
              <option value="true">Has Lanes</option>
              <option value="false">No Lanes</option>
            </select>

            <select
              value={filterPolys === null ? '' : String(filterPolys)}
              onChange={(e) => setFilterPolys(parseBoolSelect(e.target.value))}
              className="studio-input py-1.5 text-[13px]"
            >
              <option value="">Polygons: Any</option>
              <option value="true">Has Polygons</option>
              <option value="false">No Polygons</option>
            </select>

            <select
              value={filterWeather}
              onChange={(e) => setFilterWeather(e.target.value)}
              className="studio-input py-1.5 text-[13px] capitalize"
            >
              <option value="">Weather: Any</option>
              {WEATHER_OPTIONS.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.07]">
            <div className="flex items-center gap-2.5 text-[13px] text-zinc-400">
              <span className="num">
                {loadingSamples ? 'Loading...' : `${samples.length} loaded frames`}
              </span>
              {activeFilterSummary.length > 0 && (
                <>
                  <span className="px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-300 font-mono num">
                    {activeFilterSummary.length} active
                  </span>
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="text-zinc-300 hover:text-white underline underline-offset-2"
                  >
                    Reset filters
                  </button>
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              {bulkMode && (
                <button
                  type="button"
                  onClick={() => setSelectedFiles(new Set(samples.map((s) => s.filename)))}
                  className="btn-secondary py-1"
                >
                  Select Visible ({samples.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setBulkMode((b) => !b);
                  setSelectedFiles(new Set());
                }}
                className={bulkMode ? 'btn-primary py-1' : 'btn-secondary py-1'}
              >
                {bulkMode ? 'Done Selecting' : 'Bulk Select'}
              </button>
            </div>
          </div>
        </section>

        {/* Frame Grid */}
        {samples.length === 0 && !loadingSamples ? (
          <div className="py-16 rounded-xl border border-dashed border-white/[0.1] bg-[#14161a]/40 text-center space-y-2">
            <p className="text-[14px] font-medium text-zinc-200">No frames found</p>
            <p className="text-[13px] text-zinc-400">
              {activeFilterSummary.length > 0
                ? 'Try relaxing one of your active filters.'
                : 'Upload camera images, video, or a 3D driving log to populate this project.'}
            </p>
            {activeFilterSummary.length === 0 && (
              <button
                type="button"
                onClick={() => setShowUpload(true)}
                className="btn-primary mt-2"
              >
                <Upload className="w-4 h-4" />
                Upload Data
              </button>
            )}
          </div>
        ) : (
          <section
            style={{ touchAction: bulkMode ? 'none' : 'auto' }}
            className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5"
            onPointerLeave={() => {
              dragState.current = { active: false, mode: null };
            }}
            onPointerUp={() => {
              dragState.current = { active: false, mode: null };
            }}
          >
            {samples.map((s) => {
              const isSelected = selectedFiles.has(s.filename);
              return (
                <div
                  key={s.filename}
                  onClick={() => {
                    if (!bulkMode) {
                      navigate(buildStudioUrl(s.filename));
                    }
                  }}
                  onPointerDown={(e) => {
                    if (!bulkMode) return;
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                    const nextMode = isSelected ? 'remove' : 'add';
                    dragState.current = { active: true, mode: nextMode };
                    setSelectedFiles((prev) => {
                      const next = new Set(prev);
                      if (nextMode === 'add') next.add(s.filename);
                      else next.delete(s.filename);
                      return next;
                    });
                  }}
                  onPointerEnter={() => {
                    if (!bulkMode || !dragState.current.active || !dragState.current.mode) return;
                    const dragMode = dragState.current.mode;
                    setSelectedFiles((prev) => {
                      const next = new Set(prev);
                      if (dragMode === 'add') next.add(s.filename);
                      else next.delete(s.filename);
                      return next;
                    });
                  }}
                  className={`flex flex-col rounded-lg overflow-hidden bg-[#14161a] border group cursor-pointer transition-all select-none ${
                    bulkMode && isSelected
                      ? 'border-blue-500 ring-2 ring-blue-500/50 scale-[0.985]'
                      : 'border-white/[0.08] hover:border-white/[0.22]'
                  }`}
                >
                  <div className="relative aspect-[4/3] w-full bg-[#0a0b0d] flex items-center justify-center overflow-hidden">
                    {bulkMode && (
                      <input
                        type="checkbox"
                        checked={isSelected}
                        readOnly
                        aria-label={`Select ${s.filename}`}
                        className="absolute top-2 left-2 z-10 w-4 h-4 accent-blue-500 pointer-events-none"
                      />
                    )}
                    <SampleMiniPreview sample={s} />
                    {s.is_labeled && (
                      <div
                        className="absolute top-2 right-2 p-0.5 rounded-full bg-emerald-500 text-zinc-950 shadow"
                        title="Labeled"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      </div>
                    )}
                  </div>
                  <div className="px-2.5 py-1.5 bg-[#101114] border-t border-white/[0.07] shrink-0 flex items-center justify-between gap-1.5">
                    <p
                      className="text-[13px] font-mono text-zinc-300 truncate"
                      title={s.filename}
                    >
                      {s.filename}
                    </p>
                    {!bulkMode && (
                      <button
                        type="button"
                        title="Find visually similar frames to audit label consistency"
                        aria-label={`Find similar frames for ${s.filename}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(
                            `/flywheel/${projectId}?similar=${encodeURIComponent(s.filename)}&top_k=0&min_sim=0.80`
                          );
                        }}
                        className="p-1 rounded text-zinc-500 hover:text-blue-300 hover:bg-blue-500/15 shrink-0 transition-colors"
                      >
                        <Radar className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {hasMore && (
          <div className="flex justify-center pt-2">
            <button
              type="button"
              onClick={() => loadSamples(samples.length, true)}
              disabled={loadingSamples}
              className="btn-secondary px-5 py-2"
            >
              {loadingSamples ? 'Loading more...' : 'Load More Frames'}
            </button>
          </div>
        )}
      </div>

      {/* Floating Bottom Bulk Selection Bar */}
      {bulkMode && selectedFiles.size > 0 && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-full bg-[#14161a]/95 border border-white/[0.15] backdrop-blur-md shadow-[0_12px_36px_rgba(0,0,0,0.65)] flex items-center gap-3 text-[13px]">
          <span className="font-mono num text-zinc-100 font-medium">
            {selectedFiles.size} selected
          </span>
          <span className="w-px h-4 bg-white/[0.12]" />
          <button
            type="button"
            onClick={() => setSelectedFiles(new Set())}
            className="text-zinc-400 hover:text-zinc-100"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => setConfirmKind('bulk')}
            className="btn-danger py-1 rounded-full"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete ({selectedFiles.size})
          </button>
        </div>
      )}

      {showUpload && (
        <UploadModal
          projectId={projectId}
          onClose={() => setShowUpload(false)}
          onSuccess={() => {
            loadMeta();
            loadSamples(0, false);
          }}
        />
      )}

      <ConfirmDialog
        open={confirmKind === 'bulk'}
        title="Delete Selected Frames"
        description={`Permanently delete ${selectedFiles.size} selected frames and their unreferenced image files?`}
        confirmLabel={`Delete ${selectedFiles.size} Frames`}
        variant="danger"
        busy={busyAction}
        onCancel={() => setConfirmKind(null)}
        onConfirm={executeBulkDelete}
      />

      <ConfirmDialog
        open={confirmKind === 'filtered'}
        title="Delete All Filtered Frames"
        description="This permanently deletes every frame in this project matching the active filters below:"
        details={activeFilterSummary}
        requireText="DELETE"
        confirmLabel="Delete Matching Frames"
        variant="danger"
        busy={busyAction}
        onCancel={() => setConfirmKind(null)}
        onConfirm={executeDeleteFiltered}
      />

      <ConfirmDialog
        open={confirmKind === 'delete_project'}
        title="Delete Entire Project"
        description={`Permanently delete "${project.name}" and all ${stats.total.toLocaleString()} samples?`}
        requireText="DELETE"
        confirmLabel="Delete Project"
        variant="danger"
        busy={busyAction}
        onCancel={() => setConfirmKind(null)}
        onConfirm={executeDeleteProject}
      />
    </MainLayout>
  );
};
