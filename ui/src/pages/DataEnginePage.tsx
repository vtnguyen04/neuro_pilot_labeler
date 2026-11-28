import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Cpu,
  Lock,
  Play,
  Radar,
  Scale,
  ShieldAlert,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { API } from '../api';
import { MainLayout } from '../components/layout/MainLayout';
import { useToast } from '../components/ui/Toast';
import {
  FlywheelItem,
  FlywheelMode,
  FlywheelOverview,
  SimilarSearchResponse,
} from '../types';

const QUEUE_TABS: {
  id: FlywheelMode;
  label: string;
  desc: string;
  accent: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  {
    id: 'error',
    label: 'Label Errors',
    desc: 'Confident Learning: largest GT vs model disagreements',
    accent: 'text-rose-300 border-rose-500/40 bg-rose-500/15',
    icon: AlertTriangle,
  },
  {
    id: 'uncertainty',
    label: 'Uncertain',
    desc: 'Active Learning: MHP entropy, low-conf dets & jitter',
    accent: 'text-amber-300 border-amber-500/40 bg-amber-500/15',
    icon: Activity,
  },
  {
    id: 'correction',
    label: 'Weighted Edits',
    desc: 'Correction-weighted samples edited after AI Assist',
    accent: 'text-blue-300 border-blue-500/40 bg-blue-500/15',
    icon: Scale,
  },
  {
    id: 'dagger',
    label: 'DAgger Pool',
    desc: 'Recovery / intervention frames boosted 2.5x in export',
    accent: 'text-orange-300 border-orange-500/40 bg-orange-500/15',
    icon: ShieldAlert,
  },
  {
    id: 'gold_val',
    label: 'Gold Val Lock',
    desc: 'Frozen validation frames locked out of train splits',
    accent: 'text-emerald-300 border-emerald-500/40 bg-emerald-500/15',
    icon: Lock,
  },
  {
    id: 'pseudo',
    label: 'Pseudo-Labels',
    desc: 'Teacher auto-labeled high-confidence frames (0.65x)',
    accent: 'text-cyan-300 border-cyan-500/40 bg-cyan-500/15',
    icon: Sparkles,
  },
];

