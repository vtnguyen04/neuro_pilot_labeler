import { Check, Package, Play } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { ExportFormatInfo } from '../types';
import { ModalShell } from './ui/ModalShell';

export interface PublishPayload {
  name: string;
  description?: string;
  train_ratio: number;
  val_ratio: number;
  test_ratio: number;
  resize_width?: number;
  resize_height?: number;
  export_format: string;
}

interface PublishModalProps {
  isOpen: boolean;
  formats: ExportFormatInfo[];
  errorMsg?: string | null;
  onClose: () => void;
  onPublish: (payload: PublishPayload) => void;
  isPublishing: boolean;
}

const RESIZE_PRESETS: { id: string; label: string; desc: string; w?: number; h?: number }[] = [
  { id: 'original', label: 'Original', desc: 'Native' },
  { id: '1024x512', label: '1024×512', desc: 'Wide road', w: 1024, h: 512 },
  { id: '640x640', label: '640×640', desc: 'YOLO det', w: 640, h: 640 },
  { id: '512x256', label: '512×256', desc: 'Openpilot', w: 512, h: 256 },
  { id: '320x320', label: '320×320', desc: 'Edge fast', w: 320, h: 320 },
];

const SPLIT_PRESETS: { label: string; train: number; val: number; test: number }[] = [
  { label: '80 / 10 / 10', train: 0.8, val: 0.1, test: 0.1 },
  { label: '70 / 20 / 10', train: 0.7, val: 0.2, test: 0.1 },
  { label: '90 / 10 / 0', train: 0.9, val: 0.1, test: 0.0 },
];

