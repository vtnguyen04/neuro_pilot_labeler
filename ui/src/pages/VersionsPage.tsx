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
import { ExportFormatInfo, Version } from '../types';

export const VersionsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const projectId = id ? parseInt(id, 10) : 1;

  const [versions, setVersions] = useState<Version[]>([]);
  const [formats, setFormats] = useState<ExportFormatInfo[]>([]);
  const [isPublishing, setIsPublishing] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = useCallback(() => {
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
    setErrorMsg(null);
    try {
      await API.labels.publish({ project_id: projectId, ...payload });
      loadData();
      setIsModalOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setIsPublishing(false);
    }
  };

  const handleDelete = async (versionId: number) => {
    if (!confirm('Delete this exported snapshot and its files on disk?')) return;
    try {
      await API.labels.deleteVersion(versionId);
      loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Deletion failed');
    }
  };

  const formatName = (fmtId?: string) => {
    const found = formats.find((f) => f.id === fmtId);
    return found ? found.name : fmtId || 'YOLO E2E';
  };

  return (
    <MainLayout>
      <div className="p-8 max-w-5xl mx-auto space-y-6">
        <header className="flex flex-wrap justify-between items-center gap-4 pb-5 border-b border-white/10">
          <div>
            <h1 className="text-2xl font-semibold text-white">Versions & Dataset Export</h1>
            <p className="text-sm text-slate-400 mt-1">
              Build reproducible train/val/test snapshots in YOLO, NeuroPilot E2E, COCO, or CULane
              format.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            disabled={isPublishing}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-semibold text-white flex items-center gap-2 disabled:opacity-40"
          >
            <Plus className="w-4 h-4" />
            {isPublishing ? 'Exporting...' : 'New Export Snapshot'}
          </button>
        </header>

        {errorMsg && (
          <div className="p-3.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-sm text-rose-200">
            {errorMsg}
          </div>
        )}

        <div className="space-y-3">
          {versions.length > 0 ? (
            versions.map((v, idx) => (
              <div
                key={v.id ?? idx}
                className="studio-card p-5 flex flex-wrap items-center justify-between gap-4 hover:border-white/20 transition-colors"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-12 h-12 rounded-lg bg-blue-600/15 border border-blue-500/30 text-blue-300 flex flex-col items-center justify-center shrink-0">
                    <span className="text-[13px] font-mono font-semibold">v{v.id}</span>
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="text-base font-semibold text-white">{v.name}</h3>
                      <span className="px-2.5 py-0.5 rounded bg-[#0b0d12] border border-white/10 text-[13px] font-mono text-emerald-300">
                        {formatName(v.export_format)}
                      </span>
                    </div>
                    {v.description && (
                      <p className="text-[13px] text-slate-400 mt-0.5">{v.description}</p>
                    )}
                    <div className="flex flex-wrap gap-5 text-[13px] text-slate-400 mt-1.5">
                      <span className="flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5" />
                        {new Date(v.created_at).toLocaleString()}
                      </span>
                      <span className="flex items-center gap-1.5">
                        <Database className="w-3.5 h-3.5" />
                        {v.sample_count.toLocaleString()} frames
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <a
                    href={API.labels.downloadVersion(v.id)}
                    className="px-3.5 py-2 rounded-lg border border-white/15 bg-[#0b0d12] hover:bg-blue-600 hover:border-blue-500 text-sm font-medium text-slate-200 hover:text-white flex items-center gap-2 transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    Download ZIP
                  </a>
                  <button
                    type="button"
                    onClick={() => handleDelete(v.id)}
                    aria-label="Delete version"
                    className="p-2 rounded-lg border border-white/10 text-slate-400 hover:text-rose-400 hover:border-rose-500/40 hover:bg-rose-500/10 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          ) : (
            <div className="py-16 rounded-xl border-2 border-dashed border-white/10 flex flex-col items-center justify-center text-slate-400 gap-2">
              <HistoryIcon className="w-10 h-10 text-slate-600" />
              <p className="text-base font-medium text-slate-300">No dataset exports yet</p>
              <p className="text-[13px] text-slate-500">
                Create a version snapshot to package labeled frames for training.
              </p>
            </div>
          )}
        </div>
      </div>

      <PublishModal
        isOpen={isModalOpen}
        formats={formats}
        onClose={() => setIsModalOpen(false)}
        onPublish={handlePublish}
        isPublishing={isPublishing}
      />
    </MainLayout>
  );
};
