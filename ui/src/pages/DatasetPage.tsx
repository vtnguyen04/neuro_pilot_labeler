import {
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Eraser,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { API, ListSamplesParams } from '../api';
import { SampleMiniPreview } from '../components/dataset/SampleMiniPreview';
import { MainLayout } from '../components/layout/MainLayout';
import { UploadModal } from '../components/UploadModal';
import { getClassColor, WEATHER_OPTIONS } from '../theme/tokens';
import { Project, Sample, Stats } from '../types';

const PAGE_LIMIT = 48;

export const DatasetPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const projectId = id ? parseInt(id, 10) : 1;
  const navigate = useNavigate();

  const [project, setProject] = useState<Project | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [showUpload, setShowUpload] = useState(false);

  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'labeled' | 'unlabeled'>('all');
  const [filterClass, setFilterClass] = useState<number | null>(null);
  const [filterCommand, setFilterCommand] = useState<number | null>(null);
  const [filterTraj, setFilterTraj] = useState<boolean | null>(null);
  const [filterLanes, setFilterLanes] = useState<boolean | null>(null);
  const [filterPolys, setFilterPolys] = useState<boolean | null>(null);
  const [filterWeather, setFilterWeather] = useState<string>('');

  const [bulkMode, setBulkMode] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());
  const dragState = useRef<{ active: boolean; mode: 'add' | 'remove' | null }>({
    active: false,
    mode: null,
  });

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
      search: search.trim() || undefined,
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
      search,
    ]
  );

  const loadData = useCallback(
    async (loadMore = false) => {
      setLoading(true);
      try {
        const [proj, st] = await Promise.all([
          API.labels.getProject(projectId),
          API.labels.getStats(projectId),
        ]);
        setProject(proj);
        setStats(st);

        const offset = loadMore ? samples.length : 0;
        const list = await API.labels.list(buildFilterParams(offset));
        setSamples((prev) => (loadMore ? [...prev, ...list] : list));
        setHasMore(list.length === PAGE_LIMIT);
      } catch (err) {
        console.error('Failed to load dataset', err);
      } finally {
        setLoading(false);
      }
    },
    [projectId, buildFilterParams, samples.length]
  );

  useEffect(() => {
    loadData(false).catch(console.error);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    projectId,
    filterStatus,
    filterClass,
    filterCommand,
    filterTraj,
    filterLanes,
    filterPolys,
    filterWeather,
    search,
  ]);

  if (!stats || !project) {
    return (
      <MainLayout>
        <div className="h-full flex items-center justify-center text-sm text-slate-400">
          Loading dataset...
        </div>
      </MainLayout>
    );
  }

  const progress = stats.total > 0 ? (stats.labeled / stats.total) * 100 : 0;

  const handleBulkDelete = async () => {
    if (selectedFiles.size === 0) return;
    if (!confirm(`Delete ${selectedFiles.size} selected frames permanently?`)) return;
    await API.labels.deleteBatch(Array.from(selectedFiles));
    setSelectedFiles(new Set());
    setBulkMode(false);
    loadData(false);
  };

  const handleDeleteFiltered = async () => {
    if (!confirm('Delete ALL frames matching the current filters?')) return;
    if (prompt('Type DELETE to confirm:') !== 'DELETE') return;
    const res = await API.labels.deleteByFilter(buildFilterParams(0));
    alert(`Deleted ${res.deleted_count ?? 0} frames.`);
    loadData(false);
  };

  const parseBoolSelect = (val: string): boolean | null =>
    val === '' ? null : val === 'true';

  return (
    <MainLayout>
      <div className="p-8 space-y-6 max-w-[1600px] mx-auto">
        <header className="flex flex-wrap justify-between items-center gap-4 pb-5 border-b border-white/10">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-semibold text-white">{project.name}</h1>
              <span className="px-2.5 py-0.5 rounded-md bg-blue-500/15 border border-blue-500/30 text-[13px] font-mono text-blue-300">
                {project.preset}
              </span>
            </div>
            <p className="text-sm text-slate-400 mt-1">
              Active layers: {project.modes.join(' · ')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate(`/analytics/${projectId}`)}
              className="px-3.5 py-2 rounded-lg border border-white/15 bg-[#171c27] hover:bg-white/10 text-sm font-medium text-slate-200 flex items-center gap-2"
            >
              <BarChart3 className="w-4 h-4 text-blue-400" />
              Analytics
            </button>
            <button
              type="button"
              onClick={handleDeleteFiltered}
              disabled={loading}
              className="px-3.5 py-2 rounded-lg border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-sm font-medium text-amber-200 flex items-center gap-2 disabled:opacity-40"
            >
              <Eraser className="w-4 h-4" />
              Delete Filtered
            </button>
            <button
              type="button"
              onClick={() => setShowUpload(true)}
              className="px-3.5 py-2 rounded-lg border border-white/15 bg-[#171c27] hover:bg-white/10 text-sm font-medium text-white flex items-center gap-2"
            >
              <Upload className="w-4 h-4" />
              Upload Data
            </button>
            <button
              type="button"
              onClick={() => navigate(`/annotate/${projectId}`)}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-semibold text-white flex items-center gap-1.5"
            >
              Open Annotate Studio
              <ArrowUpRight className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Summary KPI Row */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="studio-card p-5 space-y-3">
            <div className="flex justify-between items-center text-[13px] text-slate-400">
              <span>Labeling Completion</span>
              <span className="font-mono text-emerald-400 font-semibold">
                {progress.toFixed(1)}%
              </span>
            </div>
            <div className="text-3xl font-semibold text-white font-mono">
              {stats.labeled.toLocaleString()}{' '}
              <span className="text-lg text-slate-400">/ {stats.total.toLocaleString()}</span>
            </div>
            <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
              <div className="h-full bg-blue-500" style={{ width: `${progress}%` }} />
            </div>
          </div>

          <div className="studio-card p-5 space-y-2">
            <div className="text-[13px] text-slate-400">Remaining Backlog</div>
            <div className="text-3xl font-semibold text-amber-400 font-mono">
              {(stats.total - stats.labeled).toLocaleString()}
            </div>
            <p className="text-[13px] text-slate-400">
              Unlabeled road frames ready for annotation or AI pre-labeling.
            </p>
          </div>

          <div className="studio-card p-5 space-y-2">
            <div className="flex justify-between text-[13px] text-slate-400">
              <span>Object Taxonomy</span>
              <span className="font-mono">{project.classes.length} classes</span>
            </div>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {project.classes.slice(0, 8).map((cls, idx) => (
                <span
                  key={idx}
                  className="px-2 py-0.5 rounded bg-[#0b0d12] border border-white/10 text-[13px] text-slate-200 flex items-center gap-1.5"
                >
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: getClassColor(idx) }}
                  />
                  {cls}
                </span>
              ))}
              {project.classes.length > 8 && (
                <span className="px-2 py-0.5 rounded bg-[#0b0d12] border border-white/10 text-[13px] text-slate-400">
                  +{project.classes.length - 8} more
                </span>
              )}
            </div>
          </div>
        </section>

        {/* Filter & Bulk Action Toolbar */}
        <section className="studio-card p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0b0d12] border border-white/15 flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search filename..."
                className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-500 outline-none"
              />
            </div>

            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value as 'all' | 'labeled' | 'unlabeled')}
              className="studio-input py-1.5 text-[13px]"
            >
              <option value="all">All Status</option>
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
              <option value="">All Classes</option>
              {project.classes.map((c, i) => (
                <option key={i} value={i}>
                  {c}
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
              <option value="">All Commands</option>
              {project.commands.map((cmd, i) => (
                <option key={i} value={i}>
                  {cmd}
                </option>
              ))}
            </select>

            <select
              value={filterTraj === null ? '' : String(filterTraj)}
              onChange={(e) => setFilterTraj(parseBoolSelect(e.target.value))}
              className="studio-input py-1.5 text-[13px]"
            >
              <option value="">Trajectory: Any</option>
              <option value="true">Has Trajectory</option>
              <option value="false">No Trajectory</option>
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

          <div className="flex items-center justify-between pt-2 border-t border-white/10">
            <span className="text-[13px] text-slate-400">
              Showing {samples.length} loaded frames
            </span>
            <div className="flex items-center gap-2">
              {bulkMode && selectedFiles.size > 0 && (
                <button
                  type="button"
                  onClick={handleBulkDelete}
                  className="px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-500/40 text-[13px] font-medium text-rose-200 flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete ({selectedFiles.size})
                </button>
              )}
              {bulkMode && (
                <button
                  type="button"
                  onClick={() => setSelectedFiles(new Set(samples.map((s) => s.filename)))}
                  className="px-3 py-1.5 rounded-lg border border-white/15 text-[13px] text-slate-200 hover:bg-white/5"
                >
                  Select Visible
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setBulkMode((b) => !b);
                  setSelectedFiles(new Set());
                }}
                className={`px-3 py-1.5 rounded-lg text-[13px] font-medium border ${
                  bulkMode
                    ? 'border-blue-500 bg-blue-500/15 text-blue-200'
                    : 'border-white/15 text-slate-300 hover:bg-white/5'
                }`}
              >
                {bulkMode ? 'Done Selecting' : 'Bulk Select'}
              </button>
            </div>
          </div>
        </section>

        {/* Frame Grid */}
        <section
          className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4"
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
                    navigate(`/annotate/${projectId}?file=${encodeURIComponent(s.filename)}`);
                  }
                }}
                onPointerDown={(e) => {
                  if (!bulkMode) return;
                  e.currentTarget.releasePointerCapture(e.pointerId);
                  const mode = isSelected ? 'remove' : 'add';
                  dragState.current = { active: true, mode };
                  setSelectedFiles((prev) => {
                    const next = new Set(prev);
                    if (mode === 'add') next.add(s.filename);
                    else next.delete(s.filename);
                    return next;
                  });
                }}
                onPointerEnter={() => {
                  if (!bulkMode || !dragState.current.active || !dragState.current.mode) return;
                  const mode = dragState.current.mode;
                  setSelectedFiles((prev) => {
                    const next = new Set(prev);
                    if (mode === 'add') next.add(s.filename);
                    else next.delete(s.filename);
                    return next;
                  });
                }}
                className={`flex flex-col rounded-xl overflow-hidden bg-[#11151d] border group cursor-pointer transition-all ${
                  bulkMode && isSelected
                    ? 'border-blue-500 ring-2 ring-blue-500/60 scale-[0.98]'
                    : 'border-white/10 hover:border-blue-500/50'
                }`}
              >
                <div className="relative aspect-[4/3] w-full bg-[#080a0f] flex items-center justify-center overflow-hidden">
                  {bulkMode && (
                    <input
                      type="checkbox"
                      checked={isSelected}
                      readOnly
                      className="absolute top-2 left-2 z-10 w-4 h-4 accent-blue-500"
                    />
                  )}
                  <SampleMiniPreview sample={s} />
                  {s.is_labeled && (
                    <div className="absolute top-2 right-2 p-1 rounded-md bg-emerald-500 text-slate-950 shadow">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    </div>
                  )}
                </div>
                <div className="px-2.5 py-1.5 bg-[#0b0d12] border-t border-white/10 shrink-0">
                  <p className="text-[13px] font-mono text-slate-200 truncate">{s.filename}</p>
                </div>
              </div>
            );
          })}
        </section>

        {hasMore && (
          <div className="flex justify-center pt-4 pb-8">
            <button
              type="button"
              onClick={() => loadData(true)}
              disabled={loading}
              className="px-6 py-2.5 rounded-lg border border-white/15 bg-[#171c27] hover:bg-white/10 text-sm font-medium text-white disabled:opacity-40"
            >
              {loading ? 'Loading more frames...' : 'Load More Frames'}
            </button>
          </div>
        )}
      </div>

      {showUpload && (
        <UploadModal
          projectId={projectId}
          onClose={() => setShowUpload(false)}
          onSuccess={() => loadData(false)}
        />
      )}
    </MainLayout>
  );
};
