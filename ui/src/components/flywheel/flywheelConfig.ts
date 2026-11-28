import { Activity, AlertTriangle, Lock, Scale, ShieldAlert, Sparkles } from 'lucide-react';
import React from 'react';
import { FlywheelMode } from '../../types';

export const FLYWHEEL_THRESHOLDS = {
  ERROR: 0.35,
  UNCERTAINTY: 0.45,
  CORRECTION: 0.05,
} as const;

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

const MODE_SET = new Set<string>(['error', 'uncertainty', 'priority', 'correction', 'dagger', 'gold_val', 'pseudo']);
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

export function buildFlywheelStudioUrl(
  projectId: number,
  mode: FlywheelMode,
  filename?: string
): string {
  const q = new URLSearchParams();
  q.set('status', 'all');
  q.set('from', 'flywheel');
  if (filename) q.set('file', filename);
  if (POOL_SET.has(mode)) q.set('pool', mode);
  if (SORT_SET.has(mode)) q.set('sort_by', mode);
  return `/annotate/${projectId}?${q.toString()}`;
}
