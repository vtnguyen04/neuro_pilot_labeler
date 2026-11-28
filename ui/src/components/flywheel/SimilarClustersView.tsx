import { ArrowUpRight, Radar, ShieldAlert } from 'lucide-react';
import React from 'react';
import { SimilarCluster, SimilarClustersResponse } from '../../types';
import { SampleMiniPreview } from '../dataset/SampleMiniPreview';
import { FlywheelFlagChips } from './FlywheelBadges';

interface SimilarClustersViewProps {
  data: SimilarClustersResponse | null;
  loading: boolean;
  simThreshold: number;
  minClusterSize: number;
  sortBy: 'inconsistency' | 'size';
  onChangeSimThreshold: (v: number) => void;
  onChangeMinClusterSize: (v: number) => void;
  onChangeSortBy: (v: 'inconsistency' | 'size') => void;
  onOpenCluster: (cluster: SimilarCluster, filename?: string) => void;
  onInspectSeed: (seedFilename: string) => void;
  onTagClusterDagger: (filenames: string[]) => void;
  onLoadMore: () => void;
}

export const SimilarClustersView: React.FC<SimilarClustersViewProps> = ({
  data,
  loading,
  simThreshold,
  minClusterSize,
  sortBy,
  onChangeSimThreshold,
  onChangeMinClusterSize,
  onChangeSortBy,
  onOpenCluster,
  onInspectSeed,
  onTagClusterDagger,
  onLoadMore,
}) => (
  <section className="space-y-3">
    <div className="studio-card p-3 flex flex-wrap items-center justify-between gap-3 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-zinc-300 font-medium">Scene Similarity:</span>
        <select
          value={simThreshold}
          onChange={(e) => onChangeSimThreshold(parseFloat(e.target.value))}
          aria-label="Cluster similarity threshold"
          className="studio-input py-1 text-[13px]"
        >
          <option value={0.8}>Sim ≥ 80%</option>
          <option value={0.85}>Sim ≥ 85%</option>
          <option value={0.9}>Sim ≥ 90%</option>
          <option value={0.93}>Sim ≥ 93%</option>
        </select>

        <select
          value={minClusterSize}
          onChange={(e) => onChangeMinClusterSize(parseInt(e.target.value, 10))}
          aria-label="Minimum cluster size"
          className="studio-input py-1 text-[13px]"
        >
          <option value={2}>≥ 2 frames</option>
          <option value={3}>≥ 3 frames</option>
          <option value={5}>≥ 5 frames</option>
          <option value={10}>≥ 10 frames</option>
        </select>

        <select
          value={sortBy}
          onChange={(e) => onChangeSortBy(e.target.value as 'inconsistency' | 'size')}
          aria-label="Cluster sort order"
          className="studio-input py-1 text-[13px]"
        >
          <option value="inconsistency">Most Inconsistent First</option>
          <option value="size">Largest Clusters First</option>
        </select>
      </div>

      <span className="font-mono num text-zinc-400">
        {loading
          ? 'Clustering embeddings...'
          : data
            ? `${data.total_clusters} clusters · ${data.inconsistent_clusters} inconsistent · ${data.clustered_frames.toLocaleString()} frames`
            : 'No clusters loaded'}
      </span>
    </div>

    {loading && !data ? (
      <div className="py-16 text-center text-[13px] text-zinc-400">
        Grouping visually identical scenes &amp; auditing label consistency...
      </div>
    ) : !data || data.clusters.length === 0 ? (
      <div className="py-16 rounded-xl border border-dashed border-white/[0.1] bg-[#14161a]/40 text-center space-y-2 px-6">
        <p className="text-[15px] font-medium text-zinc-200">No visual scene clusters found</p>
        <p className="text-[13px] text-zinc-400">
          Run <strong>Run GPU Audit</strong> first or lower the similarity threshold (e.g. ≥ 80%).
        </p>
      </div>
    ) : (
      <div className="space-y-3">
        {data.clusters.map((cl) => {
          const highInc = cl.inconsistency_score >= 0.45;
          const midInc = cl.inconsistency_score >= 0.25 && !highInc;
          return (
            <div
              key={cl.seed_filename}
              className="rounded-xl bg-[#14161a] border border-white/[0.08] p-3.5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-[13px]">
                  <span className="font-mono font-semibold text-zinc-100">
                    Cluster #{cl.cluster_id}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[#101114] border border-white/[0.09] font-mono num text-zinc-200">
                    {cl.size} frames · avg {(cl.avg_similarity * 100).toFixed(0)}%
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded font-mono num border ${
                      highInc
                        ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                        : midInc
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                          : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    }`}
                  >
                    {cl.inconsistency_score >= 0.25
                      ? `Inconsistent ${cl.inconsistency_score.toFixed(2)}`
                      : `Consistent ${cl.inconsistency_score.toFixed(2)}`}
                  </span>
                  <FlywheelFlagChips flags={cl.flags} max={3} />
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onInspectSeed(cl.seed_filename)}
                    className="btn-secondary py-1"
                  >
                    <Radar className="w-3.5 h-3.5 text-blue-400" />
                    Inspect All
                  </button>
                  <button
                    type="button"
                    onClick={() => onTagClusterDagger(cl.filenames)}
                    className="btn-secondary py-1 text-orange-200 border-orange-500/35"
                  >
                    <ShieldAlert className="w-3.5 h-3.5 text-orange-400" />
                    DAgger ({cl.size})
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenCluster(cl, cl.seed_filename)}
                    className="btn-primary py-1"
                  >
                    Open Cluster in Studio ({cl.size})
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                {cl.preview_items.map((item, idx) => (
                  <div
                    key={item.filename}
                    onClick={() => onOpenCluster(cl, item.filename)}
                    className={`rounded-lg overflow-hidden bg-[#101114] border cursor-pointer transition-colors group ${
                      idx === 0
                        ? 'border-blue-500/60'
                        : 'border-white/[0.08] hover:border-blue-500/50'
                    }`}
                  >
                    <div className="relative aspect-[4/3] bg-[#0a0b0d] flex items-center justify-center overflow-hidden">
                      <SampleMiniPreview sample={item} maxDim={240} />
                      <span
                        className={`absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded font-mono num text-[13px] pointer-events-none ${
                          idx === 0
                            ? 'bg-blue-600/90 text-white font-medium'
                            : 'bg-black/80 text-blue-300'
                        }`}
                      >
                        {idx === 0 ? 'Seed' : `${(item.similarity * 100).toFixed(0)}%`}
                      </span>
                    </div>
                    <div className="px-2 py-1 text-[13px] font-mono text-zinc-400 truncate">
                      {item.filename}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
        {data.clusters.length < data.total_clusters && (
          <div className="flex justify-center pt-2">
            <button
              type="button"
              disabled={loading}
              onClick={onLoadMore}
              className="btn-secondary px-5 py-2"
            >
              {loading
                ? 'Loading more clusters...'
                : `Load More Clusters (${data.clusters.length} / ${data.total_clusters})`}
            </button>
          </div>
        )}
      </div>
    )}
  </section>
);
