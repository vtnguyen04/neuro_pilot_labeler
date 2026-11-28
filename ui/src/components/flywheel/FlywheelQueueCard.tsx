import React, { useMemo } from 'react';
import { FlywheelItem } from '../../types';
import { PredPreviewOverlay, SampleMiniPreview } from '../dataset/SampleMiniPreview';
import { FlywheelFlagChips, FlywheelScoreBadges } from './FlywheelBadges';

interface FlywheelQueueCardProps {
  item: FlywheelItem;
  showPredOverlay: boolean;
  onEdit: (filename: string) => void;
  onToggleFlag: (item: FlywheelItem, field: 'is_dagger' | 'is_gold_val') => void;
  onMineSimilar: (filename: string) => void;
}

export const FlywheelQueueCard: React.FC<FlywheelQueueCardProps> = ({
  item,
  showPredOverlay,
  onEdit,
  onToggleFlag,
  onMineSimilar,
}) => {
  const predWps = item.pred_summary?.pred_waypoints;
  const predBoxes = item.pred_summary?.pred_bboxes;
  const predOverlay = useMemo<PredPreviewOverlay | null>(
    () => (showPredOverlay && (predWps || predBoxes) ? { waypoints: predWps, bboxes: predBoxes } : null),
    [showPredOverlay, predWps, predBoxes]
  );

  return (
    <div className="rounded-xl overflow-hidden bg-[#14161a] border border-white/[0.08] hover:border-white/[0.18] flex flex-col transition-colors group">
      <div
        onClick={() => onEdit(item.filename)}
        className="relative aspect-[4/3] bg-[#0a0b0d] cursor-pointer overflow-hidden flex items-center justify-center"
      >
        <SampleMiniPreview sample={item} predOverlay={predOverlay} />
        <div className="absolute top-2 left-2 pointer-events-none">
          <FlywheelScoreBadges
            errorScore={item.error_score}
            uncertaintyScore={item.uncertainty_score}
            sampleWeight={item.sample_weight}
          />
        </div>
      </div>

      <div className="p-2.5 space-y-2 flex-1 flex flex-col justify-between bg-[#101114] border-t border-white/[0.07]">
        <div className="space-y-1.5">
          <p className="text-[13px] font-mono text-zinc-200 truncate" title={item.filename}>
            {item.filename}
          </p>
          <FlywheelFlagChips flags={item.error_flags} max={3} />
        </div>

        <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-white/[0.06]">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onToggleFlag(item, 'is_dagger')}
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
              onClick={() => onToggleFlag(item, 'is_gold_val')}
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
              onClick={() => onMineSimilar(item.filename)}
              className="px-2 py-0.5 rounded text-[13px] border border-white/[0.08] bg-[#1b1e24] text-zinc-300 hover:border-blue-500/50 hover:text-blue-200"
              title="Find visually similar failure frames (256-D embedding)"
            >
              Similar
            </button>
            <button
              type="button"
              onClick={() => onEdit(item.filename)}
              className="px-2 py-0.5 rounded text-[13px] bg-blue-600 hover:bg-blue-500 text-white font-medium"
            >
              Edit
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
