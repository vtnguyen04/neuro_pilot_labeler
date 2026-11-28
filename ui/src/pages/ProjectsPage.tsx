import {
  ArrowUpRight,
  Check,
  Folder,
  FolderPlus,
  GitMerge,
  Layers,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { API } from '../api';
import { MainLayout } from '../components/layout/MainLayout';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ModalShell } from '../components/ui/ModalShell';
import { useToast } from '../components/ui/Toast';
import { Project, ProjectPreset } from '../types';

function formatDate(raw?: string | null): string {
  if (!raw) return '—';
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
}

export const ProjectsPage: React.FC = () => {
  const { toast } = useToast();
  const navigate = useNavigate();

  const [projects, setProjects] = useState<Project[]>([]);
  const [presets, setPresets] = useState<ProjectPreset[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [pageError, setPageError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [selectedPreset, setSelectedPreset] = useState('full_autonomous');
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState<string | null>(null);

  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeIds, setMergeIds] = useState<Set<number>>(new Set());
  const [mergeName, setMergeName] = useState('');
  const [merging, setMerging] = useState(false);
  const [mergeErr, setMergeErr] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setPageError(null);
    try {
      const [projList, presetList] = await Promise.all([
        API.labels.getProjects(),
        API.labels.getPresets(),
      ]);
      setProjects(projList);
      setPresets(presetList);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'Failed to load projects');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q) ||
        (p.preset || '').toLowerCase().includes(q)
    );
  }, [projects, search]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    setCreateErr(null);
    try {
      await API.labels.createProject({
        name: newName.trim(),
        description: newDesc.trim() || undefined,
        preset: selectedPreset,
      });
      await loadAll();
      toast(`Created project "${newName.trim()}".`, 'success');
      setNewName('');
      setNewDesc('');
      setCreateOpen(false);
    } catch (err) {
      setCreateErr(err instanceof Error ? err.message : 'Failed to create project');
    } finally {
      setCreating(false);
    }
  };

  const handleMerge = async () => {
    if (mergeIds.size < 2 || !mergeName.trim()) return;
    setMerging(true);
    setMergeErr(null);
    try {
      await API.labels.mergeProjects(Array.from(mergeIds), mergeName.trim());
      await loadAll();
      toast(`Merged ${mergeIds.size} projects into "${mergeName.trim()}".`, 'success');
      setMergeOpen(false);
      setMergeIds(new Set());
      setMergeName('');
    } catch (err) {
      setMergeErr(err instanceof Error ? err.message : 'Failed to merge projects');
    } finally {
      setMerging(false);
    }
  };

  const confirmDeleteProject = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await API.labels.deleteProject(deleteTarget.id);
      toast(`Deleted project "${deleteTarget.name}".`, 'success');
      setDeleteTarget(null);
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to delete project', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <MainLayout>
      <div className="p-6 max-w-6xl mx-auto space-y-5">
        <header className="flex flex-wrap justify-between items-center gap-4 pb-4 border-b border-white/[0.08]">
          <div>
            <h1 className="text-[22px] font-semibold text-zinc-100 tracking-tight">Projects</h1>
            <p className="text-[13px] text-zinc-400 mt-0.5">
              Multi-task autonomous driving datasets for perception, lanes, polygons, and planning.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setMergeErr(null);
                setMergeOpen(true);
              }}
              disabled={projects.length < 2}
              className="btn-secondary"
            >
              <GitMerge className="w-4 h-4" />
              Merge Projects
            </button>
            <button
              type="button"
              onClick={() => {
                setCreateErr(null);
                setCreateOpen(true);
              }}
              className="btn-primary"
            >
              <Plus className="w-4 h-4" />
              New Project
            </button>
          </div>
        </header>

        {pageError && (
          <div className="p-3.5 rounded-lg border border-rose-500/35 bg-rose-500/10 text-[13px] text-rose-200 flex items-center justify-between gap-3">
            <span>{pageError}</span>
            <button type="button" onClick={loadAll} className="btn-secondary py-1">
              Retry
            </button>
          </div>
        )}

        <div className="flex items-center gap-2.5 px-3 py-2 rounded-lg bg-[#14161a] border border-white/[0.09]">
          <Search className="w-4 h-4 text-zinc-500 shrink-0" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter projects by name, description, or preset..."
            className="w-full bg-transparent text-[13px] text-zinc-100 placeholder:text-zinc-500 outline-none"
          />
          <span className="text-[13px] font-mono num text-zinc-500 shrink-0">
            {filteredProjects.length} / {projects.length}
          </span>
        </div>

        {loading ? (
          <div className="py-20 text-center text-[13px] text-zinc-400">Loading projects...</div>
        ) : filteredProjects.length === 0 ? (
          <div className="py-16 rounded-xl border border-dashed border-white/[0.12] bg-[#14161a]/50 flex flex-col items-center justify-center gap-3 text-center px-6">
            <FolderPlus className="w-9 h-9 text-zinc-500" />
            <div>
              <p className="text-[15px] font-medium text-zinc-200">
                {projects.length === 0 ? 'No projects yet' : 'No projects match your filter'}
              </p>
              <p className="text-[13px] text-zinc-400 mt-1">
                {projects.length === 0
                  ? 'Create a self-driving project from a preset to start ingesting frames.'
                  : 'Clear the search bar to see all projects.'}
              </p>
            </div>
            {projects.length === 0 && (
              <button type="button" onClick={() => setCreateOpen(true)} className="btn-primary mt-1">
                <Plus className="w-4 h-4" />
                Create First Project
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredProjects.map((proj) => {
              const total = proj.sample_count ?? 0;
              const labeled = proj.labeled_count ?? 0;
              const pct = total > 0 ? Math.round((labeled / total) * 100) : 0;
              return (
                <div
                  key={proj.id}
                  onClick={() => navigate(`/dataset/${proj.id}`)}
                  className="studio-card p-4 cursor-pointer hover:border-white/[0.18] hover:bg-[#171a20] transition-colors flex flex-col justify-between gap-3.5 group"
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-[#1b1e24] border border-white/[0.08] text-blue-400 flex items-center justify-center shrink-0">
                        <Folder className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-[15px] font-semibold text-zinc-100 group-hover:text-white truncate">
                          {proj.name}
                        </h3>
                        <span className="text-[13px] font-mono text-zinc-500">
                          {proj.preset || 'full_autonomous'}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteTarget(proj);
                      }}
                      aria-label={`Delete ${proj.name}`}
                      className="p-1.5 rounded-lg text-zinc-500 opacity-70 hover:opacity-100 hover:text-rose-400 hover:bg-rose-500/10 transition-colors shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {proj.description && (
                    <p className="text-[13px] text-zinc-400 line-clamp-2 leading-relaxed">
                      {proj.description}
                    </p>
                  )}

                  <div className="flex flex-wrap gap-1.5">
                    {(proj.modes || []).map((m) => (
                      <span
                        key={m}
                        className="px-2 py-0.5 rounded bg-[#101114] border border-white/[0.08] text-[13px] text-zinc-300 capitalize"
                      >
                        {m}
                      </span>
                    ))}
                  </div>

                  <div className="space-y-2 pt-2.5 border-t border-white/[0.07]">
                    <div className="flex justify-between text-[13px]">
                      <span className="text-zinc-400 flex items-center gap-1.5 num">
                        <Layers className="w-3.5 h-3.5 text-zinc-500" />
                        {labeled.toLocaleString()} / {total.toLocaleString()} labeled
                      </span>
                      <span className="font-mono num text-emerald-400">{pct}%</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                      <div
                        className="h-full bg-blue-500 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[13px] text-zinc-500 pt-0.5">
                      <span className="num">
                        {proj.classes.length} classes · {formatDate(proj.created_at)}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/annotate/${proj.id}`);
                        }}
                        className="text-blue-400 hover:text-blue-300 font-medium flex items-center gap-0.5 opacity-85 group-hover:opacity-100"
                      >
                        <span>Annotate</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Create Project Modal */}
      <ModalShell
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Self-Driving Project"
        subtitle="Select a preset to initialize annotation modes, object classes, and driving commands."
        icon={<FolderPlus className="w-4 h-4 text-blue-400" />}
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button
              type="submit"
              form="create-project-form"
              disabled={creating || !newName.trim()}
              className="btn-primary"
            >
              {creating ? 'Creating...' : 'Create Project'}
            </button>
          </>
        }
      >
        <form id="create-project-form" onSubmit={handleCreate} className="p-5 space-y-5">
          {createErr && (
            <div className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/35 text-[13px] text-rose-200">
              {createErr}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-[13px] font-medium text-zinc-200">Project Name</label>
              <input
                required
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. urban_hanoi_e2e"
                className="studio-input w-full"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-[13px] font-medium text-zinc-200">Description</label>
              <input
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Optional notes on camera / route"
                className="studio-input w-full"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-[13px] font-medium text-zinc-200">Preset Template</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {presets.map((preset) => {
                const active = selectedPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setSelectedPreset(preset.id)}
                    className={`p-3.5 rounded-lg border text-left transition-colors ${
                      active
                        ? 'border-blue-500/70 bg-blue-500/10 text-zinc-100'
                        : 'border-white/[0.09] bg-[#1b1e24] text-zinc-300 hover:border-white/[0.18]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[14px] font-semibold">{preset.name}</span>
                      {active && <Check className="w-4 h-4 text-blue-400 shrink-0" />}
                    </div>
                    <p className="text-[13px] text-zinc-400 mt-1 leading-snug">
                      {preset.description}
                    </p>
                    <div className="flex flex-wrap gap-1 mt-2">
                      {preset.modes.map((m) => (
                        <span
                          key={m}
                          className="px-2 py-0.5 rounded bg-[#101114] text-[13px] text-zinc-300 capitalize"
                        >
                          {m}
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </form>
      </ModalShell>

      {/* Merge Projects Modal */}
      <ModalShell
        open={mergeOpen}
        onClose={() => setMergeOpen(false)}
        title="Merge Projects"
        subtitle="Combine frames and automatically unify classes, commands, and label indices."
        icon={<GitMerge className="w-4 h-4 text-blue-400" />}
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button type="button" onClick={() => setMergeOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button
              type="button"
              onClick={handleMerge}
              disabled={merging || mergeIds.size < 2 || !mergeName.trim()}
              className="btn-primary"
            >
              {merging ? 'Merging...' : 'Merge Selected'}
            </button>
          </>
        }
      >
        <div className="p-5 space-y-4">
          {mergeErr && (
            <div className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/35 text-[13px] text-rose-200">
              {mergeErr}
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-[13px] font-medium text-zinc-200">Unified Project Name</label>
            <input
              autoFocus
              value={mergeName}
              onChange={(e) => setMergeName(e.target.value)}
              placeholder="unified_driving_v1"
              className="studio-input w-full"
            />
          </div>

          <div className="space-y-2">
            <label className="text-[13px] font-medium text-zinc-200">
              Select Source Projects ({mergeIds.size} selected)
            </label>
            <div className="space-y-1.5 max-h-56 overflow-y-auto studio-scrollbar pr-1">
              {projects.map((p) => {
                const checked = mergeIds.has(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      const next = new Set(mergeIds);
                      if (checked) next.delete(p.id);
                      else next.add(p.id);
                      setMergeIds(next);
                    }}
                    className={`w-full px-3 py-2 rounded-lg border flex items-center justify-between text-[13px] transition-colors ${
                      checked
                        ? 'border-blue-500/70 bg-blue-500/15 text-zinc-100'
                        : 'border-white/[0.08] bg-[#1b1e24] text-zinc-300 hover:bg-[#232730]'
                    }`}
                  >
                    <span className="font-medium truncate">{p.name}</span>
                    <span className="font-mono num text-zinc-400">
                      {(p.sample_count ?? 0).toLocaleString()} frames
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </ModalShell>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete Project Permanently"
        description={
          deleteTarget
            ? `Delete "${deleteTarget.name}" along with all ${(deleteTarget.sample_count ?? 0).toLocaleString()} frames and annotations? This cannot be undone.`
            : ''
        }
        requireText="DELETE"
        confirmLabel="Delete Project"
        variant="danger"
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDeleteProject}
      />
    </MainLayout>
  );
};
