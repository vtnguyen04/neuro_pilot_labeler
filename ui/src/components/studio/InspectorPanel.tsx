import { Car, Layers, Sparkles } from 'lucide-react';
import React, { useState } from 'react';
import {
  AssistModelInfo,
  CanvasSelection,
  FlywheelItem,
  LabelState,
  Project,
  ToolMode,
} from '../../types';
import { ManeuverTemplate } from '../canvas/geometry';
import { InspectorAssistTab } from './InspectorAssistTab';
import { InspectorDrivingTab } from './InspectorDrivingTab';
import { InspectorLayersTab } from './InspectorLayersTab';

interface InspectorPanelProps {
  project: Project;
  mode: ToolMode;
  onChangeMode: (m: ToolMode) => void;
  labelData: LabelState;
  selection: CanvasSelection;
  onSelect: (sel: CanvasSelection) => void;
  onUpdate: (patch: Partial<LabelState>) => void;
  activeClassId: number;
  onChangeClassId: (id: number) => void;
  activeLaneType: string;
  onChangeLaneType: (t: string) => void;
  activeLaneStyle: string;
  onChangeLaneStyle: (s: string) => void;
  activePolygonIdx: number;
  onChangePolygonIdx: (idx: number) => void;
  numWaypoints: number;
  onChangeNumWaypoints: (n: number) => void;
  onFitHandles: () => void;
  onReloadFrame: () => void;
  onSpawnTemplate: (t: ManeuverTemplate) => void;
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

export const InspectorPanel: React.FC<InspectorPanelProps> = (props) => {
  const [tab, setTab] = useState<'annotations' | 'driving' | 'assist'>('annotations');

  return (
    <aside className="w-[300px] shrink-0 border-l border-white/[0.08] bg-[#14161a] flex flex-col overflow-hidden z-30">
      <div className="p-2 border-b border-white/[0.08] bg-[#101114]/60">
        <div className="grid grid-cols-3 p-0.5 rounded-lg bg-[#0a0b0d] border border-white/[0.08] text-[13px] font-medium">
          {(
            [
              { id: 'annotations', label: 'Layers', icon: Layers },
              { id: 'driving', label: 'Driving', icon: Car },
              { id: 'assist', label: 'Assist', icon: Sparkles },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`py-1.5 rounded-md flex items-center justify-center gap-1.5 transition-colors ${
                tab === item.id
                  ? 'bg-[#232730] text-zinc-100 shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <item.icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto studio-scrollbar p-3.5 space-y-5 text-[13px]">
        {tab === 'annotations' && <InspectorLayersTab {...props} />}
        {tab === 'driving' && <InspectorDrivingTab {...props} />}
        {tab === 'assist' && <InspectorAssistTab {...props} />}
      </div>
    </aside>
  );
};
