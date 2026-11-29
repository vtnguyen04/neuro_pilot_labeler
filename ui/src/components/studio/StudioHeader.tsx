import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Copy,
  CopyCheck,
  Filter,
  HelpCircle,
  MoreHorizontal,
  Redo2,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import {
  ERROR_FLAG_OPTIONS,
  ERROR_SEVERITY_OPTIONS,
  FLYWHEEL_QUEUE_TABS,
  FLYWHEEL_THRESHOLDS,
  FlywheelPool,
  FlywheelSort,
  STUDIO_SORT_OPTIONS,
} from '../flywheel/flywheelConfig';
import { Kbd } from '../ui/Kbd';

export interface StudioFilters {
  status: 'all' | 'labeled' | 'unlabeled';
  classId: number | null;
  command: number | null;
  hasTrajectory: boolean | null;
  sortBy: FlywheelSort;
  pool: FlywheelPool;
  minError: number | null;
  errorFlag: string;
}

interface StudioHeaderProps {
  projectName: string;
  filename: string | null;
  isLabeled: boolean;
  isDirty: boolean;
  currentIndex: number;
  totalSamples: number;
  filters: StudioFilters;
  onChangeFilters: (next: StudioFilters) => void;
  classes: string[];
  commands: string[];
  currentCommand: number;
  onChangeCommand: (cmd: number) => void;
  autoSave: boolean;
  onToggleAutoSave: () => void;
  saveStatus: 'idle' | 'saving' | 'saved' | 'error';
  canUndo: boolean;
  canRedo: boolean;
  canPropagate: boolean;
  isAssistRunning: boolean;
  backLabel?: string;
  onBack: () => void;
  onPrev: () => void;
  onNext: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onPropagatePrev: () => void;
  onQuickAssist: () => void;
  onDuplicate: () => void;
  onReset: () => void;
  onDelete: () => void;
  onSave: () => void;
  onOpenShortcuts: () => void;
}

