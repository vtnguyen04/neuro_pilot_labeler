import { Sparkles, X } from 'lucide-react';
import React from 'react';
import { AssistModelInfo } from '../../types';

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
