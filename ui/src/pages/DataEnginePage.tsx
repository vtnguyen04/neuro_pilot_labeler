import { ArrowUpRight, Cpu, Lock, Play, Sparkles, Square } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { API } from '../api';
import {
  buildFlywheelStudioUrl,
  buildSimilarSliceStudioUrl,
  FLYWHEEL_QUEUE_TABS,
  getOverviewTabCount,
  parseFlywheelMode,
} from '../components/flywheel/flywheelConfig';
import { FlywheelQueueCard } from '../components/flywheel/FlywheelQueueCard';
import { SimilarSlicePanel } from '../components/flywheel/SimilarSlicePanel';
import { MainLayout } from '../components/layout/MainLayout';
import { useToast } from '../components/ui/Toast';
import {
  FlywheelItem,
  FlywheelMode,
  FlywheelOverview,
  SimilarSearchResponse,
} from '../types';

const PAGE_LIMIT = 48;

export const DataEnginePage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const projectId = id ? parseInt(id, 10) : NaN;
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { toast } = useToast();

  const [overview, setOverview] = useState<FlywheelOverview | null>(null);
  const [mode, setMode] = useState<FlywheelMode>(() => parseFlywheelMode(searchParams.get('mode')));
  const [items, setItems] = useState<FlywheelItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingQueue, setLoadingQueue] = useState(false);

  const [scanScope, setScanScope] = useState<'200' | 'unscanned' | 'all'>('200');
  const [ckptPath, setCkptPath] = useState(
    () => localStorage.getItem('neuropilot_custom_ckpt') || ''
  );
  const [goldCount, setGoldCount] = useState(300);
  const [pseudoConf, setPseudoConf] = useState(0.8);
  const [pseudoMaxUnc, setPseudoMaxUnc] = useState(0.35);
  const [busyAction, setBusyAction] = useState(false);

  const [similarResult, setSimilarResult] = useState<SimilarSearchResponse | null>(null);
  const [miningSimilar, setMiningSimilar] = useState(false);
  const [similarTopK, setSimilarTopK] = useState<number>(() => {
    const raw = parseInt(searchParams.get('top_k') || '50', 10);
    return [24, 50, 100, 200].includes(raw) ? raw : 50;
  });
  const [similarMinSim, setSimilarMinSim] = useState<number>(() => {
    const raw = parseFloat(searchParams.get('min_sim') || '0');
    return Number.isFinite(raw) && raw >= 0 && raw <= 1 ? raw : 0;
  });

  const loadOverview = useCallback(async () => {
    if (!Number.isFinite(projectId)) return;
    try {
      setOverview(await API.flywheel.overview(projectId));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to load Data Engine', 'error');
    }
  }, [projectId, toast]);

  const loadQueue = useCallback(
    async (offset = 0, append = false) => {
      if (!Number.isFinite(projectId)) return;
      setLoadingQueue(true);
      try {
        const list = await API.flywheel.queue(projectId, mode, PAGE_LIMIT, offset);
        setItems((prev) => (append ? [...prev, ...list] : list));
        setHasMore(list.length === PAGE_LIMIT);
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Failed to load ranked queue', 'error');
      } finally {
        setLoadingQueue(false);
      }
    },
    [projectId, mode, toast]
  );

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    void loadQueue(0, false);
  }, [loadQueue]);

  const scanRunning =
    overview?.scan_job.status === 'running' || overview?.scan_job.status === 'cancelling';
  useEffect(() => {
    if (!scanRunning || !Number.isFinite(projectId)) return;
    const t = window.setInterval(async () => {
      try {
        const ov = await API.flywheel.overview(projectId);
        setOverview(ov);
        if (ov.scan_job.status !== 'running' && ov.scan_job.status !== 'cancelling') {
          void loadQueue(0, false);
          if (ov.scan_job.status === 'completed') {
            toast(`GPU Audit finished (${ov.scan_job.processed} frames scored).`, 'success');
          } else if (ov.scan_job.status === 'error') {
            toast(`GPU Audit error: ${ov.scan_job.error || 'Failed'}`, 'error');
          }
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 1200);
    return () => window.clearInterval(t);
  }, [scanRunning, projectId, loadQueue, toast]);

  const handleMineSimilar = useCallback(
    async (filename: string, kOverride?: number) => {
      if (!Number.isFinite(projectId)) return;
      const k = kOverride ?? similarTopK;
      setMiningSimilar(true);
      try {
        const res = await API.flywheel.similar(
          projectId,
          filename,
          k,
          true,
          ckptPath.trim() || null
        );
        setSimilarResult(res);
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Similarity search failed', 'error');
      } finally {
        setMiningSimilar(false);
      }
    },
    [projectId, ckptPath, similarTopK, toast]
  );

  const similarParam = searchParams.get('similar');
  useEffect(() => {
    if (similarParam) void handleMineSimilar(similarParam);
  }, [similarParam, handleMineSimilar]);

  const handleStartScan = async () => {
    if (!Number.isFinite(projectId)) return;
    localStorage.setItem('neuropilot_custom_ckpt', ckptPath);
    try {
      await API.flywheel.startScan(projectId, {
        limit: scanScope === '200' ? 200 : null,
        only_unscanned: scanScope === 'unscanned',
        checkpoint_path: ckptPath.trim() || null,
        conf_thres: 0.25,
      });
      await loadOverview();
      toast('Started GPU audit + 256-D embedding extraction.', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Scan failed to start', 'error');
    }
  };

  const handleCancelScan = async () => {
    if (!Number.isFinite(projectId)) return;
    await API.flywheel.cancelScan(projectId);
    await loadOverview();
  };

  const handleFreezeGold = async () => {
    if (!Number.isFinite(projectId)) return;
    setBusyAction(true);
    try {
      const res = await API.flywheel.freezeGoldVal(projectId, goldCount, false);
      toast(`Locked ${res.locked_count} stratified frames into Frozen Gold Val.`, 'success');
      await Promise.all([loadOverview(), loadQueue(0, false)]);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Freeze Gold Val failed', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRunPseudo = async () => {
    if (!Number.isFinite(projectId)) return;
    setBusyAction(true);
    try {
      const res = await API.flywheel.pseudoLabel(projectId, {
        max_frames: 200,
        min_det_conf: pseudoConf,
        max_uncertainty: pseudoMaxUnc,
        checkpoint_path: ckptPath.trim() || null,
      });
      toast(
        `Pseudo-Label: ${res.accepted} accepted, ${res.skipped} skipped (${res.scanned} scanned).`,
        'success'
      );
      await Promise.all([loadOverview(), loadQueue(0, false)]);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Pseudo-labeling failed', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleFlag = async (item: FlywheelItem, field: 'is_dagger' | 'is_gold_val') => {
    try {
      const updated = await API.flywheel.patchFlags(item.filename, { [field]: !item[field] });
      setItems((prev) => prev.map((x) => (x.filename === item.filename ? { ...x, ...updated } : x)));
      void loadOverview();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const handleTagSliceDagger = async (files: string[]) => {
    if (!files.length || !Number.isFinite(projectId)) return;
    try {
      const res = await API.flywheel.bulkDagger(projectId, files, true, 2.5);
      toast(`Tagged ${res.updated} slice frames as DAgger Recovery (2.5×).`, 'success');
      await Promise.all([loadOverview(), loadQueue(0, false)]);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Bulk DAgger failed', 'error');
    }
  };

  const scanPct =
    overview && overview.scan_job.total > 0
      ? Math.min(100, Math.round((overview.scan_job.processed / overview.scan_job.total) * 100))
      : 0;

  const tabCount = (idKey: FlywheelMode): number => getOverviewTabCount(overview, idKey);

  const openStudio = (filename?: string) =>
    navigate(buildFlywheelStudioUrl(projectId, mode, filename));

  return (
    <MainLayout>
      <div className="p-6 max-w-[1600px] mx-auto space-y-5 pb-16">
        <header className="flex flex-wrap justify-between items-start gap-4 pb-4 border-b border-white/[0.08]">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <Cpu className="w-5 h-5 text-blue-400 shrink-0" />
              <h1 className="text-[22px] font-semibold text-zinc-100 tracking-tight">
                Data Engine &amp; Self-Improving Flywheel
              </h1>
              {overview && (
                <span className="px-2 py-0.5 rounded bg-[#14161a] border border-white/[0.1] text-[13px] font-mono num text-zinc-300">
                  {overview.scanned_samples.toLocaleString()} /{' '}
                  {overview.total_samples.toLocaleString()} audited
                </span>
              )}
            </div>
            <p className="text-[13px] text-zinc-400 mt-1">
              Confident Learning · Active MHP Uncertainty · Correction Weights · DAgger Recovery ·
              256-D Failure-Slice Mining · Teacher Pseudo-Labels &amp; Frozen Gold Val
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={ckptPath}
              onChange={(e) => setCkptPath(e.target.value)}
              placeholder="Checkpoint: pilot_mhp_v2.pt"
              className="studio-input py-1.5 px-2.5 w-64 text-[13px] font-mono"
            />
            <select
              value={scanScope}
              onChange={(e) => setScanScope(e.target.value as '200' | 'unscanned' | 'all')}
              aria-label="Audit scope"
              className="studio-input py-1.5 text-[13px]"
            >
              <option value="200">Quick 200 frames</option>
              <option value="unscanned">Unscanned only</option>
              <option value="all">Full project</option>
            </select>
            {scanRunning ? (
              <button type="button" onClick={handleCancelScan} className="btn-danger py-1.5">
                <Square className="w-3.5 h-3.5" />
                Stop ({scanPct}%)
              </button>
            ) : (
              <button type="button" onClick={handleStartScan} className="btn-primary py-1.5">
                <Play className="w-3.5 h-3.5" />
                Run GPU Audit
              </button>
            )}
          </div>
        </header>

        {scanRunning && overview && (
          <div className="studio-card p-3.5 space-y-2 border-blue-500/35">
            <div className="flex items-center justify-between text-[13px]">
              <span className="text-blue-200 font-medium">
                Auditing with <span className="font-mono">{overview.scan_job.model_tag}</span> —
                computing errors, MHP entropy, jitter &amp; 256-D embeddings...
              </span>
              <span className="font-mono num text-zinc-300">
                {overview.scan_job.processed} / {overview.scan_job.total} ({scanPct}%) ·{' '}
                {overview.scan_job.fps ?? 0} fps
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full bg-blue-500 transition-all duration-300"
                style={{ width: `${scanPct}%` }}
              />
            </div>
          </div>
        )}

        <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
          {FLYWHEEL_QUEUE_TABS.map((t) => {
            const active = mode === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setMode(t.id)}
                className={`p-3 rounded-xl border text-left transition-all ${
                  active
                    ? 'border-blue-500/60 bg-[#1b1e24] ring-1 ring-blue-500/30'
                    : 'border-white/[0.08] bg-[#14161a] hover:border-white/[0.16]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-medium text-zinc-300 truncate">{t.label}</span>
                  <t.icon className="w-4 h-4 text-zinc-400 shrink-0" />
                </div>
                <div className="text-[20px] font-semibold font-mono num text-zinc-100 mt-1">
                  {tabCount(t.id).toLocaleString()}
                </div>
              </button>
            );
          })}
        </section>

        <section className="studio-card p-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-[13px]">
            <div className="flex items-center gap-2">
              <span className="text-zinc-400">Gold Val:</span>
              <input
                type="number"
                min={10}
                max={5000}
                value={goldCount}
                onChange={(e) => setGoldCount(Math.max(10, parseInt(e.target.value || '300', 10)))}
                aria-label="Gold validation frame count"
                className="studio-input w-20 py-1 px-2 text-[13px] font-mono num"
              />
              <button
                type="button"
                disabled={busyAction}
                onClick={handleFreezeGold}
                className="btn-secondary py-1"
              >
                <Lock className="w-3.5 h-3.5 text-emerald-400" />
                Freeze Gold Val
              </button>
            </div>

            <span className="hidden lg:inline-block w-px h-5 bg-white/[0.1]" />

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-zinc-400">Teacher Pseudo:</span>
              <label className="flex items-center gap-1 text-zinc-400">
                <span>conf</span>
                <input
                  type="number"
                  step={0.05}
                  min={0.5}
                  max={0.95}
                  value={pseudoConf}
                  onChange={(e) => setPseudoConf(parseFloat(e.target.value || '0.8'))}
                  className="studio-input w-20 py-1 px-2 text-[13px] font-mono num"
                />
              </label>
              <label className="flex items-center gap-1 text-zinc-400">
                <span>unc≤</span>
                <input
                  type="number"
                  step={0.05}
                  min={0.1}
                  max={0.8}
                  value={pseudoMaxUnc}
                  onChange={(e) => setPseudoMaxUnc(parseFloat(e.target.value || '0.35'))}
                  className="studio-input w-20 py-1 px-2 text-[13px] font-mono num"
                />
              </label>
              <button
                type="button"
                disabled={busyAction || (overview?.unlabeled_samples ?? 0) === 0}
                onClick={handleRunPseudo}
                className="btn-secondary py-1"
              >
                <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                Pseudo-Label ({overview?.unlabeled_samples ?? 0} raw)
              </button>
            </div>
          </div>

          <button
            type="button"
            disabled={items.length === 0}
            onClick={() => openStudio(items[0]?.filename)}
            className="btn-primary py-1.5"
          >
            Open Queue in Studio
            <ArrowUpRight className="w-4 h-4" />
          </button>
        </section>

        <SimilarSlicePanel
          mining={miningSimilar}
          result={similarResult}
          topK={similarTopK}
          minSim={similarMinSim}
          onChangeTopK={(k) => {
            setSimilarTopK(k);
            if (similarResult?.seed_filename) void handleMineSimilar(similarResult.seed_filename, k);
          }}
          onChangeMinSim={setSimilarMinSim}
          onOpenSlice={(fn) => {
            if (!similarResult) return;
            navigate(
              buildSimilarSliceStudioUrl(
                projectId,
                similarResult.seed_filename,
                similarTopK,
                similarMinSim,
                fn
              )
            );
          }}
          onTagSliceDagger={handleTagSliceDagger}
          onClose={() => {
            setSimilarResult(null);
            setSearchParams((prev) => {
              const p = new URLSearchParams(prev);
              p.delete('similar');
              p.delete('top_k');
              p.delete('min_sim');
              return p;
            });
          }}
        />

        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2 text-[13px]">
            <span className="text-zinc-300 font-medium">
              {FLYWHEEL_QUEUE_TABS.find((t) => t.id === mode)?.desc}
            </span>
            <span className="font-mono num text-zinc-400">
              {loadingQueue
                ? 'Loading...'
                : `Showing ${items.length} of ${tabCount(mode).toLocaleString()} frames`}
            </span>
          </div>

          {items.length === 0 && !loadingQueue ? (
            <div className="py-16 rounded-xl border border-dashed border-white/[0.1] bg-[#14161a]/40 text-center space-y-2 px-6">
              <p className="text-[15px] font-medium text-zinc-200">
                No frames in this flywheel pool yet
              </p>
              <p className="text-[13px] text-zinc-400">
                Click <strong>Run GPU Audit</strong> above to score errors, active uncertainty, and
                256-D embeddings with <span className="font-mono">pilot_mhp_v2.pt</span>.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                {items.map((item) => (
                  <FlywheelQueueCard
                    key={item.filename}
                    item={item}
                    showPredOverlay
                    onEdit={openStudio}
                    onToggleFlag={handleToggleFlag}
                    onMineSimilar={handleMineSimilar}
                  />
                ))}
              </div>
              {hasMore && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    disabled={loadingQueue}
                    onClick={() => void loadQueue(items.length, true)}
                    className="btn-secondary px-5 py-2"
                  >
                    {loadingQueue ? 'Loading more...' : 'Load More Frames'}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </MainLayout>
  );
};
