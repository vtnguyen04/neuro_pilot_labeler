import { ChevronDown, ChevronUp } from 'lucide-react';
import React, { useEffect, useRef } from 'react';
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
  const activeRef = useRef<HTMLButtonElement>(null);

  const safeIdx = currentIndex >= 0 ? currentIndex : 0;
  const start = Math.max(0, safeIdx - 20);
  const windowSamples = samples.slice(start, start + 60);

  useEffect(() => {
    if (!collapsed && activeRef.current) {
      activeRef.current.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [selectedFilename, collapsed]);

  return (
    <div className="shrink-0 border-t border-white/[0.08] bg-[#101114]">
      <div className="h-7 px-3 flex items-center justify-between text-[13px] text-zinc-400">
        <span className="font-mono num">
          Filmstrip · {samples.length > 0 && currentIndex >= 0 ? currentIndex + 1 : 0} /{' '}
          {samples.length}
        </span>
        <button
          type="button"
          onClick={onToggleCollapse}
          className="flex items-center gap-1 text-zinc-400 hover:text-zinc-100 transition-colors"
        >
          {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          <span>{collapsed ? 'Show' : 'Hide'}</span>
        </button>
      </div>
      {!collapsed && (
        <div className="px-3 pb-2 flex items-center gap-1.5 overflow-x-auto studio-scrollbar">
          {windowSamples.map((s) => {
            const active = s.filename === selectedFilename;
            return (
              <button
                key={s.filename}
                ref={active ? activeRef : undefined}
                type="button"
                title={s.filename}
                onClick={() => onSelect(s.filename)}
                className={`relative shrink-0 w-24 h-14 rounded-md overflow-hidden bg-[#0a0b0d] border transition-all ${
                  active
                    ? 'border-blue-500 ring-1 ring-blue-500/70'
                    : 'border-white/[0.09] opacity-70 hover:opacity-100'
                }`}
              >
                <img
                  src={`/api/v1/labels/image/${encodeURIComponent(s.filename)}`}
                  alt={s.filename}
                  loading="lazy"
                  className="w-full h-full object-contain"
                />
                {s.is_labeled && (
                  <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-emerald-400 ring-1 ring-black/80" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
