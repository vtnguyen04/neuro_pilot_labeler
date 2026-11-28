import { ArrowUpRight, Radar, ShieldAlert, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { SimilarMatch, SimilarSearchResponse } from '../../types';
import { SampleMiniPreview } from '../dataset/SampleMiniPreview';

interface SimilarSlicePanelProps {
  mining: boolean;
  result: SimilarSearchResponse | null;
  topK: number;
  minSim: number;
  onChangeTopK: (k: number) => void;
  onChangeMinSim: (s: number) => void;
  onOpenSlice: (filename?: string) => void;
  onTagSliceDagger: (filenames: string[]) => void;
  onClose: () => void;
}

const DISPLAY_PAGE = 60;

export const SimilarSlicePanel: React.FC<SimilarSlicePanelProps> = ({
  mining,
  result,
  topK,
  minSim,
  onChangeTopK,
  onChangeMinSim,
  onOpenSlice,
  onTagSliceDagger,
  onClose,
}) => {
  const [visibleCount, setVisibleCount] = useState(DISPLAY_PAGE);

  const sliceItems = useMemo<SimilarMatch[]>(() => {
    if (!result) return [];
    const filtered = result.matches.filter((m) => m.similarity >= minSim);
    if (result.seed) return [result.seed, ...filtered];
    return filtered;
  }, [result, minSim]);

  useEffect(() => {
    setVisibleCount(DISPLAY_PAGE);
  }, [result?.seed_filename, topK, minSim]);

  if (!mining && !result) return null;

  const shownItems = sliceItems.slice(0, visibleCount);
  const remaining = Math.max(0, sliceItems.length - shownItems.length);

  return (
    <section className="studio-card p-4 space-y-3 border-blue-500/35">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[14px] font-semibold text-zinc-100 flex-wrap">
          <Radar className="w-4 h-4 text-blue-400 shrink-0" />
          <span>Failure-Slice Similarity Miner</span>
          {result && (
            <span className="text-[13px] font-mono font-normal text-zinc-400">
              · {sliceItems.length.toLocaleString()} frames in slice (searched{' '}
              {result.total_indexed.toLocaleString()})
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={topK}
            onChange={(e) => onChangeTopK(parseInt(e.target.value, 10))}
            aria-label="Similar slice max frames"
            className="studio-input py-1 text-[13px]"
          >
            <option value={0}>All matching</option>
            <option value={50}>Top 50</option>
            <option value={100}>Top 100</option>
            <option value={200}>Top 200</option>
            <option value={500}>Top 500</option>
          </select>
          <select
            value={minSim}
            onChange={(e) => onChangeMinSim(parseFloat(e.target.value))}
            aria-label="Minimum visual similarity"
            className="studio-input py-1 text-[13px]"
          >
            <option value={0.7}>Sim ≥ 70%</option>
            <option value={0.75}>Sim ≥ 75%</option>
            <option value={0.8}>Sim ≥ 80%</option>
            <option value={0.85}>Sim ≥ 85%</option>
            <option value={0.9}>Sim ≥ 90%</option>
            <option value={0}>All frames (≥ 0%)</option>
          </select>
          {sliceItems.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => onTagSliceDagger(sliceItems.map((m) => m.filename))}
                className="btn-secondary py-1 text-orange-200 border-orange-500/35"
              >
                <ShieldAlert className="w-3.5 h-3.5 text-orange-400" />
                Tag DAgger ({sliceItems.length})
              </button>
              <button
                type="button"
                onClick={() => onOpenSlice(sliceItems[0]?.filename)}
                className="btn-primary py-1"
              >
                Open Slice in Studio ({sliceItems.length})
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-zinc-400 hover:text-zinc-100"
            aria-label="Close similarity panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {mining ? (
        <div className="py-8 text-center text-[13px] text-zinc-400">
          Mining all visual neighbors in 256-D embedding space...
        </div>
      ) : shownItems.length > 0 ? (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 max-h-[460px] overflow-y-auto studio-scrollbar pr-1">
            {shownItems.map((m, idx) => {
              const isSeed = idx === 0 && result?.seed_filename === m.filename;
              return (
                <div
                  key={m.filename}
                  onClick={() => onOpenSlice(m.filename)}
                  className={`rounded-lg overflow-hidden bg-[#101114] border cursor-pointer transition-colors group ${
                    isSeed
                      ? 'border-blue-500/70 ring-1 ring-blue-500/30'
                      : 'border-white/[0.09] hover:border-blue-500/60'
                  }`}
                >
                  <div className="relative aspect-[4/3] bg-[#0a0b0d] flex items-center justify-center overflow-hidden">
                    <SampleMiniPreview sample={m} maxDim={240} />
                    <span
                      className={`absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded font-mono num text-[13px] pointer-events-none ${
                        isSeed
                          ? 'bg-blue-600/90 text-white font-medium'
                          : 'bg-black/80 text-blue-300'
                      }`}
                    >
                      {isSeed ? 'Seed' : `${(m.similarity * 100).toFixed(0)}%`}
                    </span>
                    {!m.is_labeled && (
                      <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-200 text-[13px] pointer-events-none">
                        Raw
                      </span>
                    )}
                  </div>
                  <div className="px-2 py-1 text-[13px] font-mono text-zinc-400 truncate">
                    {m.filename}
                  </div>
                </div>
              );
            })}
          </div>
          {remaining > 0 && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleCount((v) => v + DISPLAY_PAGE)}
                className="btn-secondary py-1 px-4"
              >
                Show {Math.min(DISPLAY_PAGE, remaining)} more ({remaining} remaining in preview —
                Studio opens all {sliceItems.length})
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="py-6 text-center text-[13px] text-zinc-400">
          No frames match this similarity threshold. Lower Min Sim or run a GPU Audit first.
        </div>
      )}
    </section>
  );
};
