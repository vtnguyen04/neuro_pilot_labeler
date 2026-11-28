import { ArrowUpRight, Cpu, Lock, Play, Sparkles, Square } from 'lucide-react';
import React from 'react';
import { FlywheelOverview } from '../../types';

interface FlywheelHeaderProps {
  overview: FlywheelOverview | null;
  ckptPath: string;
  scanScope: '200' | 'unscanned' | 'all';
  scanRunning: boolean;
  scanPct: number;
  onChangeCkptPath: (v: string) => void;
  onChangeScanScope: (v: '200' | 'unscanned' | 'all') => void;
  onStartScan: () => void;
  onCancelScan: () => void;
}

export const FlywheelHeader: React.FC<FlywheelHeaderProps> = ({
  overview,
  ckptPath,
  scanScope,
  scanRunning,
  scanPct,
  onChangeCkptPath,
  onChangeScanScope,
  onStartScan,
  onCancelScan,
}) => (
  <>
    <header className="flex flex-wrap justify-between items-start gap-4 pb-4 border-b border-white/[0.08]">
      <div className="min-w-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          <Cpu className="w-5 h-5 text-blue-400 shrink-0" />
          <h1 className="text-[22px] font-semibold text-zinc-100 tracking-tight">
            Data Engine &amp; Self-Improving Flywheel
          </h1>
          {overview && (
            <span className="px-2 py-0.5 rounded bg-[#14161a] border border-white/[0.1] text-[13px] font-mono num text-zinc-300">
              {overview.scanned_samples.toLocaleString()} / {overview.total_samples.toLocaleString()}{' '}
              audited
            </span>
          )}
        </div>
        <p className="text-[13px] text-zinc-400 mt-1">
          Confident Learning · Active Uncertainty · Similar Scene Clusters · Correction Weights ·
          DAgger · Teacher Pseudo-Labels &amp; Frozen Gold Val
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={ckptPath}
          onChange={(e) => onChangeCkptPath(e.target.value)}
          placeholder="Checkpoint: pilot_mhp_v2.pt"
          className="studio-input py-1.5 px-2.5 w-64 text-[13px] font-mono"
        />
        <select
          value={scanScope}
          onChange={(e) => onChangeScanScope(e.target.value as '200' | 'unscanned' | 'all')}
          aria-label="Audit scope"
          className="studio-input py-1.5 text-[13px]"
        >
          <option value="200">Quick 200 frames</option>
          <option value="unscanned">Unscanned only</option>
          <option value="all">Full project</option>
        </select>
        {scanRunning ? (
          <button type="button" onClick={onCancelScan} className="btn-danger py-1.5">
            <Square className="w-3.5 h-3.5" />
            Stop ({scanPct}%)
          </button>
        ) : (
          <button type="button" onClick={onStartScan} className="btn-primary py-1.5">
            <Play className="w-3.5 h-3.5" />
            Run GPU Audit
          </button>
        )}
      </div>
    </header>

    {scanRunning && overview && (
      <div className="studio-card p-3.5 space-y-2 border-blue-500/35">
        <div className="flex items-center justify-between text-[13px]">
          <span className="text-blue-200 font-medium">
            Auditing with <span className="font-mono">{overview.scan_job.model_tag}</span> —
            computing errors, MHP entropy, jitter &amp; 256-D embeddings...
          </span>
          <span className="font-mono num text-zinc-300">
            {overview.scan_job.processed} / {overview.scan_job.total} ({scanPct}%) ·{' '}
            {overview.scan_job.fps ?? 0} fps
          </span>
        </div>
        <div className="w-full h-2 rounded-full bg-white/[0.08] overflow-hidden">
          <div
            className="h-full bg-blue-500 transition-all duration-300"
            style={{ width: `${scanPct}%` }}
          />
        </div>
      </div>
    )}
  </>
);

interface FlywheelControlsBarProps {
  goldCount: number;
  pseudoConf: number;
  pseudoMaxUnc: number;
  unlabeledCount: number;
  busyAction: boolean;
  canOpenQueue: boolean;
  onChangeGoldCount: (v: number) => void;
  onChangePseudoConf: (v: number) => void;
  onChangePseudoMaxUnc: (v: number) => void;
  onFreezeGold: () => void;
  onRunPseudo: () => void;
  onOpenQueue: () => void;
}

export const FlywheelControlsBar: React.FC<FlywheelControlsBarProps> = ({
  goldCount,
  pseudoConf,
  pseudoMaxUnc,
  unlabeledCount,
  busyAction,
  canOpenQueue,
  onChangeGoldCount,
  onChangePseudoConf,
  onChangePseudoMaxUnc,
  onFreezeGold,
  onRunPseudo,
  onOpenQueue,
}) => (
  <section className="studio-card p-3 flex flex-wrap items-center justify-between gap-3">
    <div className="flex flex-wrap items-center gap-3 text-[13px]">
      <div className="flex items-center gap-2">
        <span className="text-zinc-400">Gold Val:</span>
        <input
          type="number"
          min={10}
          max={5000}
          value={goldCount}
          onChange={(e) => onChangeGoldCount(Math.max(10, parseInt(e.target.value || '300', 10)))}
          aria-label="Gold validation frame count"
          className="studio-input w-20 py-1 px-2 text-[13px] font-mono num"
        />
        <button
          type="button"
          disabled={busyAction}
          onClick={onFreezeGold}
          className="btn-secondary py-1"
        >
          <Lock className="w-3.5 h-3.5 text-emerald-400" />
          Freeze Gold Val
        </button>
      </div>

      <span className="hidden lg:inline-block w-px h-5 bg-white/[0.1]" />

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-zinc-400">Teacher Pseudo:</span>
        <label className="flex items-center gap-1 text-zinc-400">
          <span>conf</span>
          <input
            type="number"
            step={0.05}
            min={0.5}
            max={0.95}
            value={pseudoConf}
            onChange={(e) => onChangePseudoConf(parseFloat(e.target.value || '0.8'))}
            className="studio-input w-20 py-1 px-2 text-[13px] font-mono num"
          />
        </label>
        <label className="flex items-center gap-1 text-zinc-400">
          <span>unc≤</span>
          <input
            type="number"
            step={0.05}
            min={0.1}
            max={0.8}
            value={pseudoMaxUnc}
            onChange={(e) => onChangePseudoMaxUnc(parseFloat(e.target.value || '0.35'))}
            className="studio-input w-20 py-1 px-2 text-[13px] font-mono num"
          />
        </label>
        <button
          type="button"
          disabled={busyAction || unlabeledCount === 0}
          onClick={onRunPseudo}
          className="btn-secondary py-1"
        >
          <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
          Pseudo-Label ({unlabeledCount} raw)
        </button>
      </div>
    </div>

    <button
      type="button"
      disabled={!canOpenQueue}
      onClick={onOpenQueue}
      className="btn-primary py-1.5"
    >
      Open Queue in Studio
      <ArrowUpRight className="w-4 h-4" />
    </button>
  </section>
);
