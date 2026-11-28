import { Check, Search, Trash2 } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getClassColor } from '../../theme/tokens';

interface QuickClassPickerProps {
  x: number;
  y: number;
  classNames: string[];
  activeCategory: number;
  onSelectClass: (classId: number) => void;
  onDelete: () => void;
  onClose: () => void;
}

export const QuickClassPicker: React.FC<QuickClassPickerProps> = ({
  x,
  y,
  classNames,
  activeCategory,
  onSelectClass,
  onDelete,
  onClose,
}) => {
  const [term, setTerm] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTimeout(() => inputRef.current?.focus(), 30);
    setTerm('');
  }, [x, y]);

  const filtered = useMemo(() => {
    const items = classNames.map((name, id) => ({ id, name }));
    if (!term.trim()) return items;
    const q = term.toLowerCase();
    return items.filter((item) => item.name.toLowerCase().includes(q));
  }, [classNames, term]);

  return (
    <div
      className="absolute z-50 w-52 rounded-lg border border-white/15 bg-[#11151d]/95 backdrop-blur-md shadow-2xl overflow-hidden"
      style={{ left: Math.max(12, x), top: Math.max(12, y) }}
    >
      <div className="flex items-center gap-2 px-2.5 py-2 border-b border-white/10">
        <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={term}
          placeholder="Class..."
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && filtered.length > 0) {
              onSelectClass(filtered[0].id);
            } else if (e.key === 'Escape') {
              onClose();
            }
          }}
          className="w-full bg-transparent text-[13px] text-slate-100 placeholder:text-slate-500 outline-none"
        />
        <button
          type="button"
          onClick={onDelete}
          aria-label="Delete object"
          className="p-1 text-slate-400 hover:text-rose-400 rounded"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="max-h-48 overflow-y-auto studio-scrollbar p-1">
        {filtered.map((cls) => (
          <button
            key={cls.id}
            type="button"
            onClick={() => onSelectClass(cls.id)}
            className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-[13px] text-left transition-colors ${
              cls.id === activeCategory
                ? 'bg-blue-500/20 text-blue-300 font-medium'
                : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: getClassColor(cls.id) }}
            />
            <span className="truncate flex-1">
              {cls.id}: {cls.name}
            </span>
            {cls.id === activeCategory && <Check className="w-3.5 h-3.5 shrink-0" />}
          </button>
        ))}
      </div>
    </div>
  );
};
