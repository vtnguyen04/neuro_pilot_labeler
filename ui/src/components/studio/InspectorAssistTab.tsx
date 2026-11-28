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
}) => {
  const readyNonDepth = assistModels.filter(
    (m) => m.available && selectedAssistModels.includes(m.id)
  );
  const depthReady = assistModels.some((m) => m.id === 'scene3d' && m.available);

  return (
    <section className="space-y-4">
      <div>
        <h3 className="text-[13px] font-semibold text-zinc-400 uppercase tracking-wider">
          NeuroPilot Pre-Labeling
        </h3>
        <p className="text-[13px] text-zinc-400 mt-1 leading-relaxed">
          Run local checkpoints to draft objects, lanes, CIPO distance, or monocular depth.
        </p>
      </div>

      <div className="space-y-1.5">
        {assistModels.map((m) => {
          const checked = m.available && selectedAssistModels.includes(m.id);
          return (
            <label
              key={m.id}
              className={`p-2.5 rounded-lg border flex items-start gap-2.5 text-[13px] transition-colors ${
                m.available
                  ? 'border-white/[0.09] bg-[#1b1e24] cursor-pointer hover:border-white/[0.18]'
                  : 'border-white/[0.05] bg-[#101114] opacity-55 cursor-not-allowed'
              }`}
            >
              <input
                type="checkbox"
                disabled={!m.available}
                checked={checked}
                onChange={(e) => {
                  onToggleAssistModel(m.id);
                  e.currentTarget.blur();
                }}
                className="mt-1 accent-blue-500"
              />
              <div className="flex-1 min-w-0">
                <div className="font-medium text-zinc-200">{m.name}</div>
                <div className="text-[13px] text-zinc-400">
                  {m.available ? 'Ready' : m.reason}
                </div>
              </div>
            </label>
          );
        })}
      </div>

      <div className="space-y-1.5">
        <div className="flex justify-between text-[13px] text-zinc-400">
          <span>Confidence Threshold</span>
          <span className="font-mono num text-zinc-200">{assistConf.toFixed(2)}</span>
        </div>
        <input
          type="range"
          min={0.15}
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

      <div className="grid grid-cols-1 gap-2">
        <button
          type="button"
          disabled={isAssistRunning || readyNonDepth.length === 0}
          onClick={() => onRunAssist(false)}
          className="w-full btn-primary py-2"
        >
          {isAssistRunning ? 'Running Inference...' : 'Run Selected Auto-Labelers'}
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
