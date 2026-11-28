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
import { FlywheelControlsBar, FlywheelHeader } from '../components/flywheel/FlywheelControlsBar';
import { FlywheelQueueCard } from '../components/flywheel/FlywheelQueueCard';
import { SimilarClustersView } from '../components/flywheel/SimilarClustersView';
import { SimilarSlicePanel } from '../components/flywheel/SimilarSlicePanel';
import { MainLayout } from '../components/layout/MainLayout';
import { useToast } from '../components/ui/Toast';
import {
  FlywheelItem,
  FlywheelMode,
  FlywheelOverview,
  SimilarClustersResponse,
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

  const [clustersData, setClustersData] = useState<SimilarClustersResponse | null>(null);
  const [loadingClusters, setLoadingClusters] = useState(false);
  const [clusterSim, setClusterSim] = useState(0.85);
  const [clusterMinSize, setClusterMinSize] = useState(3);
  const [clusterSort, setClusterSort] = useState<'inconsistency' | 'size'>('inconsistency');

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
    const raw = searchParams.get('top_k');
    if (raw === null) return 0;
    const parsed = parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  });
  const [similarMinSim, setSimilarMinSim] = useState<number>(() => {
    const raw = searchParams.get('min_sim');
    if (raw === null) return 0.8;
    const parsed = parseFloat(raw);
    return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : 0.8;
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
      if (!Number.isFinite(projectId) || mode === 'similar') return;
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

  const loadClusters = useCallback(
    async (offset = 0, append = false) => {
      if (!Number.isFinite(projectId) || mode !== 'similar') return;
      setLoadingClusters(true);
      try {
        const res = await API.flywheel.clusters(projectId, {
          sim_threshold: clusterSim,
          min_cluster_size: clusterMinSize,
          sort_by: clusterSort,
          limit: 40,
          offset,
        });
        setClustersData((prev) =>
          append && prev ? { ...res, clusters: [...prev.clusters, ...res.clusters] } : res
        );
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Failed to cluster similar scenes', 'error');
      } finally {
        setLoadingClusters(false);
      }
    },
    [projectId, mode, clusterSim, clusterMinSize, clusterSort, toast]
  );

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (mode === 'similar') void loadClusters(0, false);
    else void loadQueue(0, false);
  }, [mode, loadQueue, loadClusters]);

  const scanRunning =
    overview?.scan_job.status === 'running' || overview?.scan_job.status === 'cancelling';
  useEffect(() => {
    if (!scanRunning || !Number.isFinite(projectId)) return;
    const t = window.setInterval(async () => {
      try {
        const ov = await API.flywheel.overview(projectId);
        setOverview(ov);
        if (ov.scan_job.status !== 'running' && ov.scan_job.status !== 'cancelling') {
          if (mode === 'similar') void loadClusters();
          else void loadQueue(0, false);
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
  }, [scanRunning, projectId, mode, loadQueue, loadClusters, toast]);

  const handleMineSimilar = useCallback(
    async (filename: string, kOverride?: number, minSimOverride?: number) => {
      if (!Number.isFinite(projectId)) return;
      setMiningSimilar(true);
      try {
        const res = await API.flywheel.similar(
          projectId,
          filename,
          kOverride ?? similarTopK,
          true,
          ckptPath.trim() || null,
          undefined,
          minSimOverride ?? similarMinSim,
          true
        );
        setSimilarResult(res);
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Similarity search failed', 'error');
      } finally {
        setMiningSimilar(false);
      }
    },
    [projectId, ckptPath, similarTopK, similarMinSim, toast]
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
      await Promise.all([loadOverview(), mode === 'similar' ? loadClusters() : loadQueue(0, false)]);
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

  const handleOpenTopQueue = () => {
    if (mode === 'similar' && clustersData?.clusters[0]) {
      const top = clustersData.clusters[0];
      navigate(
        buildSimilarSliceStudioUrl(
          projectId,
          top.seed_filename,
          0,
          clusterSim,
          top.seed_filename,
          'similar'
        )
      );
      return;
    }
    openStudio(items[0]?.filename);
  };

  return (
    <MainLayout>
      <div className="p-6 max-w-[1600px] mx-auto space-y-5 pb-16">
        <FlywheelHeader
          overview={overview}
          ckptPath={ckptPath}
          scanScope={scanScope}
          scanRunning={scanRunning}
          scanPct={scanPct}
          onChangeCkptPath={setCkptPath}
          onChangeScanScope={setScanScope}
          onStartScan={handleStartScan}
          onCancelScan={handleCancelScan}
        />

        <section className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2.5">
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
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[13px] font-medium text-zinc-300 truncate">{t.label}</span>
                  <t.icon className="w-4 h-4 text-zinc-400 shrink-0" />
                </div>
                <div className="text-[20px] font-semibold font-mono num text-zinc-100 mt-1">
                  {t.id === 'similar' && clustersData
                    ? clustersData.total_clusters.toLocaleString()
                    : tabCount(t.id).toLocaleString()}
                </div>
              </button>
            );
          })}
        </section>

        <FlywheelControlsBar
          goldCount={goldCount}
          pseudoConf={pseudoConf}
          pseudoMaxUnc={pseudoMaxUnc}
          unlabeledCount={overview?.unlabeled_samples ?? 0}
          busyAction={busyAction}
          canOpenQueue={mode === 'similar' ? Boolean(clustersData?.clusters.length) : items.length > 0}
          onChangeGoldCount={setGoldCount}
          onChangePseudoConf={setPseudoConf}
          onChangePseudoMaxUnc={setPseudoMaxUnc}
          onFreezeGold={handleFreezeGold}
          onRunPseudo={handleRunPseudo}
          onOpenQueue={handleOpenTopQueue}
        />

        <SimilarSlicePanel
          mining={miningSimilar}
          result={similarResult}
          topK={similarTopK}
          minSim={similarMinSim}
          onChangeTopK={(k) => {
            setSimilarTopK(k);
            if (similarResult?.seed_filename) {
              void handleMineSimilar(similarResult.seed_filename, k, similarMinSim);
            }
          }}
          onChangeMinSim={(s) => {
            setSimilarMinSim(s);
            if (similarResult?.seed_filename) {
              void handleMineSimilar(similarResult.seed_filename, similarTopK, s);
            }
          }}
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

        {mode === 'similar' ? (
          <SimilarClustersView
            data={clustersData}
            loading={loadingClusters}
            simThreshold={clusterSim}
            minClusterSize={clusterMinSize}
            sortBy={clusterSort}
            onChangeSimThreshold={setClusterSim}
            onChangeMinClusterSize={setClusterMinSize}
            onChangeSortBy={setClusterSort}
            onOpenCluster={(cl, fn) =>
              navigate(
                buildSimilarSliceStudioUrl(
                  projectId,
                  cl.seed_filename,
                  0,
                  clusterSim,
                  fn || cl.seed_filename,
                  'similar'
                )
              )
            }
            onInspectSeed={(seed) => {
              setSimilarTopK(0);
              setSimilarMinSim(clusterSim);
              void handleMineSimilar(seed, 0, clusterSim);
            }}
            onTagClusterDagger={handleTagSliceDagger}
            onLoadMore={() => void loadClusters(clustersData?.clusters.length ?? 0, true)}
          />
        ) : (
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
                  Click <strong>Run GPU Audit</strong> above to score errors, active uncertainty,
                  and 256-D embeddings with <span className="font-mono">pilot_mhp_v2.pt</span>.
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
        )}
      </div>
    </MainLayout>
  );
};