export const PublishModal: React.FC<PublishModalProps> = ({
  isOpen,
  formats,
  errorMsg,
  onClose,
  onPublish,
  isPublishing,
}) => {
  const [name, setName] = useState('v1');
  const [description, setDescription] = useState('');
  const [exportFormat, setExportFormat] = useState('yolo_e2e');
  const [ratios, setRatios] = useState({ train: 0.8, val: 0.1, test: 0.1 });
  const [resizeId, setResizeId] = useState('original');

  useEffect(() => {
    if (isOpen) {
      setName('v1');
      setDescription('');
      setRatios({ train: 0.8, val: 0.1, test: 0.1 });
      setResizeId('original');
      if (formats.length > 0 && !formats.some((f) => f.id === exportFormat)) {
        setExportFormat(formats[0].id);
      }
    }
  }, [isOpen, formats, exportFormat]);

  const handleRatioChange = (key: 'train' | 'val' | 'test', value: number) => {
    const clamped = Math.max(0, Math.min(1, value));
    const remaining = 1 - clamped;
    const others = (['train', 'val', 'test'] as const).filter((k) => k !== key);
    const otherSum = ratios[others[0]] + ratios[others[1]];
    const d0 = otherSum > 0 ? (ratios[others[0]] / otherSum) * remaining : remaining / 2;
    const d1 = otherSum > 0 ? (ratios[others[1]] / otherSum) * remaining : remaining / 2;
    setRatios({ ...ratios, [key]: clamped, [others[0]]: d0, [others[1]]: d1 });
  };

  const total = ratios.train + ratios.val + ratios.test;
  const activeResize = RESIZE_PRESETS.find((r) => r.id === resizeId) || RESIZE_PRESETS[0];

  return (
    <ModalShell
      open={isOpen}
      onClose={onClose}
      title="Export Dataset Snapshot"
      subtitle="Package labeled frames with stratified train/val/test splits."
      icon={<Package className="w-4 h-4 text-blue-400" />}
      maxWidthClass="max-w-2xl"
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-secondary">
            Cancel
          </button>
          <button
            type="button"
            disabled={isPublishing || !name.trim() || Math.abs(total - 1) > 0.02}
            onClick={() =>
              onPublish({
                name: name.trim(),
                description: description.trim() || undefined,
                train_ratio: ratios.train,
                val_ratio: ratios.val,
                test_ratio: ratios.test,
                resize_width: activeResize.w,
                resize_height: activeResize.h,
                export_format: exportFormat,
              })
            }
            className="btn-primary"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {isPublishing ? 'Exporting...' : 'Create Snapshot'}
          </button>
        </>
      }
    >
      <div className="p-5 space-y-5">
        {errorMsg && (
          <div className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/35 text-[13px] text-rose-200">
            {errorMsg}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-[13px] font-medium text-zinc-200">Version Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. baseline_v1"
              className="studio-input w-full font-mono"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-[13px] font-medium text-zinc-200">Notes</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional release notes"
              className="studio-input w-full"
            />
          </div>
        </div>

        {/* Registered Export Formats */}
        <div className="space-y-2">
          <label className="text-[13px] font-medium text-zinc-200">
            Export Format ({formats.length})
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {formats.map((fmt) => {
              const active = exportFormat === fmt.id;
              return (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => setExportFormat(fmt.id)}
                  className={`p-3 rounded-lg border text-left transition-colors ${
                    active
                      ? 'border-blue-500/70 bg-blue-500/10 text-zinc-100'
                      : 'border-white/[0.08] bg-[#1b1e24] text-zinc-300 hover:border-white/[0.16]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold">{fmt.name}</span>
                    {active && <Check className="w-4 h-4 text-blue-400 shrink-0" />}
                  </div>
                  <p className="text-[13px] text-zinc-400 mt-0.5 leading-snug">{fmt.description}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Split Ratios + Quick Presets */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-[13px] font-medium text-zinc-200">Dataset Split Ratios</label>
            <div className="flex items-center gap-1.5">
              {SPLIT_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setRatios({ train: p.train, val: p.val, test: p.test })}
                  className="px-2 py-0.5 rounded bg-[#1b1e24] border border-white/[0.09] hover:border-white/[0.18] text-[13px] font-mono num text-zinc-300"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            {(
              [
                { label: 'Train', key: 'train', color: 'accent-blue-500' },
                { label: 'Val', key: 'val', color: 'accent-emerald-500' },
                { label: 'Test', key: 'test', color: 'accent-amber-500' },
              ] as const
            ).map((item) => (
              <div key={item.key} className="space-y-1.5">
                <div className="flex justify-between text-[13px]">
                  <span className="text-zinc-300">{item.label}</span>
                  <span className="font-mono num text-zinc-100">
                    {(ratios[item.key] * 100).toFixed(0)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={ratios[item.key]}
                  onChange={(e) => handleRatioChange(item.key, parseFloat(e.target.value))}
                  className={`w-full cursor-pointer ${item.color}`}
                />
              </div>
            ))}
          </div>
          <div className="h-2 w-full bg-white/[0.08] rounded-full overflow-hidden flex">
            <div style={{ width: `${ratios.train * 100}%` }} className="bg-blue-500" />
            <div style={{ width: `${ratios.val * 100}%` }} className="bg-emerald-500" />
            <div style={{ width: `${ratios.test * 100}%` }} className="bg-amber-500" />
          </div>
        </div>

        {/* Resize Presets */}
        <div className="space-y-2">
          <label className="text-[13px] font-medium text-zinc-200">Output Resolution</label>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {RESIZE_PRESETS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setResizeId(opt.id)}
                className={`px-2.5 py-2 rounded-lg border text-left transition-colors ${
                  resizeId === opt.id
                    ? 'border-blue-500/70 bg-blue-500/15 text-zinc-100'
                    : 'border-white/[0.08] bg-[#1b1e24] text-zinc-300 hover:border-white/[0.16]'
                }`}
              >
                <div className="text-[13px] font-semibold font-mono num">{opt.label}</div>
                <div className="text-[13px] text-zinc-400">{opt.desc}</div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </ModalShell>
  );
};