export const StudioHeader: React.FC<StudioHeaderProps> = ({
  projectName,
  filename,
  isLabeled,
  isDirty,
  currentIndex,
  totalSamples,
  filters,
  onChangeFilters,
  classes,
  commands,
  currentCommand,
  onChangeCommand,
  autoSave,
  onToggleAutoSave,
  saveStatus,
  canUndo,
  canRedo,
  canPropagate,
  isAssistRunning,
  backLabel = 'Back to dataset',
  onBack,
  onPrev,
  onNext,
  onUndo,
  onRedo,
  onPropagatePrev,
  onQuickAssist,
  onDuplicate,
  onReset,
  onDelete,
  onSave,
  onOpenShortcuts,
}) => {
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) {
        setFilterMenuOpen(false);
      }
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);

  const extraFilterCount =
    (filters.classId !== null ? 1 : 0) +
    (filters.command !== null ? 1 : 0) +
    (filters.hasTrajectory !== null ? 1 : 0) +
    (filters.sortBy !== 'name' ? 1 : 0) +
    (filters.pool !== '' ? 1 : 0) +
    (filters.minError !== null && filters.minError > FLYWHEEL_THRESHOLDS.ERROR ? 1 : 0) +
    (filters.errorFlag !== '' ? 1 : 0);

  const hasOutOfRangeCmd =
    currentCommand < 0 || currentCommand >= commands.length;

  return (
    <header className="h-12 shrink-0 border-b border-white/[0.08] bg-[#101114] px-3 flex items-center justify-between gap-2 z-40">
      {/* Left: Back + Breadcrumb + Status Dot */}
      <div className="flex items-center gap-2 min-w-0 shrink">
        <button
          type="button"
          onClick={onBack}
          className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors shrink-0"
          aria-label={backLabel}
          title={backLabel}
        >
          <ArrowLeft className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-1.5 min-w-0 text-[13px]">
          <span className="font-medium text-zinc-400 truncate max-w-[120px] hidden lg:inline">
            {projectName}
          </span>
          <span className="text-zinc-600 hidden lg:inline">/</span>
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              isLabeled ? 'bg-emerald-400' : 'bg-zinc-600'
            }`}
            title={isLabeled ? 'Labeled' : 'Unlabeled'}
          />
          <span
            className="font-mono text-zinc-100 truncate max-w-[160px] xl:max-w-[240px]"
            title={filename || 'No frame selected'}
          >
            {filename || 'No frame'}
          </span>
          {isDirty && (
            <span
              className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
              title="Unsaved changes"
            />
          )}
        </div>
      </div>

      {/* Center: Status + Content Filters + Stepper + Inline Command */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="flex items-center bg-[#0a0b0d] p-0.5 rounded-lg border border-white/[0.09] text-[13px]">
          {(['unlabeled', 'labeled', 'all'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => onChangeFilters({ ...filters, status: tab })}
              className={`px-2 py-1 rounded-md font-medium transition-colors ${
                filters.status === tab
                  ? 'bg-[#232730] text-zinc-100 shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {tab === 'unlabeled' ? 'Todo' : tab === 'labeled' ? 'Done' : 'All'}
            </button>
          ))}
        </div>

        {/* Restored Content Filters Popover (Class / Command / Trajectory) */}
        <div className="relative" ref={filterRef}>
          <button
            type="button"
            onClick={() => setFilterMenuOpen((v) => !v)}
            className={`h-8 px-2.5 rounded-lg border text-[13px] font-medium flex items-center gap-1.5 transition-colors ${
              extraFilterCount > 0 || filterMenuOpen
                ? 'border-blue-500/50 bg-blue-500/15 text-blue-200'
                : 'border-white/[0.09] bg-[#14161a] text-zinc-300 hover:bg-[#1b1e24]'
            }`}
            title="Filter frames by class, command, or trajectory"
          >
            <Filter className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Filter</span>
            {extraFilterCount > 0 && (
              <span className="px-1.5 rounded-full bg-blue-500 text-white font-mono num text-[13px] leading-tight">
                {extraFilterCount}
              </span>
            )}
          </button>

          {filterMenuOpen && (
            <div className="absolute left-0 mt-1.5 w-72 rounded-xl bg-[#14161a] border border-white/[0.12] shadow-[0_16px_40px_rgba(0,0,0,0.65)] p-3.5 space-y-3 z-50">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold text-zinc-200">Studio Queue Filters</span>
                {extraFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeFilters({
                        ...filters,
                        classId: null,
                        command: null,
                        hasTrajectory: null,
                        sortBy: 'name',
                        pool: '',
                        minError: null,
                        errorFlag: '',
                      })
                    }
                    className="text-[13px] text-blue-400 hover:text-blue-300 flex items-center gap-1"
                  >
                    <X className="w-3.5 h-3.5" />
                    Reset
                  </button>
                )}
              </div>

              <div className="space-y-1">
                <label className="text-[13px] text-zinc-400">Trajectory</label>
                <select
                  value={filters.hasTrajectory === null ? '' : String(filters.hasTrajectory)}
                  onChange={(e) => {
                    const v = e.target.value;
                    onChangeFilters({
                      ...filters,
                      hasTrajectory: v === '' ? null : v === 'true',
                    });
                    e.currentTarget.blur();
                  }}
                  className="studio-input w-full py-1.5 text-[13px]"
                >
                  <option value="">All Frames</option>
                  <option value="true">Has Trajectory</option>
                  <option value="false">No Trajectory</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[13px] text-zinc-400">Contains Class</label>
                <select
                  value={filters.classId ?? ''}
                  onChange={(e) => {
                    onChangeFilters({
                      ...filters,
                      classId: e.target.value === '' ? null : parseInt(e.target.value, 10),
                    });
                    e.currentTarget.blur();
                  }}
                  className="studio-input w-full py-1.5 text-[13px]"
                >
                  <option value="">Any Class</option>
                  {classes.map((c, i) => (
                    <option key={i} value={i}>
                      {i}: {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[13px] text-zinc-400">Behavioral Command</label>
                <select
                  value={filters.command ?? ''}
                  onChange={(e) => {
                    onChangeFilters({
                      ...filters,
                      command: e.target.value === '' ? null : parseInt(e.target.value, 10),
                    });
                    e.currentTarget.blur();
                  }}
                  className="studio-input w-full py-1.5 text-[13px]"
                >
                  <option value="">Any Command</option>
                  {commands.map((cmd, i) => (
                    <option key={i} value={i}>
                      {i}: {cmd}
                    </option>
                  ))}
                </select>
              </div>

              <div className="pt-2 border-t border-white/[0.08] space-y-2.5">
                <div className="space-y-1">
                  <label className="text-[13px] text-zinc-400">Queue Order (Data Engine)</label>
                  <select
                    value={filters.sortBy}
                    onChange={(e) => {
                      onChangeFilters({
                        ...filters,
                        sortBy: e.target.value as StudioFilters['sortBy'],
                      });
                      e.currentTarget.blur();
                    }}
                    className="studio-input w-full py-1.5 text-[13px]"
                  >
                    {STUDIO_SORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[13px] text-zinc-400">Flywheel Pool</label>
                  <select
                    value={filters.pool}
                    onChange={(e) => {
                      onChangeFilters({
                        ...filters,
                        pool: e.target.value as StudioFilters['pool'],
                      });
                      e.currentTarget.blur();
                    }}
                    className="studio-input w-full py-1.5 text-[13px]"
                  >
                    <option value="">All Frames (No Pool Filter)</option>
                    {FLYWHEEL_QUEUE_TABS.filter((t) => Boolean(t.poolLabel)).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.poolLabel}
                      </option>
                    ))}
                  </select>
                </div>

                {filters.pool === 'error' && (
                  <>
                    <div className="space-y-1">
                      <label className="text-[13px] text-zinc-400">Error Severity</label>
                      <select
                        value={String(filters.minError ?? FLYWHEEL_THRESHOLDS.ERROR)}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          onChangeFilters({
                            ...filters,
                            minError: v > FLYWHEEL_THRESHOLDS.ERROR ? v : null,
                          });
                          e.currentTarget.blur();
                        }}
                        className="studio-input w-full py-1.5 text-[13px]"
                      >
                        {ERROR_SEVERITY_OPTIONS.map((opt) => (
                          <option key={opt.key} value={String(opt.value)}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[13px] text-zinc-400">Error Type</label>
                      <select
                        value={filters.errorFlag}
                        onChange={(e) => {
                          onChangeFilters({ ...filters, errorFlag: e.target.value });
                          e.currentTarget.blur();
                        }}
                        className="studio-input w-full py-1.5 text-[13px]"
                      >
                        {ERROR_FLAG_OPTIONS.map((opt) => (
                          <option key={opt.value || 'all'} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Frame Stepper */}
        <div className="flex items-center bg-[#0a0b0d] rounded-lg border border-white/[0.09] px-0.5 h-8">
          <button
            type="button"
            onClick={(e) => {
              onPrev();
              e.currentTarget.blur();
            }}
            disabled={totalSamples === 0}
            className="p-1 text-zinc-300 hover:text-white disabled:opacity-30"
            title="Previous frame (A / ←)"
            aria-label="Previous frame"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-2 text-[13px] font-mono num text-zinc-200 whitespace-nowrap">
            {totalSamples > 0 && currentIndex >= 0 ? currentIndex + 1 : 0} / {totalSamples}
          </span>
          <button
            type="button"
            onClick={(e) => {
              onNext();
              e.currentTarget.blur();
            }}
            disabled={totalSamples === 0}
            className="p-1 text-zinc-300 hover:text-white disabled:opacity-30"
            title="Next frame (D / →)"
            aria-label="Next frame"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Always-Visible Inline Behavioral Command Selector */}
        {filename && commands.length > 0 && (
          <select
            value={currentCommand}
            onChange={(e) => {
              onChangeCommand(parseInt(e.target.value, 10));
              e.currentTarget.blur();
            }}
            aria-label="Behavioral command"
            title="Behavioral Command for current frame"
            className="h-8 px-2.5 rounded-lg bg-[#14161a] border border-white/[0.11] hover:border-white/[0.18] text-[13px] font-medium text-zinc-100 outline-none focus:border-blue-500 max-w-[170px]"
          >
            {commands.map((cmd, idx) => (
              <option key={idx} value={idx}>
                {idx}: {cmd}
              </option>
            ))}
            {hasOutOfRangeCmd && (
              <option value={currentCommand}>#{currentCommand} (Custom)</option>
            )}
          </select>
        )}
      </div>

      {/* Right: Undo/Redo, Copy Prev, AI Assist, More, Save Status, Save, Shortcuts */}
      <div className="flex items-center gap-1.5 shrink-0">
        <div className="flex items-center">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] disabled:opacity-30"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Y / Ctrl+Shift+Z)"
            aria-label="Redo"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] disabled:opacity-30"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={onPropagatePrev}
          disabled={!canPropagate}
          title="Copy annotations from previous frame (P)"
          className="h-8 px-2.5 rounded-lg border border-white/[0.1] bg-[#14161a] hover:bg-[#1b1e24] text-[13px] font-medium text-zinc-200 flex items-center gap-1.5 disabled:opacity-35"
        >
          <CopyCheck className="w-3.5 h-3.5 text-sky-400" />
          <span className="hidden xl:inline">Copy Prev</span>
        </button>

        <button
          type="button"
          onClick={onQuickAssist}
          disabled={isAssistRunning || !filename}
          title="Run NeuroPilot AI Auto-Label"
          className="h-8 px-2.5 rounded-lg border border-white/[0.1] bg-[#14161a] hover:bg-[#1b1e24] text-[13px] font-medium text-zinc-200 flex items-center gap-1.5 disabled:opacity-35"
        >
          <Sparkles
            className={`w-3.5 h-3.5 text-emerald-400 ${isAssistRunning ? 'animate-spin' : ''}`}
          />
          <span className="hidden 2xl:inline">{isAssistRunning ? 'Running...' : 'Assist'}</span>
        </button>

        {/* Overflow Frame Actions Menu (Duplicate / Reset / Delete) */}
        <div className="relative" ref={moreRef}>
          <button
            type="button"
            onClick={() => setMoreMenuOpen((v) => !v)}
            disabled={!filename}
            title="Frame actions (Duplicate, Clear, Delete)"
            aria-label="More frame actions"
            className="h-8 w-8 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] flex items-center justify-center disabled:opacity-30"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>

          {moreMenuOpen && (
            <div className="absolute right-0 mt-1.5 w-56 rounded-xl bg-[#14161a] border border-white/[0.12] shadow-[0_16px_40px_rgba(0,0,0,0.65)] p-1.5 z-50 text-[13px]">
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  onDuplicate();
                }}
                className="w-full px-2.5 py-2 rounded-lg text-left text-zinc-200 hover:bg-white/[0.06] flex items-center gap-2"
              >
                <Copy className="w-3.5 h-3.5 text-zinc-400" />
                <span className="flex-1">Duplicate Frame</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  onReset();
                }}
                className="w-full px-2.5 py-2 rounded-lg text-left text-amber-200 hover:bg-amber-500/10 flex items-center gap-2"
              >
                <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                <span className="flex-1">Clear Frame Labels</span>
              </button>
              <div className="my-1 border-t border-white/[0.07]" />
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  onDelete();
                }}
                className="w-full px-2.5 py-2 rounded-lg text-left text-rose-300 hover:bg-rose-500/15 flex items-center justify-between gap-2"
              >
                <span className="flex items-center gap-2">
                  <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                  Delete Frame
                </span>
                <Kbd>⇧X</Kbd>
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleAutoSave}
          title="Click to toggle Auto-Save vs Manual Save"
          className={`h-8 px-2 rounded-lg text-[13px] font-mono border transition-colors ${
            saveStatus === 'error'
              ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
              : autoSave
                ? 'border-white/[0.09] bg-[#14161a] text-zinc-300 hover:border-white/[0.18]'
                : 'border-amber-500/35 bg-amber-500/10 text-amber-200'
          }`}
        >
          {saveStatus === 'saving'
            ? 'Saving'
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
          title="Save annotations (S / Ctrl+S)"
          className="h-8 btn-primary px-3"
        >
          <Save className="w-3.5 h-3.5" />
          <span>Save</span>
        </button>

        <button
          type="button"
          onClick={onOpenShortcuts}
          title="Keyboard shortcuts (?)"
          aria-label="Keyboard shortcuts"
          className="h-8 w-8 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] flex items-center justify-center"
        >
          <HelpCircle className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
