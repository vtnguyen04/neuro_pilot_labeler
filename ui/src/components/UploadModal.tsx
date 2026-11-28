import {
  CheckCircle2,
  Compass,
  FileArchive,
  FolderArchive,
  ImagePlus,
  Loader2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import React, { useState } from 'react';
import { DrivingLogUploadTab } from './DrivingLogUploadTab';

interface UploadModalProps {
  projectId: number;
  onClose: () => void;
  onSuccess: () => void;
}

type UploadTab = 'images' | 'video' | 'driving_log' | 'folder' | 'export';

const TABS: { id: UploadTab; label: string; icon: React.FC<{ className?: string }> }[] = [
  { id: 'images', label: 'Images', icon: ImagePlus },
  { id: 'video', label: 'Video', icon: Video },
  { id: 'driving_log', label: '3D Driving Log', icon: Compass },
  { id: 'folder', label: 'Folder ZIP', icon: FolderArchive },
  { id: 'export', label: 'Import ZIP', icon: FileArchive },
];

export const UploadModal: React.FC<UploadModalProps> = ({ projectId, onClose, onSuccess }) => {
  const [activeTab, setActiveTab] = useState<UploadTab>('images');
  const [uploading, setUploading] = useState(false);
  const [status, setStatus] = useState<{ kind: 'idle' | 'ok' | 'err'; text: string }>({
    kind: 'idle',
    text: '',
  });
  const [sampleRate, setSampleRate] = useState(5);

  const submitForm = async (
    endpoint: string,
    formData: FormData,
    progressText: string,
    formatSuccess: (res: Record<string, unknown>) => string
  ) => {
    setUploading(true);
    setStatus({ kind: 'idle', text: progressText });
    try {
      const response = await fetch(endpoint, { method: 'POST', body: formData });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result?.detail || response.statusText);
      }
      setStatus({ kind: 'ok', text: formatSuccess(result) });
      setTimeout(() => {
        onSuccess();
        onClose();
      }, 1100);
    } catch (error) {
      setStatus({
        kind: 'err',
        text: `Upload failed: ${error instanceof Error ? error.message : String(error)}`,
      });
    } finally {
      setUploading(false);
    }
  };

  const handleImages = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const fd = new FormData();
    fd.append('project_id', String(projectId));
    for (let i = 0; i < files.length; i++) fd.append('files', files[i]);
    submitForm(
      '/api/v1/upload/images',
      fd,
      `Uploading ${files.length} images...`,
      (r) => `Uploaded ${r.uploaded_count ?? files.length} images successfully.`
    );
  };

  const handleSingleFile = (
    e: React.ChangeEvent<HTMLInputElement>,
    endpoint: string,
    progressText: string,
    formatSuccess: (r: Record<string, unknown>) => string,
    extra?: Record<string, string>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('project_id', String(projectId));
    if (extra) Object.entries(extra).forEach(([k, v]) => fd.append(k, v));
    fd.append('file', file);
    submitForm(endpoint, fd, progressText, formatSuccess);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl bg-[#11151d] border border-white/15 rounded-xl overflow-hidden shadow-2xl">
        <header className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-blue-600/20 text-blue-400 flex items-center justify-center">
              <Upload className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-white">Ingest Driving Data</h2>
              <p className="text-[13px] text-slate-400">
                Add camera frames, extract frames from dashcam video, or import labeled archives.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        <div className="grid grid-cols-5 border-b border-white/10 bg-[#0b0d12]/60">
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-3 px-3 flex items-center justify-center gap-2 text-[13px] font-medium border-b-2 transition-colors ${
                  active
                    ? 'border-blue-500 text-white bg-white/[0.03]'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <tab.icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="p-6 space-y-5">
          {activeTab === 'images' && (
            <Dropzone
              title="Upload Camera Frames"
              description="Select one or more JPG, PNG, or BMP road images."
              accept="image/*"
              multiple
              onChange={handleImages}
              disabled={uploading}
            />
          )}

          {activeTab === 'video' && (
            <div className="space-y-4">
              <div className="p-4 rounded-lg bg-[#171c27] border border-white/10 space-y-2">
                <div className="flex justify-between items-center text-sm">
                  <span className="font-medium text-slate-200">Frame Sampling Rate</span>
                  <span className="font-mono text-blue-400 font-semibold">{sampleRate} fps</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={30}
                  value={sampleRate}
                  onChange={(e) => setSampleRate(parseInt(e.target.value, 10))}
                  disabled={uploading}
                  className="w-full accent-blue-500 cursor-pointer"
                />
                <p className="text-[13px] text-slate-400">
                  Extracts {sampleRate} sequential frames per second for temporal annotation.
                </p>
              </div>
              <Dropzone
                title="Upload Dashcam Video"
                description="Supports MP4, AVI, or MOV driving recordings."
                accept="video/*"
                disabled={uploading}
                onChange={(e) =>
                  handleSingleFile(
                    e,
                    '/api/v1/upload/video',
                    `Extracting frames at ${sampleRate} fps...`,
                    (r) => `Extracted ${r.extracted_count} frames from ${r.total_frames} total.`,
                    { sample_rate: String(sampleRate) }
                  )
                }
              />
            </div>
          )}

          {activeTab === 'driving_log' && (
            <DrivingLogUploadTab
              projectId={projectId}
              disabled={uploading}
              onSubmit={submitForm}
            />
          )}

          {activeTab === 'folder' && (
            <Dropzone
              title="Upload Image Archive (ZIP)"
              description="ZIP archive containing raw road frames (automatically filtered)."
              accept=".zip"
              disabled={uploading}
              onChange={(e) =>
                handleSingleFile(
                  e,
                  '/api/v1/upload/folder',
                  'Extracting images from ZIP archive...',
                  (r) => `Imported ${r.uploaded_count} images from ZIP.`
                )
              }
            />
          )}

          {activeTab === 'export' && (
            <Dropzone
              title="Import Labeled Dataset Archive"
              description="Import a previously exported ZIP containing images and labels."
              accept=".zip"
              disabled={uploading}
              onChange={(e) =>
                handleSingleFile(
                  e,
                  '/api/v1/upload/export',
                  'Importing labeled samples...',
                  (r) => `Imported ${r.imported_count} labeled samples.`
                )
              }
            />
          )}

          {status.text && (
            <div
              className={`p-3.5 rounded-lg border flex items-center gap-3 text-sm ${
                status.kind === 'err'
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                  : status.kind === 'ok'
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                    : 'border-white/10 bg-[#171c27] text-slate-200'
              }`}
            >
              {uploading && <Loader2 className="w-4 h-4 text-blue-400 animate-spin shrink-0" />}
              {status.kind === 'ok' && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
              <span>{status.text}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface DropzoneProps {
  title: string;
  description: string;
  accept: string;
  multiple?: boolean;
  disabled: boolean;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

const Dropzone: React.FC<DropzoneProps> = ({
  title,
  description,
  accept,
  multiple,
  disabled,
  onChange,
}) => (
  <div className="space-y-3">
    <div>
      <h3 className="text-base font-semibold text-white">{title}</h3>
      <p className="text-[13px] text-slate-400">{description}</p>
    </div>
    <label className="block">
      <div className="border-2 border-dashed border-white/15 rounded-xl p-10 text-center bg-[#0b0d12]/50 hover:border-blue-500/50 hover:bg-blue-500/5 transition-colors cursor-pointer">
        <Upload className="w-10 h-10 text-slate-400 mx-auto mb-3" />
        <p className="text-sm font-medium text-slate-100">Click to select files</p>
        <p className="text-[13px] text-slate-500 mt-1">Accepted: {accept}</p>
      </div>
      <input
        type="file"
        accept={accept}
        multiple={multiple}
        onChange={onChange}
        disabled={disabled}
        className="hidden"
      />
    </label>
  </div>
);
