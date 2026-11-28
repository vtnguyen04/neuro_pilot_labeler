import { Radar, ShieldAlert, X } from 'lucide-react';
import React from 'react';
import { SimilarSearchResponse } from '../../types';
import { SampleMiniPreview } from '../dataset/SampleMiniPreview';

interface SimilarSlicePanelProps {
  mining: boolean;
  result: SimilarSearchResponse | null;
  onTagSliceDagger: () => void;
  onOpenSample: (filename: string) => void;
  onClose: () => void;
}

export const SimilarSlicePanel: React.FC<SimilarSlicePanelProps> = ({
  mining,
  result,
  onTagSliceDagger,
  onOpenSample,
  onClose,
}) => {
  if (!mining && !result) return null;

  return (
    <section className="studio-card p-4 space-y-3 border-blue-500/35">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[14px] font-semibold text-zinc-100">
          <Radar className="w-4 h-4 text-blue-400" />
          <span>Failure-Slice Similarity Miner (256-D FastViT Embeddings)</span>
          {result && (
            <span className="text-[13px] font-mono font-normal text-zinc-400">
              · searched {result.total_indexed.toLocaleString()} frames
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {result && result.matches.length > 0 && (
            <button
              type="button"
              onClick={onTagSliceDagger}
              className="btn-secondary py-1 text-orange-200 border-orange-500/35"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-orange-400" />
              Tag Slice as DAgger (2.5×)
            </button>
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
          Mining nearest visual neighbors in 256-D embedding space...
        </div>
      ) : result && result.matches.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
          {result.matches.map((m) => (
            <div
              key={m.filename}
              onClick={() => onOpenSample(m.filename)}
              className="rounded-lg overflow-hidden bg-[#101114] border border-white/[0.09] hover:border-blue-500/60 cursor-pointer transition-colors group"
            >
              <div className="relative aspect-[4/3] bg-[#0a0b0d] flex items-center justify-center overflow-hidden">
                <SampleMiniPreview sample={m} maxDim={240} />
                <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/80 text-blue-300 font-mono num text-[13px] pointer-events-none">
                  {(m.similarity * 100).toFixed(0)}%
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
          ))}
        </div>
      ) : (
        <div className="py-6 text-center text-[13px] text-zinc-400">
          Run a GPU Audit first to populate 256-D visual embeddings across the dataset.
        </div>
      )}
    </section>
  );
};
