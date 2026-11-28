import { Check, Search, Trash2 } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getClassColor } from '../../theme/tokens';

interface QuickClassPickerProps {
  x: number;
  y: number;
  containerWidth: number;
  containerHeight: number;
  classNames: string[];
  activeCategory: number;
  onSelectClass: (classId: number) => void;
  onDelete: () => void;
  onClose: () => void;
}

const PICKER_WIDTH = 224;
const PICKER_HEIGHT = 264;
const MARGIN = 12;

export const QuickClassPicker: React.FC<QuickClassPickerProps> = ({
  x,
  y,
  containerWidth,
  containerHeight,
  classNames,
  activeCategory,
  onSelectClass,
  onDelete,
  onClose,
}) => {
  const [term, setTerm] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // Focus ONLY once when picker opens (never on drag coordinate updates)
  useEffect(() => {
    const id = window.setTimeout(() => inputRef.current?.focus(), 10);
    return () => window.clearTimeout(id);
  }, []);

  const filtered = useMemo(() => {
    const items = classNames.map((name, id) => ({ id, name }));
    const q = term.trim().toLowerCase();
    if (!q) return items;
    return items
      .filter((item) => item.name.toLowerCase().includes(q) || String(item.id) === q)
      .sort((a, b) => {
        const ai = a.name.toLowerCase().indexOf(q);
        const bi = b.name.toLowerCase().indexOf(q);
        if (ai !== bi) return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
        return a.name.localeCompare(b.name);
      });
  }, [classNames, term]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [term]);

  const maxLeft = Math.max(MARGIN, containerWidth - PICKER_WIDTH - MARGIN);
  const maxTop = Math.max(MARGIN, containerHeight - PICKER_HEIGHT - MARGIN);
  const clampedLeft = Math.min(Math.max(MARGIN, x), maxLeft);
  const clampedTop = Math.min(Math.max(MARGIN, y), maxTop);

  return (
    <div
      className="absolute z-50 w-56 rounded-lg border border-white/[0.14] bg-[#14161a]/95 backdrop-blur-md shadow-[0_16px_40px_rgba(0,0,0,0.65)] overflow-hidden"
      style={{ left: clampedLeft, top: clampedTop }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-2 px-2.5 py-2 border-b border-white/[0.08]">
        <Search className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={term}
          placeholder="Search class..."
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setHighlightIdx((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setHighlightIdx((prev) =>
                filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0
              );
            } else if (e.key === 'Enter' && filtered.length > 0) {
              e.preventDefault();
              const chosen = filtered[Math.min(highlightIdx, filtered.length - 1)];
              if (chosen) onSelectClass(chosen.id);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            } else if ((e.key === 'Delete' || e.key === 'Backspace') && term === '') {
              e.preventDefault();
              onDelete();
            }
          }}
          className="w-full bg-transparent text-[13px] text-zinc-100 placeholder:text-zinc-500 outline-none"
        />
        <button
          type="button"
          onClick={onDelete}
          title="Delete box (Del)"
          aria-label="Delete bounding box"
          className="p-1 text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 rounded transition-colors shrink-0"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="max-h-52 overflow-y-auto studio-scrollbar p-1">
        {filtered.length === 0 ? (
          <div className="px-2.5 py-3 text-[13px] text-zinc-500 text-center">
            No matching classes
          </div>
        ) : (
          filtered.map((cls, idx) => {
            const isSelected = cls.id === activeCategory;
            const isHighlighted = idx === highlightIdx;
            return (
              <button
                key={cls.id}
                type="button"
                onMouseEnter={() => setHighlightIdx(idx)}
                onClick={() => onSelectClass(cls.id)}
                className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[13px] text-left transition-colors ${
                  isSelected
                    ? 'bg-blue-500/20 text-blue-200 font-medium'
                    : isHighlighted
                      ? 'bg-white/[0.08] text-zinc-100'
                      : 'text-zinc-300 hover:bg-white/[0.06]'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: getClassColor(cls.id) }}
                />
                <span className="font-mono text-zinc-500 num">{cls.id}</span>
                <span className="truncate flex-1">{cls.name}</span>
                {isSelected && <Check className="w-3.5 h-3.5 text-blue-400 shrink-0" />}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
