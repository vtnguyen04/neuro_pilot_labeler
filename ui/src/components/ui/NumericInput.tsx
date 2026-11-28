import React, { useEffect, useState } from 'react';
import { cn } from '../../lib/cn';

interface NumericInputProps {
  value: number | null | undefined;
  onCommit: (val: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  nullable?: boolean;
  fallback?: number;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}

/**
 * Controlled numeric input with local string draft state.
 * Allows clearing, negative signs, leading zeros, decimals, and multi-digit typing
 * without premature clamping or NaN corruption; commits on blur or Enter.
 */
export const NumericInput: React.FC<NumericInputProps> = ({
  value,
  onCommit,
  min,
  max,
  integer = false,
  nullable = false,
  fallback,
  placeholder,
  disabled = false,
  className,
  ariaLabel,
}) => {
  const formatVal = (v: number | null | undefined): string =>
    v === null || v === undefined || !Number.isFinite(v) ? '' : String(v);

  const [draft, setDraft] = useState<string>(() => formatVal(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(formatVal(value));
  }, [value, focused]);

  const commit = (raw: string) => {
    const trimmed = raw.trim();
    if (trimmed === '') {
      if (nullable) {
        onCommit(null);
        setDraft('');
      } else if (fallback !== undefined) {
        onCommit(fallback);
        setDraft(String(fallback));
      } else {
        setDraft(formatVal(value));
      }
      return;
    }

    const parsed = integer ? parseInt(trimmed, 10) : parseFloat(trimmed);
    if (!Number.isFinite(parsed)) {
      setDraft(formatVal(value));
      return;
    }

    let clamped = parsed;
    if (min !== undefined) clamped = Math.max(min, clamped);
    if (max !== undefined) clamped = Math.min(max, clamped);
    if (integer) clamped = Math.round(clamped);

    setDraft(String(clamped));
    if (clamped !== value) {
      onCommit(clamped);
    }
  };

  return (
    <input
      type="text"
      inputMode={integer ? 'numeric' : 'decimal'}
      value={draft}
      placeholder={placeholder}
      disabled={disabled}
      aria-label={ariaLabel}
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        const next = e.target.value;
        if (/^-?\d*\.?\d*$/.test(next)) {
          setDraft(next);
        }
      }}
      onBlur={() => {
        setFocused(false);
        commit(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit(draft);
          (e.currentTarget as HTMLInputElement).blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          setDraft(formatVal(value));
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
      className={cn('studio-input num font-mono text-[13px]', className)}
    />
  );
};
