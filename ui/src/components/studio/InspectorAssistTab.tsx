import React from 'react';
import { AssistModelInfo } from '../../types';

interface InspectorAssistTabProps {
  assistModels: AssistModelInfo[];
  selectedAssistModels: string[];
  onToggleAssistModel: (id: string) => void;
  assistConf: number;
  onChangeAssistConf: (v: number) => void;
  isAssistRunning: boolean;
  onRunAssist: (withDepth: boolean) => void;
}

export const InspectorAssistTab: React.FC<InspectorAssistTabProps> = ({
  assistModels,
  selectedAssistModels,
  onToggleAssistModel,
  assistConf,
  onChangeAssistConf,
  isAssistRunning,
  onRunAssist,
}) => (
  <section className="space-y-4">
    <div>
      <h3 className="text-[13px] font-semibold text-slate-400 uppercase tracking-wide">
        NeuroPilot Zoo Pre-Labeling
      </h3>
      <p className="text-[13px] text-slate-400 mt-1">
        Run local `.pt` checkpoints to pre-populate objects, lanes, CIPO, and depth overlay.
      </p>
    </div>

    <div className="space-y-2">
      {assistModels.map((m) => {
        const checked = selectedAssistModels.includes(m.id);
        return (
          <label
            key={m.id}
            className={`p-2.5 rounded-lg border flex items-start gap-2.5 text-[13px] ${
              m.available
                ? 'border-white/10 bg-[#171c27] cursor-pointer hover:border-blue-500/40'
                : 'border-white/5 bg-[#11151d] opacity-60 cursor-not-allowed'
            }`}
          >
            <input
              type="checkbox"
              disabled={!m.available}
              checked={checked}
              onChange={() => onToggleAssistModel(m.id)}
              className="mt-1 accent-blue-500"
            />
            <div className="flex-1 min-w-0">
              <div className="font-medium text-slate-200">{m.name}</div>
              <div className="text-[13px] text-slate-400">
                {m.available ? 'Ready (.pt loaded)' : m.reason}
              </div>
            </div>
          </label>
        );
      })}
    </div>

    <div className="space-y-1">
      <div className="flex justify-between text-[13px] text-slate-400">
        <span>Detection Confidence</span>
        <span className="font-mono text-slate-200">{assistConf.toFixed(2)}</span>
      </div>
      <input
        type="range"
        min={0.15}
        max={0.9}
        step={0.05}
        value={assistConf}
        onChange={(e) => onChangeAssistConf(parseFloat(e.target.value))}
        className="w-full accent-blue-500"
      />
    </div>

    <div className="grid grid-cols-1 gap-2">
      <button
        type="button"
        disabled={isAssistRunning || selectedAssistModels.length === 0}
        onClick={() => onRunAssist(false)}
        className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[13px] font-semibold disabled:opacity-40"
      >
        {isAssistRunning ? 'Running Inference...' : 'Run Selected Auto-Labelers'}
      </button>
      <button
        type="button"
        disabled={isAssistRunning}
        onClick={() => onRunAssist(true)}
        className="w-full py-2 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 text-[13px] font-medium disabled:opacity-40"
      >
        Generate Scene3D Depth Overlay
      </button>
    </div>
  </section>
);
