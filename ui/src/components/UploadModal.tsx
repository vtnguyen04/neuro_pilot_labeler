import {
  CheckCircle2,
  Compass,
  FileArchive,
  FolderArchive,
  ImagePlus,
  Loader2,
  Upload,
  Video,
} from 'lucide-react';
import React, { useState } from 'react';
import { DrivingLogUploadTab } from './DrivingLogUploadTab';
import { ModalShell } from './ui/ModalShell';

interface UploadModalProps {
  projectId: number;
  onClose: () => void;
  onSuccess: () => void;
}

type UploadTab = 'images' | 'video' | 'driving_log' | 'folder' | 'export';

const TABS: { id: UploadTab; label: string; icon: React.FC<{ className?: string }> }[] = [
  { id: 'images', label: 'Images', icon: ImagePlus },
  { id: 'video', label: 'Video', icon: Video },
  { id: 'driving_log', label: '3D Log', icon: Compass },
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
      const rawText = await response.text();
      let result: Record<string, unknown> = {};
      if (rawText) {
        try {
          result = JSON.parse(rawText);
        } catch {
          result = { detail: rawText.slice(0, 200) };
        }
      }
      if (!response.ok) {
        const msg =
          typeof result.detail === 'string'
            ? result.detail
            : Array.isArray(result.detail)
              ? result.detail
                  .map((d: { msg?: string }) => d?.msg || JSON.stringify(d))
                  .join('; ')
              : response.statusText || `HTTP ${response.status}`;
        throw new Error(msg);
      }
      setStatus({ kind: 'ok', text: formatSuccess(result) });
      window.setTimeout(() => {
        onSuccess();
        onClose();
      }, 950);
    } catch (error) {
      setStatus({
        kind: 'err',
        text: `Upload failed: ${error instanceof Error ? error.message : String(error)}`,
      });
    } finally {
      setUploading(false);
    }
  };

  const handleImagesFiles = (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    const fd = new FormData();
    fd.append('project_id', String(projectId));
    arr.forEach((f) => fd.append('files', f));
    submitForm(
      '/api/v1/upload/images',
      fd,
      `Uploading ${arr.length} image${arr.length > 1 ? 's' : ''}...`,
      (r) => `Uploaded ${r.uploaded_count ?? arr.length} images successfully.`
    );
  };

  const handleSingleFileList = (
    files: FileList | File[],
    endpoint: string,
    progressText: string,
    formatSuccess: (r: Record<string, unknown>) => string,
    extra?: Record<string, string>
  ) => {
    const file = Array.from(files)[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('project_id', String(projectId));
    if (extra) Object.entries(extra).forEach(([k, v]) => fd.append(k, v));
    fd.append('file', file);
    submitForm(endpoint, fd, progressText, formatSuccess);
  };

  return (
    <ModalShell
      open
      onClose={() => {
        if (!uploading) onClose();
      }}
      title="Ingest Driving Data"
      subtitle="Add camera frames, extract frames from dashcam video, or import labeled archives."
      icon={<Upload className="w-4 h-4 text-blue-400" />}
      maxWidthClass="max-w-2xl"
    >
      <div className="px-5 pt-3 pb-2 border-b border-white/[0.08] bg-[#101114]/60">
        <div className="grid grid-cols-5 p-0.5 rounded-lg bg-[#0a0b0d] border border-white/[0.08]">
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-1.5 px-2 rounded-md flex items-center justify-center gap-1.5 text-[13px] font-medium transition-colors ${
                  active
                    ? 'bg-[#232730] text-zinc-100 shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <tab.icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="p-5 space-y-4">
        {activeTab === 'images' && (
          <Dropzone
            title="Upload Camera Frames"
            description="Drag & drop or browse JPG, PNG, or BMP road images."
            accept="image/*"
            multiple
            onFiles={handleImagesFiles}
            disabled={uploading}
          />
        )}

        {activeTab === 'video' && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-lg bg-[#1b1e24] border border-white/[0.08] space-y-2">
              <div className="flex justify-between items-center text-[13px]">
                <span className="font-medium text-zinc-200">Frame Sampling Rate</span>
                <span className="font-mono num text-blue-400 font-semibold">{sampleRate} fps</span>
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
              <p className="text-[13px] text-zinc-400">
                Extracts {sampleRate} sequential frames per second for temporal annotation.
              </p>
            </div>
            <Dropzone
              title="Upload Dashcam Video"
              description="Supports MP4, AVI, or MOV driving recordings."
              accept="video/*"
              disabled={uploading}
              onFiles={(files) =>
                handleSingleFileList(
                  files,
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
            description="ZIP archive containing raw road frames."
            accept=".zip"
            disabled={uploading}
            onFiles={(files) =>
              handleSingleFileList(
                files,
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
            onFiles={(files) =>
              handleSingleFileList(
                files,
                '/api/v1/upload/export',
                'Importing labeled samples...',
                (r) => `Imported ${r.imported_count} labeled samples.`
              )
            }
          />
        )}

        {status.text && (
          <div
            className={`p-3 rounded-lg border flex items-center gap-2.5 text-[13px] ${
              status.kind === 'err'
                ? 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                : status.kind === 'ok'
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                  : 'border-white/[0.1] bg-[#1b1e24] text-zinc-200'
            }`}
          >
            {uploading && <Loader2 className="w-4 h-4 text-blue-400 animate-spin shrink-0" />}
            {status.kind === 'ok' && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
            <span>{status.text}</span>
          </div>
        )}
      </div>
    </ModalShell>
  );
};

interface DropzoneProps {
  title: string;
  description: string;
  accept: string;
  multiple?: boolean;
  disabled: boolean;
  onFiles: (files: FileList | File[]) => void;
}

const Dropzone: React.FC<DropzoneProps> = ({
  title,
  description,
  accept,
  multiple,
  disabled,
  onFiles,
}) => {
  const [dragOver, setDragOver] = useState(false);

  return (
    <div className="space-y-2.5">
      <div>
        <h3 className="text-[14px] font-semibold text-zinc-100">{title}</h3>
        <p className="text-[13px] text-zinc-400">{description}</p>
      </div>
      <label
        className="block"
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (disabled) return;
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            onFiles(e.dataTransfer.files);
          }
        }}
      >
        <div
          className={`border-2 border-dashed rounded-xl p-9 text-center transition-colors cursor-pointer ${
            dragOver
              ? 'border-blue-500 bg-blue-500/10'
              : 'border-white/[0.14] bg-[#101114]/70 hover:border-blue-500/50 hover:bg-blue-500/[0.04]'
          }`}
        >
          <Upload className="w-8 h-8 text-zinc-400 mx-auto mb-2.5" />
          <p className="text-[14px] font-medium text-zinc-100">
            Drop files here or click to browse
          </p>
          <p className="text-[13px] text-zinc-500 mt-1">Accepted: {accept}</p>
        </div>
        <input
          type="file"
          accept={accept}
          multiple={multiple}
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onFiles(e.target.files);
              e.target.value = '';
            }
          }}
          disabled={disabled}
          className="hidden"
        />
      </label>
    </div>
  );
};
