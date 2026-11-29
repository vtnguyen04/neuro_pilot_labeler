import { Activity, AlertTriangle, Lock, Radar, Scale, ShieldAlert, Sparkles } from 'lucide-react';
import React from 'react';
import { FlywheelMode, FlywheelOverview } from '../../types';

export const FLYWHEEL_THRESHOLDS = {
  ERROR: 0.35,
  HIGH_ERROR: 0.55,
  CRITICAL_ERROR: 0.65,
  UNCERTAINTY: 0.45,
  CORRECTION: 0.05,
} as const;

export const ERROR_SEVERITY_OPTIONS = [
  { value: FLYWHEEL_THRESHOLDS.ERROR, label: 'All Errors (≥ 0.35)', key: 'all' as const },
  { value: FLYWHEEL_THRESHOLDS.HIGH_ERROR, label: 'High (≥ 0.55)', key: 'high' as const },
  { value: FLYWHEEL_THRESHOLDS.CRITICAL_ERROR, label: 'Critical Only (≥ 0.65)', key: 'critical' as const },
];

export const ERROR_FLAG_OPTIONS = [
  { value: '', label: 'All Error Types' },
  { value: 'class_mismatch', label: 'Wrong Class' },
  { value: 'unlabeled_obj', label: 'Missing Box' },
  { value: 'missed_box', label: 'Missed GT Box' },
  { value: 'traj_drift', label: 'Path Drift' },
  { value: 'missing_traj', label: 'No Trajectory' },
] as const;

const VALID_ERROR_FLAG_SET = new Set<string>(ERROR_FLAG_OPTIONS.map((o) => o.value).filter(Boolean));

export type FlywheelPool = '' | 'error' | 'uncertainty' | 'correction' | 'dagger' | 'gold_val' | 'pseudo';
export type FlywheelSort = 'name' | 'error' | 'uncertainty' | 'priority' | 'correction';

export interface FlywheelTabMeta {
  id: FlywheelMode;
  label: string;
  poolLabel: string;
  desc: string;
  icon: React.FC<{ className?: string }>;
}

export const FLYWHEEL_QUEUE_TABS: FlywheelTabMeta[] = [
  {
    id: 'error',
    label: 'Label Errors',
    poolLabel: `Suspected Label Errors (≥ ${FLYWHEEL_THRESHOLDS.ERROR.toFixed(2)})`,
    desc: 'Confident Learning: largest GT vs model disagreements',
    icon: AlertTriangle,
  },
  {
    id: 'uncertainty',
    label: 'Uncertain',
    poolLabel: `High Uncertainty (≥ ${FLYWHEEL_THRESHOLDS.UNCERTAINTY.toFixed(2)})`,
    desc: 'Active Learning: MHP entropy, low-conf dets & jitter',
    icon: Activity,
  },
  {
    id: 'similar',
    label: 'Similar Scenes',
    poolLabel: '',
    desc: 'Auto-grouped visually identical scenes ranked by GT label inconsistency',
    icon: Radar,
  },
  {
    id: 'correction',
    label: 'Weighted Edits',
    poolLabel: 'Correction Weighted Edits',
    desc: 'Correction-weighted samples edited after AI Assist',
    icon: Scale,
  },
  {
    id: 'dagger',
    label: 'DAgger Pool',
    poolLabel: 'DAgger Recovery',
    desc: 'Recovery / intervention frames boosted 2.5x in export',
    icon: ShieldAlert,
  },
  {
    id: 'gold_val',
    label: 'Gold Val Lock',
    poolLabel: 'Frozen Gold Val',
    desc: 'Frozen validation frames locked out of train splits',
    icon: Lock,
  },
  {
    id: 'pseudo',
    label: 'Pseudo-Labels',
    poolLabel: 'Teacher Pseudo-Labels',
    desc: 'Teacher auto-labeled high-confidence frames (0.65x)',
    icon: Sparkles,
  },
];

export const STUDIO_SORT_OPTIONS: { value: FlywheelSort; label: string }[] = [
  { value: 'name', label: 'Filename (A → Z)' },
  { value: 'error', label: 'Suspected Label Errors ↓' },
  { value: 'uncertainty', label: 'Active Uncertainty ↓' },
  { value: 'priority', label: 'Smart Priority ↓' },
  { value: 'correction', label: 'Highest Weight / Edits ↓' },
];

const MODE_SET = new Set<string>([
  'error',
  'uncertainty',
  'similar',
  'priority',
  'correction',
  'dagger',
  'gold_val',
  'pseudo',
]);
const POOL_SET = new Set<string>(['error', 'uncertainty', 'correction', 'dagger', 'gold_val', 'pseudo']);
const SORT_SET = new Set<string>(['error', 'uncertainty', 'priority', 'correction']);

export function parseFlywheelMode(raw: string | null): FlywheelMode {
  return raw && MODE_SET.has(raw) ? (raw as FlywheelMode) : 'error';
}

export function parseFlywheelPool(raw: string | null): FlywheelPool {
  return raw && POOL_SET.has(raw) ? (raw as FlywheelPool) : '';
}

export function parseFlywheelSort(raw: string | null): FlywheelSort {
  return raw && SORT_SET.has(raw) ? (raw as FlywheelSort) : 'name';
}

export function parseMinError(raw: string | null): number | null {
  if (!raw) return null;
  const v = parseFloat(raw);
  return Number.isFinite(v) && v >= 0 && v <= 1 ? v : null;
}

export function parseErrorFlag(raw: string | null): string {
  return raw && VALID_ERROR_FLAG_SET.has(raw) ? raw : '';
}

export function buildFlywheelStudioUrl(
  projectId: number,
  mode: FlywheelMode,
  filename?: string,
  opts?: { minError?: number | null; errorFlag?: string }
): string {
  const q = new URLSearchParams();
  q.set('status', 'all');
  q.set('from', 'flywheel');
  if (filename) q.set('file', filename);
  if (POOL_SET.has(mode)) q.set('pool', mode);
  if (SORT_SET.has(mode)) q.set('sort_by', mode);
  if (mode === 'error' && opts?.minError && opts.minError > FLYWHEEL_THRESHOLDS.ERROR) {
    q.set('min_error', opts.minError.toFixed(2));
  }
  if (opts?.errorFlag && VALID_ERROR_FLAG_SET.has(opts.errorFlag)) {
    q.set('error_flag', opts.errorFlag);
  }
  return `/annotate/${projectId}?${q.toString()}`;
}

export function getOverviewTabCount(
  overview: FlywheelOverview | null,
  idKey: FlywheelMode
): number {
  if (!overview) return 0;
  if (idKey === 'error') return overview.suspected_errors;
  if (idKey === 'uncertainty') return overview.high_uncertainty;
  if (idKey === 'similar') return overview.embedded_samples;
  if (idKey === 'correction') return overview.corrected_count;
  if (idKey === 'dagger') return overview.dagger_count;
  if (idKey === 'gold_val') return overview.gold_val_count;
  if (idKey === 'pseudo') return overview.pseudo_count;
  return overview.scanned_samples;
}

export function buildSimilarSliceStudioUrl(
  projectId: number,
  seedFilename: string,
  topK: number,
  minSim: number,
  filename?: string,
  returnMode?: string
): string {
  const q = new URLSearchParams();
  q.set('status', 'all');
  q.set('from', 'flywheel');
  q.set('similar', seedFilename);
  q.set('top_k', String(topK));
  if (minSim > 0) q.set('min_sim', minSim.toFixed(2));
  if (filename) q.set('file', filename);
  if (returnMode) q.set('return_mode', returnMode);
  return `/annotate/${projectId}?${q.toString()}`;
}
