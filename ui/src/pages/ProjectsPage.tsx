import { Check, Folder, GitMerge, Layers, Plus, Search, Trash2, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { API } from '../api';
import { MainLayout } from '../components/layout/MainLayout';
import { Project, ProjectPreset } from '../types';

export const ProjectsPage: React.FC = () => {
  const [projects, setProjects] = useState<Project[]>([]);
  const [presets, setPresets] = useState<ProjectPreset[]>([]);
  const [search, setSearch] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [selectedPreset, setSelectedPreset] = useState('full_autonomous');
  const [creating, setCreating] = useState(false);

  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeIds, setMergeIds] = useState<Set<number>>(new Set());
  const [mergeName, setMergeName] = useState('');
  const [merging, setMerging] = useState(false);

  const navigate = useNavigate();

  const reloadProjects = async () => {
    const list = await API.labels.getProjects();
    setProjects(list);
  };

  useEffect(() => {
    Promise.all([API.labels.getProjects(), API.labels.getPresets()])
      .then(([projList, presetList]) => {
        setProjects(projList);
        setPresets(presetList);
      })
      .catch((err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to load projects'));
  }, []);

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
    setErrorMsg(null);
    try {
      await API.labels.createProject({
        name: newName.trim(),
        description: newDesc.trim() || undefined,
        preset: selectedPreset,
      });
      await reloadProjects();
      setNewName('');
      setNewDesc('');
      setCreateOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create project');
    } finally {
      setCreating(false);
    }
  };

  const handleMerge = async () => {
    if (mergeIds.size < 2 || !mergeName.trim()) return;
    setMerging(true);
    setErrorMsg(null);
    try {
      await API.labels.mergeProjects(Array.from(mergeIds), mergeName.trim());
      await reloadProjects();
      setMergeOpen(false);
      setMergeIds(new Set());
      setMergeName('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to merge projects');
    } finally {
      setMerging(false);
    }
  };

  const handleDelete = async (e: React.MouseEvent, proj: Project) => {
    e.stopPropagation();
    if (!confirm(`Delete project "${proj.name}" and all its labels?`)) return;
    try {
      await API.labels.deleteProject(proj.id);
      await reloadProjects();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete project');
    }
  };

  return (
    <MainLayout>
      <div className="p-8 max-w-6xl mx-auto space-y-6">
        <header className="flex flex-wrap justify-between items-center gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-white tracking-tight">Driving Projects</h1>
            <p className="text-sm text-slate-400 mt-1">
              Manage multi-task self-driving datasets across 2D detection, lane topology, drivable
              area, and ego trajectory.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMergeOpen(true)}
              disabled={projects.length < 2}
              className="px-4 py-2 rounded-lg border border-white/15 bg-[#171c27] hover:bg-white/10 text-sm font-medium text-slate-200 flex items-center gap-2 disabled:opacity-40"
            >
              <GitMerge className="w-4 h-4" />
              Merge Projects
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-semibold text-white flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              New Project
            </button>
          </div>
        </header>

        {errorMsg && (
          <div className="p-3.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-sm text-rose-200 flex items-center justify-between">
            <span>{errorMsg}</span>
            <button type="button" onClick={() => setErrorMsg(null)} className="p-1">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="flex items-center gap-3 px-4 py-2.5 rounded-xl bg-[#11151d] border border-white/10">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter projects by name, description, or preset..."
            className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-500 outline-none"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredProjects.map((proj) => {
            const total = proj.sample_count ?? 0;
            const labeled = proj.labeled_count ?? 0;
            const pct = total > 0 ? Math.round((labeled / total) * 100) : 0;
            return (
              <div
                key={proj.id}
                onClick={() => navigate(`/dataset/${proj.id}`)}
                className="studio-card p-5 cursor-pointer hover:border-blue-500/40 transition-colors flex flex-col justify-between gap-4 relative group"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-blue-600/15 text-blue-400 flex items-center justify-center shrink-0">
                      <Folder className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-base font-semibold text-white group-hover:text-blue-300 truncate">
                        {proj.name}
                      </h3>
                      <span className="text-[13px] font-mono text-slate-400">
                        {proj.preset || 'full_autonomous'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => handleDelete(e, proj)}
                    aria-label={`Delete ${proj.name}`}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {proj.description && (
                  <p className="text-[13px] text-slate-400 line-clamp-2">{proj.description}</p>
                )}

                <div className="flex flex-wrap gap-1.5">
                  {(proj.modes || []).map((m) => (
                    <span
                      key={m}
                      className="px-2 py-0.5 rounded bg-[#0b0d12] border border-white/10 text-[13px] text-slate-300 capitalize"
                    >
                      {m}
                    </span>
                  ))}
                </div>

                <div className="space-y-2 pt-2 border-t border-white/10">
                  <div className="flex justify-between text-[13px]">
                    <span className="text-slate-400 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5" />
                      {labeled.toLocaleString()} / {total.toLocaleString()} labeled
                    </span>
                    <span className="font-mono text-emerald-400">{pct}%</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-blue-500 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[13px] text-slate-500">
                    <span>{proj.classes.length} classes</span>
                    <span>{new Date(proj.created_at).toLocaleDateString()}</span>
                  </div>
                </div>
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="min-h-[210px] rounded-xl border-2 border-dashed border-white/15 bg-[#11151d]/40 hover:border-blue-500/50 hover:bg-blue-500/5 transition-colors flex flex-col items-center justify-center gap-2 text-slate-400 hover:text-blue-300"
          >
            <Plus className="w-8 h-8" />
            <span className="text-sm font-medium">Create New Project</span>
          </button>
        </div>
      </div>

      {/* Create Project Modal with Self-Driving Preset Picker */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-2xl bg-[#11151d] border border-white/15 rounded-xl overflow-hidden shadow-2xl"
          >
            <header className="px-6 py-4 border-b border-white/10 flex justify-between items-center">
              <div>
                <h2 className="text-lg font-semibold text-white">New Self-Driving Project</h2>
                <p className="text-[13px] text-slate-400">
                  Choose an annotation preset tailored to your autonomous driving task.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </header>

            <div className="p-6 space-y-5 max-h-[70vh] overflow-y-auto studio-scrollbar">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium text-slate-200">Project Name</label>
                  <input
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g. urban_hanoi_e2e"
                    className="studio-input w-full"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium text-slate-200">Description</label>
                  <input
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    placeholder="Optional notes on camera / route"
                    className="studio-input w-full"
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                <label className="text-sm font-medium text-slate-200">Self-Driving Preset</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {presets.map((preset) => {
                    const active = selectedPreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setSelectedPreset(preset.id)}
                        className={`p-4 rounded-xl border text-left transition-colors ${
                          active
                            ? 'border-blue-500 bg-blue-500/10 text-white'
                            : 'border-white/10 bg-[#171c27] text-slate-300 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold">{preset.name}</span>
                          {active && <Check className="w-4 h-4 text-blue-400 shrink-0" />}
                        </div>
                        <p className="text-[13px] text-slate-400 mt-1">{preset.description}</p>
                        <div className="flex flex-wrap gap-1 mt-2.5">
                          {preset.modes.map((m) => (
                            <span
                              key={m}
                              className="px-2 py-0.5 rounded bg-[#0b0d12] text-[13px] text-slate-300"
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
            </div>

            <footer className="px-6 py-4 border-t border-white/10 bg-[#0b0d12]/40 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 rounded-lg border border-white/15 text-sm text-slate-300 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating || !newName.trim()}
                className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-semibold text-white disabled:opacity-40"
              >
                {creating ? 'Creating...' : 'Create Project'}
              </button>
            </footer>
          </form>
        </div>
      )}

      {/* Merge Projects Modal */}
      {mergeOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#11151d] border border-white/15 rounded-xl overflow-hidden shadow-2xl">
            <header className="px-6 py-4 border-b border-white/10 flex justify-between items-center">
              <h2 className="text-lg font-semibold text-white">Merge Projects</h2>
              <button
                type="button"
                onClick={() => setMergeOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </header>
            <div className="p-6 space-y-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-200">Unified Project Name</label>
                <input
                  value={mergeName}
                  onChange={(e) => setMergeName(e.target.value)}
                  placeholder="unified_driving_v1"
                  className="studio-input w-full"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-200">
                  Select Projects ({mergeIds.size} selected)
                </label>
                <div className="space-y-2 max-h-56 overflow-y-auto studio-scrollbar pr-1">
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
                        className={`w-full px-3.5 py-2.5 rounded-lg border flex items-center justify-between text-sm ${
                          checked
                            ? 'border-blue-500 bg-blue-500/15 text-white'
                            : 'border-white/10 bg-[#171c27] text-slate-300 hover:bg-white/5'
                        }`}
                      >
                        <span className="font-medium truncate">{p.name}</span>
                        <span className="text-[13px] font-mono text-slate-400">
                          {p.sample_count ?? 0} frames
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            <footer className="px-6 py-4 border-t border-white/10 bg-[#0b0d12]/40 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setMergeOpen(false)}
                className="px-4 py-2 rounded-lg border border-white/15 text-sm text-slate-300 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleMerge}
                disabled={merging || mergeIds.size < 2 || !mergeName.trim()}
                className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-semibold text-white disabled:opacity-40"
              >
                {merging ? 'Merging...' : 'Merge Selected'}
              </button>
            </footer>
          </div>
        </div>
      )}
    </MainLayout>
  );
};
