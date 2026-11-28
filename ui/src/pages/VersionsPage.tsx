import {
  Calendar,
  Database,
  Download,
  History as HistoryIcon,
  Plus,
  Trash2,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { API } from '../api';
import { MainLayout } from '../components/layout/MainLayout';
import { PublishModal, PublishPayload } from '../components/PublishModal';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { useToast } from '../components/ui/Toast';
import { ExportFormatInfo, Version } from '../types';

function formatDateTime(raw?: string | null): string {
  if (!raw) return '—';
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

export const VersionsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const projectId = id ? parseInt(id, 10) : NaN;
  const { toast } = useToast();

  const [versions, setVersions] = useState<Version[]>([]);
  const [formats, setFormats] = useState<ExportFormatInfo[]>([]);
  const [isPublishing, setIsPublishing] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [publishErr, setPublishErr] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Version | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(() => {
    if (!Number.isFinite(projectId)) {
      setErrorMsg('Invalid project ID.');
      return;
    }
    setErrorMsg(null);
    Promise.all([API.labels.getVersions(projectId), API.labels.getExportFormats()])
      .then(([vList, fList]) => {
        setVersions(vList);
        setFormats(fList);
      })
      .catch((err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to load versions'));
  }, [projectId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handlePublish = async (payload: PublishPayload) => {
    setIsPublishing(true);
    setPublishErr(null);
    try {
      await API.labels.publish({ project_id: projectId, ...payload });
      toast(`Published snapshot "${payload.name}".`, 'success');
      loadData();
      setIsModalOpen(false);
    } catch (err) {
      setPublishErr(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setIsPublishing(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await API.labels.deleteVersion(deleteTarget.id);
      toast(`Deleted snapshot "${deleteTarget.name}".`, 'success');
      setDeleteTarget(null);
      loadData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Deletion failed', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const formatName = (fmtId?: string) => {
    const found = formats.find((f) => f.id === fmtId);
    return found ? found.name : fmtId || 'YOLO E2E';
  };

  return (
    <MainLayout>
      <div className="p-6 max-w-5xl mx-auto space-y-5">
        <header className="flex flex-wrap sm:flex-nowrap justify-between items-center gap-4 pb-4 border-b border-white/[0.08]">
          <div className="min-w-0">
            <h1 className="text-[22px] font-semibold text-zinc-100 tracking-tight">
              Versions &amp; Dataset Export
            </h1>
            <p className="text-[13px] text-zinc-400 mt-0.5">
              Package reproducible train/val/test snapshots in YOLO, NeuroPilot E2E, COCO, CULane,
              or Openpilot 3D Plan format.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setPublishErr(null);
              setIsModalOpen(true);
            }}
            disabled={isPublishing}
            className="btn-primary shrink-0"
          >
            <Plus className="w-4 h-4" />
            {isPublishing ? 'Exporting...' : 'New Snapshot'}
          </button>
        </header>

        {errorMsg && (
          <div className="p-3.5 rounded-lg border border-rose-500/35 bg-rose-500/10 text-[13px] text-rose-200 flex items-center justify-between gap-3">
            <span>{errorMsg}</span>
            <button type="button" onClick={loadData} className="btn-secondary py-1">
              Retry
            </button>
          </div>
        )}

        {versions.length > 0 ? (
          <div className="studio-card divide-y divide-white/[0.07] overflow-hidden">
            {versions.map((v, idx) => (
              <div
                key={v.id ?? idx}
                className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-4 hover:bg-white/[0.025] transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-lg bg-[#1b1e24] border border-white/[0.09] text-blue-300 flex items-center justify-center shrink-0 font-mono num text-[13px] font-semibold">
                    v{v.id}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[15px] font-semibold text-zinc-100">{v.name}</h3>
                      <span className="px-2 py-0.5 rounded bg-[#101114] border border-white/[0.09] text-[13px] font-mono text-emerald-300">
                        {formatName(v.export_format)}
                      </span>
                    </div>
                    {v.description && (
                      <p className="text-[13px] text-zinc-400 mt-0.5">{v.description}</p>
                    )}
                    <div className="flex flex-wrap gap-4 text-[13px] text-zinc-400 mt-1 num">
                      <span className="flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-zinc-500" />
                        {formatDateTime(v.created_at)}
                      </span>
                      <span className="flex items-center gap-1.5">
                        <Database className="w-3.5 h-3.5 text-zinc-500" />
                        {(v.sample_count ?? 0).toLocaleString()} frames
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <a href={API.labels.downloadVersion(v.id)} className="btn-secondary">
                    <Download className="w-4 h-4" />
                    Download ZIP
                  </a>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(v)}
                    aria-label={`Delete version ${v.name}`}
                    className="p-2 rounded-lg border border-white/[0.09] text-zinc-400 hover:text-rose-400 hover:border-rose-500/40 hover:bg-rose-500/10 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-16 rounded-xl border border-dashed border-white/[0.1] bg-[#14161a]/40 flex flex-col items-center justify-center text-zinc-400 gap-2 text-center px-6">
            <HistoryIcon className="w-9 h-9 text-zinc-600" />
            <p className="text-[15px] font-medium text-zinc-200">No dataset exports yet</p>
            <p className="text-[13px] text-zinc-400">
              Create a version snapshot to package labeled frames for training.
            </p>
          </div>
        )}
      </div>

      <PublishModal
        isOpen={isModalOpen}
        formats={formats}
        errorMsg={publishErr}
        onClose={() => setIsModalOpen(false)}
        onPublish={handlePublish}
        isPublishing={isPublishing}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete Export Snapshot"
        description={
          deleteTarget
            ? `Delete snapshot "${deleteTarget.name}" and its exported archive files on disk?`
            : ''
        }
        confirmLabel="Delete Snapshot"
        variant="danger"
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
    </MainLayout>
  );
};