export const DataEnginePage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const projectId = id ? parseInt(id, 10) : NaN;
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { toast } = useToast();

  const [overview, setOverview] = useState<FlywheelOverview | null>(null);
  const [mode, setMode] = useState<FlywheelMode>(() => {
    const m = searchParams.get('mode');
    if (
      m === 'error' ||
      m === 'uncertainty' ||
      m === 'priority' ||
      m === 'correction' ||
      m === 'dagger' ||
      m === 'gold_val' ||
      m === 'pseudo'
    ) {
      return m;
    }
    return 'error';
  });
  const [items, setItems] = useState<FlywheelItem[]>([]);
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

  const loadOverview = useCallback(async () => {
    if (!Number.isFinite(projectId)) return;
    try {
      const ov = await API.flywheel.overview(projectId);
      setOverview(ov);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to load Data Engine', 'error');
    }
  }, [projectId, toast]);

  const loadQueue = useCallback(async () => {
    if (!Number.isFinite(projectId)) return;
    setLoadingQueue(true);
    try {
      const list = await API.flywheel.queue(projectId, mode, 48, 0);
      setItems(list);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to load ranked queue', 'error');
    } finally {
      setLoadingQueue(false);
    }
  }, [projectId, mode, toast]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  // Poll live GPU scan progress every 1.2s while running
  const scanRunning =
    overview?.scan_job.status === 'running' || overview?.scan_job.status === 'cancelling';
  useEffect(() => {
    if (!scanRunning || !Number.isFinite(projectId)) return;
    const t = window.setInterval(async () => {
      try {
        const ov = await API.flywheel.overview(projectId);
        setOverview(ov);
        if (ov.scan_job.status !== 'running' && ov.scan_job.status !== 'cancelling') {
          void loadQueue();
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
    async (filename: string) => {
      if (!Number.isFinite(projectId)) return;
      setMiningSimilar(true);
      try {
        const res = await API.flywheel.similar(
          projectId,
          filename,
          24,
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
    [projectId, ckptPath, toast]
  );

  // Trigger similarity mining automatically when linked from Studio (?similar=...)
  const similarParam = searchParams.get('similar');
  useEffect(() => {
    if (similarParam) {
      void handleMineSimilar(similarParam);
    }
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
      await Promise.all([loadOverview(), loadQueue()]);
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
      await Promise.all([loadOverview(), loadQueue()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Pseudo-labeling failed', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleFlag = async (
    item: FlywheelItem,
    field: 'is_dagger' | 'is_gold_val'
  ) => {
    try {
      const nextVal = !item[field];
      const updated = await API.flywheel.patchFlags(item.filename, { [field]: nextVal });
      setItems((prev) => prev.map((x) => (x.filename === item.filename ? { ...x, ...updated } : x)));
      void loadOverview();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const handleTagSliceDagger = async () => {
    if (!similarResult || !Number.isFinite(projectId)) return;
    const files = [similarResult.seed_filename, ...similarResult.matches.map((m) => m.filename)];
    try {
      const res = await API.flywheel.bulkDagger(projectId, files, true, 2.5);
      toast(`Tagged ${res.updated} slice frames as DAgger Recovery (2.5x).`, 'success');
      await Promise.all([loadOverview(), loadQueue()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Bulk DAgger failed', 'error');
    }
  };

  const buildStudioUrl = (filename?: string) => {
    const q = new URLSearchParams();
    q.set('status', 'all');
    q.set('from', 'flywheel');
    if (filename) q.set('file', filename);
    q.set('pool', mode);
    if (mode === 'error' || mode === 'uncertainty' || mode === 'priority' || mode === 'correction') {
      q.set('sort_by', mode);
    }
    return `/annotate/${projectId}?${q.toString()}`;
  };

  const scanPct =
    overview && overview.scan_job.total > 0
      ? Math.min(100, Math.round((overview.scan_job.processed / overview.scan_job.total) * 100))
      : 0;

  const tabCount = (idKey: FlywheelMode): number => {
    if (!overview) return 0;
    if (idKey === 'error') return overview.suspected_errors;
    if (idKey === 'uncertainty') return overview.high_uncertainty;
    if (idKey === 'correction') return overview.corrected_count;
    if (idKey === 'dagger') return overview.dagger_count;
    if (idKey === 'gold_val') return overview.gold_val_count;
    if (idKey === 'pseudo') return overview.pseudo_count;
    return overview.scanned_samples;
  };

  return (
    <MainLayout>
      <div className="p-6 max-w-[1600px] mx-auto space-y-5 pb-16">
        {/* Header & GPU Audit Controls */}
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

        {/* Live Scan Progress Strip */}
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

        {/* 6-Technique KPI Mode Cards */}
        <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
          {QUEUE_TABS.map((t) => {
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

        {/* Flywheel Batch Controls Bar (Gold Val Freeze + Teacher Pseudo-Label + Open Queue) */}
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
                title={
                  (overview?.unlabeled_samples ?? 0) === 0
                    ? 'No unlabeled frames remaining in project'
                    : 'Auto-label high-confidence unlabeled frames'
                }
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
            onClick={() => navigate(buildStudioUrl(items[0]?.filename))}
            className="btn-primary py-1.5"
          >
            Open Queue in Studio
            <ArrowUpRight className="w-4 h-4" />
          </button>
        </section>

        {/* Technique #5: 256-D Visual Failure-Slice Similarity Miner */}
        {(miningSimilar || similarResult) && (
          <section className="studio-card p-4 space-y-3 border-blue-500/35">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[14px] font-semibold text-zinc-100">
                <Radar className="w-4 h-4 text-blue-400" />
                <span>Failure-Slice Similarity Miner (256-D FastViT Embeddings)</span>
                {similarResult && (
                  <span className="text-[13px] font-mono font-normal text-zinc-400">
                    · searched {similarResult.total_indexed.toLocaleString()} frames
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {similarResult && similarResult.matches.length > 0 && (
                  <button
                    type="button"
                    onClick={handleTagSliceDagger}
                    className="btn-secondary py-1 text-orange-200 border-orange-500/35"
                  >
                    <ShieldAlert className="w-3.5 h-3.5 text-orange-400" />
                    Tag Slice as DAgger (2.5×)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSimilarResult(null);
                    setSearchParams((prev) => {
                      const p = new URLSearchParams(prev);
                      p.delete('similar');
                      return p;
                    });
                  }}
                  className="p-1 text-zinc-400 hover:text-zinc-100"
                  aria-label="Close similarity panel"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {miningSimilar ? (
              <div className="py-8 text-center text-[13px] text-zinc-400">
                Mining nearest visual neighbors in 256-D embedding space...
              </div>
            ) : similarResult && similarResult.matches.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
                {similarResult.matches.map((m) => (
                  <div
                    key={m.filename}
                    onClick={() =>
                      navigate(
                        `/annotate/${projectId}?status=all&from=flywheel&file=${encodeURIComponent(m.filename)}`
                      )
                    }
                    className="rounded-lg overflow-hidden bg-[#101114] border border-white/[0.09] hover:border-blue-500/60 cursor-pointer transition-colors"
                  >
                    <div className="relative aspect-[4/3] bg-[#0a0b0d]">
                      <img
                        src={`/api/v1/labels/image/${encodeURIComponent(m.filename)}?w=240`}
                        alt={m.filename}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-contain"
                      />
                      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/80 text-blue-300 font-mono num text-[13px]">
                        {(m.similarity * 100).toFixed(0)}%
                      </span>
                      {!m.is_labeled && (
                        <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-200 text-[13px]">
                          Raw
                        </span>
                      )}
                    </div>
                    <div className="px-2 py-1 text-[13px] font-mono text-zinc-400 truncate">
                      {m.filename}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-6 text-center text-[13px] text-zinc-400">
                Run a GPU Audit first to populate 256-D visual embeddings across the dataset.
              </div>
            )}
          </section>
        )}

        {/* Ranked Queue Grid */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2 text-[13px]">
            <span className="text-zinc-300 font-medium">
              {QUEUE_TABS.find((t) => t.id === mode)?.desc}
            </span>
            <span className="font-mono num text-zinc-400">
              {loadingQueue ? 'Loading...' : `Showing top ${items.length} frames`}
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
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
              {items.map((item) => (
                <div
                  key={item.filename}
                  className="rounded-xl overflow-hidden bg-[#14161a] border border-white/[0.08] hover:border-white/[0.18] flex flex-col transition-colors"
                >
                  <div
                    onClick={() => navigate(buildStudioUrl(item.filename))}
                    className="relative aspect-[4/3] bg-[#0a0b0d] cursor-pointer overflow-hidden"
                  >
                    <img
                      src={`/api/v1/labels/image/${encodeURIComponent(item.filename)}?w=360`}
                      alt={item.filename}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-contain"
                    />
                    <div className="absolute top-2 left-2 flex flex-wrap gap-1">
                      {item.error_score > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-black/80 border border-rose-500/40 text-rose-300 font-mono num text-[13px]">
                          Err {item.error_score.toFixed(2)}
                        </span>
                      )}
                      {item.uncertainty_score > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-black/80 border border-amber-500/40 text-amber-300 font-mono num text-[13px]">
                          Unc {item.uncertainty_score.toFixed(2)}
                        </span>
                      )}
                      {item.sample_weight > 1.05 && (
                        <span className="px-1.5 py-0.5 rounded bg-black/80 border border-blue-500/40 text-blue-300 font-mono num text-[13px]">
                          {item.sample_weight.toFixed(1)}×
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="p-2.5 space-y-2 flex-1 flex flex-col justify-between bg-[#101114] border-t border-white/[0.07]">
                    <div className="space-y-1.5">
                      <p
                        className="text-[13px] font-mono text-zinc-200 truncate"
                        title={item.filename}
                      >
                        {item.filename}
                      </p>
                      {item.error_flags.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {item.error_flags.slice(0, 3).map((flag) => (
                            <span
                              key={flag}
                              className="px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/[0.08] font-mono text-[13px] text-zinc-300"
                            >
                              {flag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-white/[0.06]">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleToggleFlag(item, 'is_dagger')}
                          className={`px-2 py-0.5 rounded text-[13px] border transition-colors ${
                            item.is_dagger
                              ? 'border-orange-500/60 bg-orange-500/20 text-orange-200'
                              : 'border-white/[0.08] bg-[#1b1e24] text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          DAgger
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleFlag(item, 'is_gold_val')}
                          className={`px-2 py-0.5 rounded text-[13px] border transition-colors ${
                            item.is_gold_val
                              ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200'
                              : 'border-white/[0.08] bg-[#1b1e24] text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          Gold
                        </button>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleMineSimilar(item.filename)}
                          className="px-2 py-0.5 rounded text-[13px] border border-white/[0.08] bg-[#1b1e24] text-zinc-300 hover:border-blue-500/50 hover:text-blue-200"
                          title="Find visually similar failure frames (256-D embedding)"
                        >
                          Similar
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(buildStudioUrl(item.filename))}
                          className="px-2 py-0.5 rounded text-[13px] bg-blue-600 hover:bg-blue-500 text-white font-medium"
                        >
                          Edit
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </MainLayout>
  );
};
