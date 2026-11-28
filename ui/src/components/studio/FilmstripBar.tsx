import { ChevronDown, ChevronUp } from 'lucide-react';
import React from 'react';
import { Sample } from '../../types';

interface FilmstripBarProps {
  samples: Sample[];
  currentIndex: number;
  selectedFilename: string | null;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelect: (filename: string) => void;
}

export const FilmstripBar: React.FC<FilmstripBarProps> = ({
  samples,
  currentIndex,
  selectedFilename,
  collapsed,
  onToggleCollapse,
  onSelect,
}) => {
  const start = Math.max(0, currentIndex - 10);
  const windowSamples = samples.slice(start, start + 24);

  return (
    <div className="shrink-0 border-t border-white/10 bg-[#11151d]">
      <div className="px-4 py-1.5 flex items-center justify-between text-[13px] text-slate-400">
        <span className="font-mono">
          Sequence Strip ({samples.length} frames) — Keys: V/B/L/G/T Tools | A/D Nav | P Copy Prev | Ctrl+S Save
        </span>
        <button
          type="button"
          onClick={onToggleCollapse}
          className="flex items-center gap-1 hover:text-white"
        >
          {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {collapsed ? 'Show' : 'Hide'}
        </button>
      </div>
      {!collapsed && (
        <div className="px-3 pb-2 flex items-center gap-1.5 overflow-x-auto studio-scrollbar">
          {windowSamples.map((s) => {
            const active = s.filename === selectedFilename;
            return (
              <button
                key={s.filename}
                type="button"
                onClick={() => onSelect(s.filename)}
                className={`relative shrink-0 w-24 h-14 rounded-md overflow-hidden bg-[#080a0f] border transition-all ${
                  active
                    ? 'border-blue-500 ring-1 ring-blue-500'
                    : 'border-white/10 opacity-75 hover:opacity-100'
                }`}
              >
                <img
                  src={`/api/v1/labels/image/${encodeURIComponent(s.filename)}`}
                  alt={s.filename}
                  loading="lazy"
                  className="w-full h-full object-contain"
                />
                {s.is_labeled && (
                  <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-emerald-400 ring-1 ring-black" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
