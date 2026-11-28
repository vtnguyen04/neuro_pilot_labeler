import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  CopyCheck,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react';
import React from 'react';

interface StudioHeaderProps {
  projectName: string;
  filename: string | null;
  currentIndex: number;
  totalSamples: number;
  filter: 'all' | 'labeled' | 'unlabeled';
  onChangeFilter: (f: 'all' | 'labeled' | 'unlabeled') => void;
  autoSave: boolean;
  onToggleAutoSave: () => void;
  saveStatus: 'idle' | 'saving' | 'saved' | 'error';
  canUndo: boolean;
  canPropagate: boolean;
  isAssistRunning: boolean;
  onBack: () => void;
  onPrev: () => void;
  onNext: () => void;
  onUndo: () => void;
  onPropagatePrev: () => void;
  onQuickAssist: () => void;
  onReset: () => void;
  onDelete: () => void;
  onSave: () => void;
}

export const StudioHeader: React.FC<StudioHeaderProps> = ({
  projectName,
  filename,
  currentIndex,
  totalSamples,
  filter,
  onChangeFilter,
  autoSave,
  onToggleAutoSave,
  saveStatus,
  canUndo,
  canPropagate,
  isAssistRunning,
  onBack,
  onPrev,
  onNext,
  onUndo,
  onPropagatePrev,
  onQuickAssist,
  onReset,
  onDelete,
  onSave,
}) => (
  <header className="h-14 shrink-0 border-b border-white/10 bg-[#11151d] px-4 flex items-center justify-between gap-4 z-40">
    <div className="flex items-center gap-3 min-w-0">
      <button
        type="button"
        onClick={onBack}
        className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-colors"
        aria-label="Back to dataset"
      >
        <ArrowLeft className="w-4 h-4" />
      </button>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-semibold text-blue-400 truncate max-w-[140px]">
            {projectName}
          </span>
          <span className="text-slate-600">/</span>
          <span className="text-sm font-mono text-slate-100 truncate max-w-[300px]">
            {filename || 'No frame selected'}
          </span>
        </div>
      </div>
    </div>

    <div className="flex items-center gap-2.5">
      <div className="flex items-center bg-[#0b0d12] p-0.5 rounded-lg border border-white/10 text-[13px]">
        {(['unlabeled', 'labeled', 'all'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => onChangeFilter(tab)}
            className={`px-2.5 py-1 rounded-md font-medium capitalize transition-colors ${
              filter === tab ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {tab === 'unlabeled' ? 'Todo' : tab}
          </button>
        ))}
      </div>

      <div className="flex items-center bg-[#0b0d12] rounded-lg border border-white/10 px-1 py-0.5">
        <button
          type="button"
          onClick={onPrev}
          disabled={totalSamples === 0}
          className="p-1 text-slate-300 hover:text-white disabled:opacity-30"
          title="Previous frame (A / ←)"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <span className="px-2 text-[13px] font-mono text-slate-200">
          {totalSamples > 0 ? currentIndex + 1 : 0} / {totalSamples}
        </span>
        <button
          type="button"
          onClick={onNext}
          disabled={totalSamples === 0}
          className="p-1 text-slate-300 hover:text-white disabled:opacity-30"
          title="Next frame (D / →)"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <button
        type="button"
        onClick={onPropagatePrev}
        disabled={!canPropagate}
        title="Copy annotations from previous frame (P)"
        className="px-2.5 py-1.5 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-[13px] font-medium text-slate-200 flex items-center gap-1.5 disabled:opacity-30"
      >
        <CopyCheck className="w-3.5 h-3.5 text-sky-400" />
        <span className="hidden xl:inline">Copy Prev</span>
      </button>

      <button
        type="button"
        onClick={onQuickAssist}
        disabled={isAssistRunning || !filename}
        title="Run NeuroPilot AI Auto-Label"
        className="px-2.5 py-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-[13px] font-medium text-emerald-300 flex items-center gap-1.5 disabled:opacity-40"
      >
        <Sparkles className={`w-3.5 h-3.5 ${isAssistRunning ? 'animate-spin' : ''}`} />
        <span className="hidden lg:inline">{isAssistRunning ? 'Running...' : 'AI Assist'}</span>
      </button>

      <div className="flex items-center gap-1 border-l border-white/10 pl-2">
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          title="Undo (Ctrl+Z)"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 disabled:opacity-30"
        >
          <Undo2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onReset}
          disabled={!filename}
          title="Clear all labels on frame"
          className="p-1.5 rounded-lg text-slate-400 hover:text-amber-400 hover:bg-white/5 disabled:opacity-30"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onDelete}
          disabled={!filename}
          title="Delete frame (Shift+X)"
          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-white/5 disabled:opacity-30"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      <button
        type="button"
        onClick={onToggleAutoSave}
        className={`px-2 py-1 rounded text-[13px] font-mono border ${
          autoSave
            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
            : 'border-white/10 bg-white/5 text-slate-500'
        }`}
        title="Toggle auto-save"
      >
        {saveStatus === 'saving'
          ? 'Saving...'
          : saveStatus === 'saved'
            ? 'Synced'
            : saveStatus === 'error'
              ? 'Error'
              : autoSave
                ? 'Auto'
                : 'Manual'}
      </button>

      <button
        type="button"
        onClick={onSave}
        disabled={!filename}
        className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[13px] font-semibold flex items-center gap-1.5 disabled:opacity-40"
      >
        <Save className="w-3.5 h-3.5" />
        Save
      </button>
    </div>
  </header>
);
