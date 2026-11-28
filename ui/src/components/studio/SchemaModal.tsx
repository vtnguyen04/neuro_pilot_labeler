import { Plus, Settings, Trash2 } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { getClassColor, getLaneColor, getPolygonColor } from '../../theme/tokens';
import { Project, ProjectMode } from '../../types';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { ModalShell } from '../ui/ModalShell';

interface SchemaModalProps {
  project: Project;
  onClose: () => void;
  onDeleteClass: (classIndex: number) => Promise<void>;
  onSave: (patch: {
    modes: ProjectMode[];
    classes: string[];
    commands: string[];
    lane_types: string[];
    polygon_classes: string[];
  }) => Promise<void>;
}

const ALL_MODES: { id: ProjectMode; label: string; desc: string }[] = [
  { id: 'bbox', label: '2D Objects & CIPO', desc: 'Bounding boxes, tracking IDs, occlusion' },
  { id: 'lane', label: 'Lane Polylines', desc: 'Multi-lane markings, curbs, stop lines' },
  { id: 'polygon', label: 'Drivable Polygons', desc: 'Semantic road areas and crosswalks' },
  { id: 'trajectory', label: 'Ego Trajectory', desc: 'C2 B-Spline path & 3D hindsight plans' },
  { id: 'scene', label: 'Scene Telemetry', desc: 'Weather, lighting, speed, curvature' },
];

export const SchemaModal: React.FC<SchemaModalProps> = ({
  project,
  onClose,
  onDeleteClass,
  onSave,
}) => {
  const [modes, setModes] = useState<ProjectMode[]>(project.modes);
  const [classes, setClasses] = useState<string[]>(project.classes);
  const [commands, setCommands] = useState<string[]>(project.commands);
  const [laneTypes, setLaneTypes] = useState<string[]>(project.lane_types);
  const [polygonClasses, setPolygonClasses] = useState<string[]>(project.polygon_classes);
  const [section, setSection] = useState<'modes' | 'classes' | 'commands' | 'lanes' | 'polygons'>(
    'modes'
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingDeleteIdx, setPendingDeleteIdx] = useState<number | null>(null);

  useEffect(() => {
    setClasses(project.classes);
  }, [project.classes]);

  const toggleMode = (m: ProjectMode) => {
    setModes((prev) => (prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]));
  };

  const handleApply = async () => {
    const clean = (arr: string[]) => arr.map((s) => s.trim()).filter(Boolean);
    const cleanedClasses = clean(classes);
    const cleanedCommands = clean(commands);
    if (cleanedCommands.length === 0) {
      setErrorMsg('At least one behavioral command is required.');
      setSection('commands');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      await onSave({
        modes,
        classes: cleanedClasses,
        commands: cleanedCommands,
        lane_types: clean(laneTypes),
        polygon_classes: clean(polygonClasses),
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update schema');
    } finally {
      setSaving(false);
    }
  };

  const renderEditableList = (
    items: string[],
    setItems: (next: string[]) => void,
    addLabel: string,
    swatchColor: (item: string, idx: number) => string | null,
    kind: 'classes' | 'other'
  ) => (
    <div className="space-y-2">
      {items.map((item, idx) => {
        const swatch = swatchColor(item, idx);
        const isPersistedClass = kind === 'classes' && idx < project.classes.length;
        return (
          <div key={idx} className="flex items-center gap-2">
            <span className="w-7 text-[13px] font-mono num text-zinc-500">#{idx}</span>
            {swatch && (
              <span
                className="w-3 h-3 rounded-full shrink-0"
                style={{ backgroundColor: swatch }}
              />
            )}
            <input
              value={item}
              onChange={(e) => {
                const next = [...items];
                next[idx] = e.target.value;
                setItems(next);
              }}
              placeholder="Name..."
              className="studio-input flex-1 text-[13px] py-1.5"
            />
            <button
              type="button"
              onClick={() => {
                if (isPersistedClass) {
                  setPendingDeleteIdx(idx);
                } else {
                  setItems(items.filter((_, i) => i !== idx));
                }
              }}
              aria-label={`Remove ${item || `#${idx}`}`}
              className="p-1.5 text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        );
      })}
      <button
        type="button"
        onClick={() => setItems([...items, `new_${items.length}`])}
        className="w-full py-2 rounded-lg border border-dashed border-white/[0.14] text-[13px] text-zinc-300 hover:border-blue-500/60 hover:text-blue-300 flex items-center justify-center gap-1.5 transition-colors"
      >
        <Plus className="w-3.5 h-3.5" />
        {addLabel}
      </button>
    </div>
  );

  return (
    <>
      <ModalShell
        open
        onClose={onClose}
        title="Project Modes & Taxonomy"
        subtitle={`Configure annotation layers and labels for ${project.name}`}
        icon={<Settings className="w-4 h-4 text-blue-400" />}
        maxWidthClass="max-w-xl"
        footer={
          <>
            <button type="button" onClick={onClose} className="btn-secondary">
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleApply}
              className="btn-primary"
            >
              {saving ? 'Saving...' : 'Apply Changes'}
            </button>
          </>
        }
      >
        <div className="flex border-b border-white/[0.08] px-4 gap-1 bg-[#101114]/60 text-[13px]">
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
              className={`px-3 py-2.5 border-b-2 font-medium transition-colors ${
                section === id
                  ? 'border-blue-500 text-zinc-100'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="p-5 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/35 text-[13px] text-rose-200">
              {errorMsg}
            </div>
          )}

          {section === 'modes' && (
            <div className="space-y-2">
              {ALL_MODES.map((m) => (
                <label
                  key={m.id}
                  className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[#1b1e24] border border-white/[0.08] cursor-pointer hover:border-white/[0.16] transition-colors"
                >
                  <div>
                    <div className="text-[14px] font-medium text-zinc-100">{m.label}</div>
                    <div className="text-[13px] text-zinc-400">{m.desc}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={modes.includes(m.id)}
                    onChange={() => toggleMode(m.id)}
                    className="w-4 h-4 accent-blue-500 shrink-0"
                  />
                </label>
              ))}
            </div>
          )}
          {section === 'classes' &&
            renderEditableList(
              classes,
              setClasses,
              'Add Object Class',
              (_item, idx) => getClassColor(idx),
              'classes'
            )}
          {section === 'commands' &&
            renderEditableList(commands, setCommands, 'Add Command', () => null, 'other')}
          {section === 'lanes' &&
            renderEditableList(
              laneTypes,
              setLaneTypes,
              'Add Lane Type',
              (item) => getLaneColor(item),
              'other'
            )}
          {section === 'polygons' &&
            renderEditableList(
              polygonClasses,
              setPolygonClasses,
              'Add Polygon Region',
              (_item, idx) => getPolygonColor(idx),
              'other'
            )}
        </div>
      </ModalShell>

      <ConfirmDialog
        open={pendingDeleteIdx !== null}
        title="Delete Object Class"
        description={
          pendingDeleteIdx !== null
            ? `Delete class #${pendingDeleteIdx} ("${project.classes[pendingDeleteIdx]}")? All existing boxes of this class will be removed and higher class IDs will be shifted down safely across the project.`
            : ''
        }
        confirmLabel="Delete & Remap"
        variant="danger"
        busy={saving}
        onCancel={() => setPendingDeleteIdx(null)}
        onConfirm={async () => {
          if (pendingDeleteIdx === null) return;
          setSaving(true);
          try {
            await onDeleteClass(pendingDeleteIdx);
            setPendingDeleteIdx(null);
          } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Failed to delete class');
          } finally {
            setSaving(false);
          }
        }}
      />
    </>
  );
};
