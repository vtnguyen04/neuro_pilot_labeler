import { AlertTriangle } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { ModalShell } from './ModalShell';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  details?: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'primary';
  requireText?: string;
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  details,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  requireText,
  busy = false,
  onConfirm,
  onCancel,
}) => {
  const [typed, setTyped] = useState('');

  useEffect(() => {
    if (open) setTyped('');
  }, [open]);

  const canConfirm = !busy && (!requireText || typed.trim() === requireText);

  return (
    <ModalShell
      open={open}
      onClose={onCancel}
      title={title}
      maxWidthClass="max-w-md"
      icon={
        <AlertTriangle
          className={variant === 'danger' ? 'w-4 h-4 text-rose-400' : 'w-4 h-4 text-blue-400'}
        />
      }
      footer={
        <>
          <button type="button" onClick={onCancel} disabled={busy} className="btn-secondary">
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={() => onConfirm()}
            className={variant === 'danger' ? 'btn-danger' : 'btn-primary'}
          >
            {busy ? 'Working...' : confirmLabel}
          </button>
        </>
      }
    >
      <div className="p-5 space-y-4">
        <p className="text-[14px] text-zinc-300 leading-relaxed">{description}</p>
        {details && details.length > 0 && (
          <div className="p-3 rounded-lg bg-[#101114] border border-white/[0.08] space-y-1.5">
            {details.map((line, i) => (
              <div key={i} className="text-[13px] font-mono text-zinc-300">
                {line}
              </div>
            ))}
          </div>
        )}
        {requireText && (
          <div className="space-y-1.5">
            <label className="text-[13px] text-zinc-400 block">
              Type <span className="font-mono font-semibold text-zinc-100">{requireText}</span> to
              confirm
            </label>
            <input
              type="text"
              autoFocus
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && canConfirm) {
                  e.preventDefault();
                  onConfirm();
                }
              }}
              placeholder={requireText}
              className="studio-input w-full font-mono"
            />
          </div>
        )}
      </div>
    </ModalShell>
  );
};
