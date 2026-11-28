import {
  Box,
  Film,
  GitBranch,
  Hexagon,
  MousePointer2,
  Route,
  Settings,
} from 'lucide-react';
import React from 'react';
import { ProjectMode, ToolMode } from '../../types';

interface ModeDockProps {
  mode: ToolMode;
  enabledModes: ProjectMode[];
  onChangeMode: (mode: ToolMode) => void;
  stripCollapsed: boolean;
  onToggleStrip: () => void;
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
  { id: 'bbox', reqMode: 'bbox', label: 'Bounding Box', shortcut: 'B', icon: Box },
  { id: 'lane', reqMode: 'lane', label: 'Lane Polyline', shortcut: 'L', icon: GitBranch },
  { id: 'polygon', reqMode: 'polygon', label: 'Semantic Area', shortcut: 'G', icon: Hexagon },
  { id: 'trajectory', reqMode: 'trajectory', label: 'Ego Path', shortcut: 'T', icon: Route },
];

export const ModeDock: React.FC<ModeDockProps> = ({
  mode,
  enabledModes,
  onChangeMode,
  stripCollapsed,
  onToggleStrip,
  onOpenSchema,
}) => {
  const visibleTools = TOOL_ITEMS.filter(
    (t) => !t.reqMode || enabledModes.length === 0 || enabledModes.includes(t.reqMode)
  );

  return (
    <aside className="w-12 shrink-0 border-r border-white/[0.08] bg-[#101114] flex flex-col items-center py-2.5 justify-between z-30">
      <div className="flex flex-col items-center gap-1 w-full px-1.5">
        {visibleTools.map((tool) => {
          const active = mode === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => onChangeMode(tool.id)}
              aria-label={`${tool.label} (${tool.shortcut})`}
              className={`group relative w-9 h-9 rounded-lg flex items-center justify-center transition-colors ${
                active
                  ? 'bg-[#1b1e24] text-white'
                  : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100'
              }`}
            >
              {active && (
                <span className="absolute -left-1.5 top-2 bottom-2 w-[3px] rounded-r bg-blue-500" />
              )}
              <tool.icon className={`w-4 h-4 ${active ? 'text-blue-400' : ''}`} />

              {/* Clean CSS Flyout Tooltip */}
              <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-12 top-1/2 -translate-y-1/2 whitespace-nowrap px-2.5 py-1 rounded-md bg-[#14161a] border border-white/[0.14] text-[13px] text-zinc-100 shadow-xl flex items-center gap-2 z-50">
                <span>{tool.label}</span>
                <kbd className="px-1.5 py-0.5 rounded bg-[#0a0b0d] border border-white/[0.12] font-mono text-[13px] text-zinc-400 leading-none">
                  {tool.shortcut}
                </kbd>
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-col items-center gap-1 w-full px-1.5">
        <button
          type="button"
          onClick={onToggleStrip}
          aria-label="Toggle filmstrip (F)"
          className={`group relative w-9 h-9 rounded-lg flex items-center justify-center transition-colors ${
            !stripCollapsed
              ? 'bg-white/[0.06] text-zinc-100'
              : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100'
          }`}
        >
          <Film className="w-4 h-4" />
          <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-12 top-1/2 -translate-y-1/2 whitespace-nowrap px-2.5 py-1 rounded-md bg-[#14161a] border border-white/[0.14] text-[13px] text-zinc-100 shadow-xl flex items-center gap-2 z-50">
            <span>Filmstrip</span>
            <kbd className="px-1.5 py-0.5 rounded bg-[#0a0b0d] border border-white/[0.12] font-mono text-[13px] text-zinc-400 leading-none">
              F
            </kbd>
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenSchema}
          aria-label="Project modes and taxonomy"
          className="group relative w-9 h-9 rounded-lg text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 flex items-center justify-center transition-colors"
        >
          <Settings className="w-4 h-4" />
          <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-12 top-1/2 -translate-y-1/2 whitespace-nowrap px-2.5 py-1 rounded-md bg-[#14161a] border border-white/[0.14] text-[13px] text-zinc-100 shadow-xl z-50">
            Project Schema
          </span>
        </button>
      </div>
    </aside>
  );
};
