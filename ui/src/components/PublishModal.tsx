import { Check, Play, X } from 'lucide-react';
import React, { useState } from 'react';
import { ExportFormatInfo } from '../types';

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
  onClose: () => void;
  onPublish: (payload: PublishPayload) => void;
  isPublishing: boolean;
}

const RESIZE_PRESETS: { id: string; label: string; desc: string; w?: number; h?: number }[] = [
  { id: 'original', label: 'Original', desc: 'Keep native' },
  { id: '1024x512', label: '1024×512', desc: 'Wide road', w: 1024, h: 512 },
  { id: '640x640', label: '640×640', desc: 'YOLO det', w: 640, h: 640 },
  { id: '512x256', label: '512×256', desc: 'Openpilot', w: 512, h: 256 },
  { id: '320x320', label: '320×320', desc: 'Edge fast', w: 320, h: 320 },
];

export const PublishModal: React.FC<PublishModalProps> = ({
  isOpen,
  formats,
  onClose,
  onPublish,
  isPublishing,
}) => {
  const [name, setName] = useState('v1');
  const [description, setDescription] = useState('');
  const [exportFormat, setExportFormat] = useState('yolo_e2e');
  const [ratios, setRatios] = useState({ train: 0.8, val: 0.1, test: 0.1 });
  const [resizeId, setResizeId] = useState('original');

  if (!isOpen) return null;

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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-2xl bg-[#11151d] border border-white/15 rounded-xl shadow-2xl overflow-hidden">
        <header className="px-6 py-4 border-b border-white/10 flex justify-between items-center">
          <div>
            <h2 className="text-lg font-semibold text-white">Export Dataset Snapshot</h2>
            <p className="text-[13px] text-slate-400">
              Package labeled frames in a self-driving training format with train/val/test splits.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        <div className="p-6 space-y-5 max-h-[72vh] overflow-y-auto studio-scrollbar">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-200">Version Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. baseline_v1"
                className="studio-input w-full font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-200">Notes</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional release notes"
                className="studio-input w-full"
              />
            </div>
          </div>

          {/* 6 Plugin Export Formats */}
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-200">Export Format</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {formats.map((fmt) => {
                const active = exportFormat === fmt.id;
                return (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => setExportFormat(fmt.id)}
                    className={`p-3 rounded-lg border text-left transition-colors ${
                      active
                        ? 'border-blue-500 bg-blue-500/10 text-white'
                        : 'border-white/10 bg-[#171c27] text-slate-300 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{fmt.name}</span>
                      {active && <Check className="w-4 h-4 text-blue-400 shrink-0" />}
                    </div>
                    <p className="text-[13px] text-slate-400 mt-0.5">{fmt.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Split Ratios */}
          <div className="space-y-3">
            <label className="text-sm font-medium text-slate-200">Dataset Split Ratios</label>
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
                    <span className="text-slate-300">{item.label}</span>
                    <span className="font-mono text-white">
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
            <div className="h-2.5 w-full bg-white/10 rounded-full overflow-hidden flex">
              <div style={{ width: `${ratios.train * 100}%` }} className="bg-blue-500" />
              <div style={{ width: `${ratios.val * 100}%` }} className="bg-emerald-500" />
              <div style={{ width: `${ratios.test * 100}%` }} className="bg-amber-500" />
            </div>
          </div>

          {/* Resize Presets */}
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-200">Output Resolution</label>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {RESIZE_PRESETS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setResizeId(opt.id)}
                  className={`px-3 py-2 rounded-lg border text-left transition-colors ${
                    resizeId === opt.id
                      ? 'border-blue-500 bg-blue-500/15 text-white'
                      : 'border-white/10 bg-[#171c27] text-slate-300 hover:border-white/25'
                  }`}
                >
                  <div className="text-[13px] font-semibold font-mono">{opt.label}</div>
                  <div className="text-[13px] text-slate-400">{opt.desc}</div>
                </button>
              ))}
            </div>
          </div>
        </div>

        <footer className="px-6 py-4 bg-[#0b0d12]/40 border-t border-white/10 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-white/15 text-sm text-slate-300 hover:bg-white/5"
          >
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
            className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-semibold text-white flex items-center gap-2 disabled:opacity-40"
          >
            <Play className="w-4 h-4 fill-current" />
            {isPublishing ? 'Exporting...' : 'Create Snapshot'}
          </button>
        </footer>
      </div>
    </div>
  );
};
