import { Plus, Trash2, X } from 'lucide-react';
import React, { useState } from 'react';
import { Project, ProjectMode } from '../../types';

interface SchemaModalProps {
  project: Project;
  onClose: () => void;
  onSave: (patch: {
    modes: ProjectMode[];
    classes: string[];
    commands: string[];
    lane_types: string[];
    polygon_classes: string[];
  }) => Promise<void>;
}

const ALL_MODES: { id: ProjectMode; label: string }[] = [
  { id: 'bbox', label: '2D Objects & CIPO' },
  { id: 'lane', label: 'Lane Polylines' },
  { id: 'polygon', label: 'Drivable Polygons' },
  { id: 'trajectory', label: 'Ego Trajectory' },
  { id: 'scene', label: 'Scene Telemetry' },
];

export const SchemaModal: React.FC<SchemaModalProps> = ({ project, onClose, onSave }) => {
  const [modes, setModes] = useState<ProjectMode[]>(project.modes);
  const [classes, setClasses] = useState<string[]>(project.classes);
  const [commands, setCommands] = useState<string[]>(project.commands);
  const [laneTypes, setLaneTypes] = useState<string[]>(project.lane_types);
  const [polygonClasses, setPolygonClasses] = useState<string[]>(project.polygon_classes);
  const [section, setSection] = useState<'modes' | 'classes' | 'commands' | 'lanes' | 'polygons'>(
    'modes'
  );
  const [saving, setSaving] = useState(false);

  const toggleMode = (m: ProjectMode) => {
    setModes((prev) => (prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]));
  };

  const renderEditableList = (items: string[], setItems: (next: string[]) => void, addLabel: string) => (
    <div className="space-y-2">
      {items.map((item, idx) => (
        <div key={idx} className="flex items-center gap-2">
          <span className="w-8 text-[13px] font-mono text-slate-500">#{idx}</span>
          <input
            value={item}
            onChange={(e) => {
              const next = [...items];
              next[idx] = e.target.value;
              setItems(next);
            }}
            className="studio-input flex-1 text-[13px] py-1.5"
          />
          <button
            type="button"
            onClick={() => setItems(items.filter((_, i) => i !== idx))}
            className="p-1.5 text-slate-500 hover:text-rose-400 rounded"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => setItems([...items, `new_${items.length}`])}
        className="w-full py-2 rounded-lg border border-dashed border-white/15 text-[13px] text-slate-300 hover:border-blue-500 hover:text-blue-300 flex items-center justify-center gap-1.5"
      >
        <Plus className="w-3.5 h-3.5" /> {addLabel}
      </button>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl bg-[#11151d] border border-white/15 rounded-xl overflow-hidden shadow-2xl">
        <header className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-white">Project Modes & Taxonomy</h2>
            <p className="text-[13px] text-slate-400">
              Enable or customize self-driving annotation layers for {project.name}.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </header>

        <div className="flex border-b border-white/10 px-4 gap-1 bg-[#0b0d12]/60 text-[13px]">
          {(
            [
              ['modes', 'Modes'],
              ['classes', `Objects (${classes.length})`],
              ['commands', `Commands (${commands.length})`],
              ['lanes', `Lanes (${laneTypes.length})`],
              ['polygons', `Polygons (${polygonClasses.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSection(id)}
              className={`px-3 py-2.5 border-b-2 font-medium ${
                section === id
                  ? 'border-blue-500 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="p-5 max-h-[55vh] overflow-y-auto studio-scrollbar">
          {section === 'modes' && (
            <div className="space-y-2">
              {ALL_MODES.map((m) => (
                <label
                  key={m.id}
                  className="flex items-center justify-between p-3 rounded-lg bg-[#171c27] border border-white/10 cursor-pointer hover:border-blue-500/40"
                >
                  <span className="text-sm text-slate-100">{m.label}</span>
                  <input
                    type="checkbox"
                    checked={modes.includes(m.id)}
                    onChange={() => toggleMode(m.id)}
                    className="w-4 h-4 accent-blue-500"
                  />
                </label>
              ))}
            </div>
          )}
          {section === 'classes' && renderEditableList(classes, setClasses, 'Add Object Class')}
          {section === 'commands' && renderEditableList(commands, setCommands, 'Add Command')}
          {section === 'lanes' && renderEditableList(laneTypes, setLaneTypes, 'Add Lane Type')}
          {section === 'polygons' &&
            renderEditableList(polygonClasses, setPolygonClasses, 'Add Polygon Region')}
        </div>

        <footer className="px-5 py-3.5 border-t border-white/10 flex justify-end gap-2 bg-[#0b0d12]/40">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-white/10 text-[13px] font-medium text-slate-300 hover:bg-white/5"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onSave({
                  modes,
                  classes,
                  commands,
                  lane_types: laneTypes,
                  polygon_classes: polygonClasses,
                });
                onClose();
              } finally {
                setSaving(false);
              }
            }}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-[13px] font-semibold text-white disabled:opacity-40"
          >
            {saving ? 'Saving...' : 'Apply Changes'}
          </button>
        </footer>
      </div>
    </div>
  );
};
