import {
  Box,
  Eye,
  EyeOff,
  GitBranch,
  Hexagon,
  MousePointer2,
  Route,
  Settings,
} from 'lucide-react';
import React from 'react';
import { LayerVisibility, ProjectMode, ToolMode } from '../../types';

interface ModeDockProps {
  mode: ToolMode;
  enabledModes: ProjectMode[];
  onChangeMode: (mode: ToolMode) => void;
  visibility: LayerVisibility;
  onToggleLayer: (key: keyof LayerVisibility) => void;
  hasDepthOverlay: boolean;
  depthOpacity: number;
  onChangeDepthOpacity: (val: number) => void;
  onOpenSchema: () => void;
}

const TOOL_ITEMS: {
  id: ToolMode;
  reqMode?: ProjectMode;
  label: string;
  shortcut: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'select', label: 'Select', shortcut: 'V', icon: MousePointer2 },
  { id: 'bbox', reqMode: 'bbox', label: 'Box', shortcut: 'B', icon: Box },
  { id: 'lane', reqMode: 'lane', label: 'Lane', shortcut: 'L', icon: GitBranch },
  { id: 'polygon', reqMode: 'polygon', label: 'Area', shortcut: 'G', icon: Hexagon },
  { id: 'trajectory', reqMode: 'trajectory', label: 'Path', shortcut: 'T', icon: Route },
];

export const ModeDock: React.FC<ModeDockProps> = ({
  mode,
  enabledModes,
  onChangeMode,
  visibility,
  onToggleLayer,
  hasDepthOverlay,
  depthOpacity,
  onChangeDepthOpacity,
  onOpenSchema,
}) => {
  const visibleTools = TOOL_ITEMS.filter(
    (t) => !t.reqMode || enabledModes.length === 0 || enabledModes.includes(t.reqMode)
  );

  const layerToggles: { key: keyof LayerVisibility; label: string; color: string }[] = [
    { key: 'bboxes', label: 'Box', color: 'bg-blue-500' },
    { key: 'lanes', label: 'Lane', color: 'bg-sky-400' },
    { key: 'polygons', label: 'Area', color: 'bg-cyan-400' },
    { key: 'trajectory', label: 'Path', color: 'bg-emerald-500' },
  ];

  return (
    <aside className="w-20 shrink-0 border-r border-white/10 bg-[#11151d] flex flex-col items-center py-3 justify-between z-30">
      <div className="flex flex-col items-center gap-1.5 w-full px-1.5">
        {visibleTools.map((tool) => {
          const active = mode === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => onChangeMode(tool.id)}
              title={`${tool.label} (${tool.shortcut})`}
              className={`w-full py-2 rounded-lg flex flex-col items-center gap-1 transition-colors ${
                active
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-400 hover:bg-white/5 hover:text-slate-100'
              }`}
            >
              <tool.icon className="w-4 h-4" />
              <span className="text-[13px] font-medium leading-none">{tool.label}</span>
            </button>
          );
        })}

        <div className="w-10 h-px bg-white/10 my-2" />

        <span className="text-[13px] font-medium text-slate-400">Layers</span>
        {layerToggles.map((item) => {
          const on = visibility[item.key];
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onToggleLayer(item.key)}
              title={`Toggle ${item.label} layer`}
              className={`w-full py-1.5 px-1.5 rounded-md flex items-center justify-center gap-1.5 text-[13px] transition-colors ${
                on ? 'text-slate-200 bg-white/5' : 'text-slate-500 hover:text-slate-300'
              }`}
            >
              <span className={`w-2 h-2 rounded-full shrink-0 ${on ? item.color : 'bg-slate-600'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}

        {hasDepthOverlay && (
          <div className="w-full pt-1 flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={() => onToggleLayer('depth')}
              title="Toggle Scene3D Depth Overlay"
              className={`w-full py-1.5 rounded-md flex items-center justify-center gap-1 text-[13px] ${
                visibility.depth
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {visibility.depth ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>Depth</span>
            </button>
            {visibility.depth && (
              <input
                type="range"
                min={0.15}
                max={0.9}
                step={0.05}
                value={depthOpacity}
                onChange={(e) => onChangeDepthOpacity(parseFloat(e.target.value))}
                aria-label="Depth overlay opacity"
                className="w-14 accent-amber-400 cursor-pointer"
              />
            )}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={onOpenSchema}
        title="Configure Project Modes & Taxonomy"
        className="w-full mx-1.5 py-2 rounded-lg text-slate-400 hover:bg-white/5 hover:text-white flex flex-col items-center justify-center gap-1"
      >
        <Settings className="w-4 h-4" />
        <span className="text-[13px]">Setup</span>
      </button>
    </aside>
  );
};
