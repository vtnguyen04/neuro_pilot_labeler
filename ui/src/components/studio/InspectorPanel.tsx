import { Car, Layers, Sparkles } from 'lucide-react';
import React, { useState } from 'react';
import {
  AssistModelInfo,
  CanvasSelection,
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
  isAssistRunning: boolean;
  onRunAssist: (withDepth: boolean) => void;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = (props) => {
  const [tab, setTab] = useState<'annotations' | 'driving' | 'assist'>('annotations');

  return (
    <aside className="w-80 shrink-0 border-l border-white/10 bg-[#11151d] flex flex-col overflow-hidden z-30">
      <div className="grid grid-cols-3 border-b border-white/10 text-[13px] font-medium">
        {[
          { id: 'annotations', label: 'Layers', icon: Layers },
          { id: 'driving', label: 'Driving', icon: Car },
          { id: 'assist', label: 'AI Assist', icon: Sparkles },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id as typeof tab)}
            className={`py-2.5 flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
              tab === item.id
                ? 'border-blue-500 text-white bg-white/[0.03]'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <item.icon className="w-3.5 h-3.5" />
            {item.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto studio-scrollbar p-4 space-y-5 text-sm">
        {tab === 'annotations' && <InspectorLayersTab {...props} />}
        {tab === 'driving' && <InspectorDrivingTab {...props} />}
        {tab === 'assist' && <InspectorAssistTab {...props} />}
      </div>
    </aside>
  );
};
