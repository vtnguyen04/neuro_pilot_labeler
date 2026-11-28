import { Lock, Radar, ShieldAlert, Sparkles, X } from 'lucide-react';
import React from 'react';
import { AssistModelInfo, FlywheelItem } from '../../types';

interface InspectorAssistTabProps {
  assistModels: AssistModelInfo[];
  selectedAssistModels: string[];
  onToggleAssistModel: (id: string) => void;
  assistConf: number;
  onChangeAssistConf: (v: number) => void;
  assistIncludeBBoxes: boolean;
  onToggleAssistBBoxes: () => void;
  assistIncludeWaypoints: boolean;
  onToggleAssistWaypoints: () => void;
  assistReplace: boolean;
  onToggleAssistReplace: () => void;
  customAssistCkpt: string;
  onChangeCustomAssistCkpt: (path: string) => void;
  activeCommandName: string;
  isAssistRunning: boolean;
  onRunAssist: (withDepth: boolean) => void;
  frameFlywheel: FlywheelItem | null;
  onToggleDagger: () => void;
  onToggleGoldVal: () => void;
  onMineSimilar: () => void;
}

function basenameOf(p?: string | null): string {
  if (!p) return '';
  const parts = p.split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

export const InspectorAssistTab: React.FC<InspectorAssistTabProps> = ({
  assistModels,
  selectedAssistModels,
  onToggleAssistModel,
  assistConf,
  onChangeAssistConf,
  assistIncludeBBoxes,
  onToggleAssistBBoxes,
  assistIncludeWaypoints,
  onToggleAssistWaypoints,
  assistReplace,
  onToggleAssistReplace,
  customAssistCkpt,
  onChangeCustomAssistCkpt,
  activeCommandName,
  isAssistRunning,
  onRunAssist,
  frameFlywheel,
  onToggleDagger,
  onToggleGoldVal,
  onMineSimilar,
}) => {
  const customActive = customAssistCkpt.trim().length > 0;
  const readyNonDepth = assistModels.filter(
    (m) => m.available && m.mode !== 'depth' && selectedAssistModels.includes(m.id)
  );
  const depthReady = assistModels.some((m) => m.id === 'scene3d' && m.available);
  const canRun =
    !isAssistRunning &&
    (assistIncludeBBoxes || assistIncludeWaypoints) &&
    (customActive || readyNonDepth.length > 0);

  return (
    <section className="space-y-4">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[13px] font-semibold text-zinc-400 uppercase tracking-wider shrink-0">
            Auto-Label
          </h3>
          <span
            title="Active driving command sent to command-conditioned models"
            className="px-2 py-0.5 rounded bg-blue-500/15 border border-blue-500/30 text-blue-300 font-mono text-[13px] whitespace-nowrap"
          >
            {activeCommandName}
          </span>
        </div>
        <p className="text-[13px] text-zinc-400 leading-relaxed">
          Predict bounding boxes and ego trajectory waypoints using local checkpoints.
        </p>
      </div>

      {/* Data Engine Flywheel Frame Controls (Above the fold!) */}
      <div className="p-2.5 rounded-lg bg-[#101114] border border-white/[0.08] space-y-2">
        <div className="flex items-center justify-between text-[13px]">
          <span className="font-semibold text-zinc-400 uppercase tracking-wider">Data Engine</span>
          <span className="font-mono num text-blue-300">
            {(frameFlywheel?.sample_weight ?? 1.0).toFixed(1)}× wt
          </span>
        </div>

        {frameFlywheel && (frameFlywheel.error_score > 0 || frameFlywheel.uncertainty_score > 0) && (
          <div className="grid grid-cols-2 gap-1.5 text-[13px] font-mono num">
            <div className="px-2 py-1 rounded bg-[#14161a] border border-white/[0.07] flex justify-between">
              <span className="text-zinc-400">Err</span>
              <span className="text-rose-300">{frameFlywheel.error_score.toFixed(2)}</span>
            </div>
            <div className="px-2 py-1 rounded bg-[#14161a] border border-white/[0.07] flex justify-between">
              <span className="text-zinc-400">Unc</span>
              <span className="text-amber-300">{frameFlywheel.uncertainty_score.toFixed(2)}</span>
            </div>
          </div>
        )}

        {frameFlywheel && frameFlywheel.error_flags.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {frameFlywheel.error_flags.slice(0, 3).map((flag) => (
              <span
                key={flag}
                className="px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/[0.08] font-mono text-[13px] text-zinc-300"
              >
                {flag}
              </span>
            ))}
          </div>
        )}

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onToggleDagger}
            className={`py-1 px-2 rounded-md border text-[13px] flex items-center justify-center gap-1.5 transition-colors ${
              frameFlywheel?.is_dagger
                ? 'border-orange-500/60 bg-orange-500/20 text-orange-200 font-medium'
                : 'border-white/[0.09] bg-[#1b1e24] text-zinc-300 hover:border-white/[0.18]'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5 text-orange-400 shrink-0" />
            <span>DAgger</span>
          </button>
          <button
            type="button"
            onClick={onToggleGoldVal}
            className={`py-1 px-2 rounded-md border text-[13px] flex items-center justify-center gap-1.5 transition-colors ${
              frameFlywheel?.is_gold_val
                ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200 font-medium'
                : 'border-white/[0.09] bg-[#1b1e24] text-zinc-300 hover:border-white/[0.18]'
            }`}
          >
            <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Gold Val</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onMineSimilar}
          className="w-full btn-secondary py-1 flex items-center justify-center gap-1.5"
        >
          <Radar className="w-3.5 h-3.5 text-blue-400" />
          <span>Mine Similar Failures</span>
        </button>
      </div>

      {/* Output Targets */}
      <div className="p-2.5 rounded-lg bg-[#101114] border border-white/[0.08] space-y-2">
        <div className="text-[13px] font-medium text-zinc-400">Draft Outputs</div>
        <div className="grid grid-cols-2 gap-1.5">
          <label className="flex items-center gap-2 px-2 py-1.5 rounded bg-[#1b1e24] border border-white/[0.07] cursor-pointer text-[13px] text-zinc-200">
            <input
              type="checkbox"
              checked={assistIncludeBBoxes}
              onChange={(e) => {
                onToggleAssistBBoxes();
                e.currentTarget.blur();
              }}
              className="accent-blue-500"
            />
            <span>BBoxes</span>
          </label>
          <label className="flex items-center gap-2 px-2 py-1.5 rounded bg-[#1b1e24] border border-white/[0.07] cursor-pointer text-[13px] text-zinc-200">
            <input
              type="checkbox"
              checked={assistIncludeWaypoints}
              onChange={(e) => {
                onToggleAssistWaypoints();
                e.currentTarget.blur();
              }}
              className="accent-emerald-500"
            />
            <span>Waypoints</span>
          </label>
        </div>
        <label className="flex items-center gap-2 px-2 py-1 rounded text-[13px] text-zinc-300 cursor-pointer hover:text-zinc-100">
          <input
            type="checkbox"
            checked={assistReplace}
            onChange={(e) => {
              onToggleAssistReplace();
              e.currentTarget.blur();
            }}
            className="accent-blue-500"
          />
          <span>Replace existing boxes on run</span>
        </label>
      </div>

      {/* Model Catalog */}
      <div className={`space-y-1.5 ${customActive ? 'opacity-50' : ''}`}>
        <div className="flex items-center justify-between text-[13px]">
          <span className="font-medium text-zinc-400">Configured Models</span>
          {customActive && <span className="text-amber-300">Custom .pt active</span>}
        </div>
        {assistModels.map((m) => {
          const checked = m.available && selectedAssistModels.includes(m.id);
          const ckptName = basenameOf(m.checkpoint);
          return (
            <label
              key={m.id}
              className={`p-2.5 rounded-lg border flex items-start gap-2.5 text-[13px] transition-colors ${
                m.available
                  ? checked
                    ? 'border-blue-500/40 bg-[#1b1e24] cursor-pointer'
                    : 'border-white/[0.09] bg-[#1b1e24] cursor-pointer hover:border-white/[0.18]'
                  : 'border-white/[0.05] bg-[#101114] opacity-55 cursor-not-allowed'
              }`}
            >
              <input
                type="checkbox"
                disabled={!m.available || customActive}
                checked={checked}
                onChange={(e) => {
                  onToggleAssistModel(m.id);
                  e.currentTarget.blur();
                }}
                className="mt-1 accent-blue-500"
              />
              <div className="flex-1 min-w-0">
                <div className="font-medium text-zinc-200 truncate">{m.name}</div>
                <div className="flex items-center gap-1.5 text-[13px] text-zinc-400 truncate">
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      m.available ? 'bg-emerald-400' : 'bg-zinc-600'
                    }`}
                  />
                  <span className="truncate font-mono">
                    {m.available ? ckptName || 'Ready' : m.reason}
                  </span>
                </div>
              </div>
            </label>
          );
        })}
      </div>

      {/* Custom Checkpoint Path Override */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[13px] text-zinc-400">
          <span>Custom Checkpoint (.pt)</span>
          {customActive && (
            <button
              type="button"
              onClick={() => onChangeCustomAssistCkpt('')}
              className="text-zinc-400 hover:text-zinc-100 flex items-center gap-0.5"
              title="Clear custom checkpoint"
            >
              <X className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
        </div>
        <input
          type="text"
          value={customAssistCkpt}
          onChange={(e) => onChangeCustomAssistCkpt(e.target.value)}
          placeholder="Optional: /path/to/model.pt"
          className="w-full px-2.5 py-1.5 rounded-lg bg-[#101114] border border-white/[0.1] text-[13px] font-mono text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500/60"
        />
      </div>

      {/* Confidence Threshold */}
      <div className="space-y-1.5">
        <div className="flex justify-between text-[13px] text-zinc-400">
          <span>Confidence Threshold</span>
          <span className="font-mono num text-zinc-200">{assistConf.toFixed(2)}</span>
        </div>
        <input
          type="range"
          min={0.1}
          max={0.9}
          step={0.05}
          value={assistConf}
          onChange={(e) => {
            onChangeAssistConf(parseFloat(e.target.value));
            e.currentTarget.blur();
          }}
          className="w-full accent-blue-500 cursor-pointer"
        />
      </div>

      {/* Actions */}
      <div className="grid grid-cols-1 gap-2">
        <button
          type="button"
          disabled={!canRun}
          onClick={() => onRunAssist(false)}
          className="w-full btn-primary py-2 flex items-center justify-center gap-1.5"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{isAssistRunning ? 'Running Inference...' : 'Run AI Auto-Label'}</span>
        </button>
        <button
          type="button"
          disabled={isAssistRunning || !depthReady}
          onClick={() => onRunAssist(true)}
          className="w-full btn-secondary py-2"
        >
          Generate Depth Overlay
        </button>
      </div>
    </section>
  );
};
