import { AlertTriangle, Route, Search, Trash2 } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import {
  getClassColor,
  getLaneColor,
  getPolygonColor,
  LANE_STYLES,
} from '../../theme/tokens';
import { CanvasSelection, FlywheelItem, LabelState, Project, ToolMode } from '../../types';
import { NumericInput } from '../ui/NumericInput';

interface InspectorLayersTabProps {
  project: Project;
  mode: ToolMode;
  onChangeMode: (m: ToolMode) => void;
  labelData: LabelState;
  selection: CanvasSelection;
  onSelect: (sel: CanvasSelection) => void;
  onUpdate: (patch: Partial<LabelState>) => void;
  activeClassId: number;
  onChangeClassId: (id: number) => void;
  activeLaneType: string;
  onChangeLaneType: (t: string) => void;
  activeLaneStyle: string;
  onChangeLaneStyle: (s: string) => void;
  activePolygonIdx: number;
  onChangePolygonIdx: (idx: number) => void;
  frameFlywheel?: FlywheelItem | null;
}

export const InspectorLayersTab: React.FC<InspectorLayersTabProps> = ({
  project,
  mode,
  onChangeMode,
  labelData,
  selection,
  onSelect,
  onUpdate,
  activeClassId,
  onChangeClassId,
  activeLaneType,
  onChangeLaneType,
  activeLaneStyle,
  onChangeLaneStyle,
  activePolygonIdx,
  onChangePolygonIdx,
  frameFlywheel,
}) => {
  const [classSearch, setClassSearch] = useState('');

  const selectedBox =
    selection.kind === 'bbox' && selection.index !== null
      ? labelData.bboxes[selection.index]
      : null;
  const selectedLane =
    selection.kind === 'lane' && selection.index !== null
      ? labelData.polylines[selection.index]
      : null;
  const selectedPoly =
    selection.kind === 'polygon' && selection.index !== null
      ? labelData.polygons[selection.index]
      : null;

  const updateSelectedBox = (patch: Record<string, unknown>) => {
    if (selection.kind !== 'bbox' || selection.index === null) return;
    const next = [...labelData.bboxes];
    next[selection.index] = { ...next[selection.index], ...patch };
    onUpdate({ bboxes: next });
  };

  const updateSelectedLane = (patch: Record<string, unknown>) => {
    if (selection.kind !== 'lane' || selection.index === null) return;
    const next = [...labelData.polylines];
    next[selection.index] = { ...next[selection.index], ...patch };
    onUpdate({ polylines: next });
  };

  const updateSelectedPoly = (category: number) => {
    if (selection.kind !== 'polygon' || selection.index === null) return;
    const next = [...labelData.polygons];
    next[selection.index] = {
      ...next[selection.index],
      category,
      label: project.polygon_classes[category] || `region_${category}`,
    };
    onUpdate({ polygons: next });
  };

  const filteredClasses = useMemo(() => {
    const items = project.classes.map((name, id) => ({ id, name }));
    const q = classSearch.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => item.name.toLowerCase().includes(q) || String(item.id) === q);
  }, [project.classes, classSearch]);

  const hasTrajectory = labelData.waypoints.length > 0 || labelData.control_points.length > 0;
  const totalCount =
    labelData.bboxes.length +
    labelData.polylines.length +
    labelData.polygons.length +
    (hasTrajectory ? 1 : 0);

  return (
    <>
      {frameFlywheel &&
        (frameFlywheel.error_score >= 0.35 ||
          frameFlywheel.uncertainty_score >= 0.45 ||
          frameFlywheel.error_flags.length > 0) && (
          <section className="p-2.5 rounded-lg bg-[#101114] border border-rose-500/35 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-[13px]">
              <span className="flex items-center gap-1.5 font-medium text-rose-300">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                Audit Alert
              </span>
              <span className="font-mono num text-zinc-300">
                Err {frameFlywheel.error_score.toFixed(2)} · Unc{' '}
                {frameFlywheel.uncertainty_score.toFixed(2)}
              </span>
            </div>
            {frameFlywheel.error_flags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {frameFlywheel.error_flags.slice(0, 3).map((flag) => (
                  <span
                    key={flag}
                    className="px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/[0.08] font-mono text-[13px] text-zinc-300"
                  >
                    {flag}
                  </span>
                ))}
              </div>
            )}
          </section>
        )}

      {mode === 'lane' && (
        <section className="space-y-2.5">
          <h3 className="text-[13px] font-semibold text-zinc-400 uppercase tracking-wider">
            Lane Brush
          </h3>
          <div className="grid grid-cols-2 gap-1.5">
            {project.lane_types.map((lt) => (
              <button
                key={lt}
                type="button"
                onClick={() => onChangeLaneType(lt)}
                className={`px-2 py-1.5 rounded-md text-[13px] font-medium text-left flex items-center gap-2 border transition-colors ${
                  activeLaneType === lt
                    ? 'border-blue-500/70 bg-blue-500/15 text-zinc-100'
                    : 'border-white/[0.08] bg-[#1b1e24] text-zinc-300 hover:bg-[#232730]'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: getLaneColor(lt) }}
                />
                <span className="truncate">{lt}</span>
              </button>
            ))}
          </div>
          <div className="grid grid-cols-4 gap-1">
            {LANE_STYLES.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => onChangeLaneStyle(st)}
                className={`py-1 rounded text-[13px] capitalize border transition-colors ${
                  activeLaneStyle === st
                    ? 'border-blue-500/70 bg-blue-500/15 text-blue-200'
                    : 'border-white/[0.08] bg-[#1b1e24] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </section>
      )}

      {mode === 'polygon' && (
        <section className="space-y-2">
          <h3 className="text-[13px] font-semibold text-zinc-400 uppercase tracking-wider">
            Region Class
          </h3>
          <div className="grid grid-cols-2 gap-1.5">
            {project.polygon_classes.map((name, idx) => (
              <button
                key={name}
                type="button"
                onClick={() => onChangePolygonIdx(idx)}
                className={`px-2 py-1.5 rounded-md text-[13px] font-medium flex items-center gap-2 border transition-colors ${
                  activePolygonIdx === idx
                    ? 'border-blue-500/70 bg-blue-500/15 text-zinc-100'
                    : 'border-white/[0.08] bg-[#1b1e24] text-zinc-300 hover:bg-[#232730]'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: getPolygonColor(idx) }}
                />
                <span className="truncate">{name}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {(mode === 'bbox' || mode === 'select') && (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-zinc-400 uppercase tracking-wider">
              Object Classes
            </h3>
            <span className="font-mono num text-zinc-500 text-[13px]">
              {project.classes.length}
            </span>
          </div>
          {project.classes.length > 5 && (
            <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#101114] border border-white/[0.09]">
              <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              <input
                type="text"
                value={classSearch}
                onChange={(e) => setClassSearch(e.target.value)}
                placeholder="Search & apply class..."
                className="w-full bg-transparent text-[13px] text-zinc-100 placeholder:text-zinc-500 outline-none"
              />
            </div>
          )}
          <div className="max-h-44 overflow-y-auto studio-scrollbar space-y-1 pr-0.5">
            {filteredClasses.length === 0 ? (
              <p className="text-[13px] text-zinc-500 py-2 text-center">No classes defined.</p>
            ) : (
              filteredClasses.map(({ id: idx, name: cls }) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    onChangeClassId(idx);
                    if (selectedBox) updateSelectedBox({ category: idx });
                  }}
                  className={`w-full px-2.5 py-1.5 rounded-md text-[13px] flex items-center gap-2 border transition-colors ${
                    activeClassId === idx
                      ? 'border-blue-500/70 bg-blue-500/15 text-zinc-100 font-medium'
                      : 'border-transparent bg-[#1b1e24] text-zinc-300 hover:bg-[#232730]'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: getClassColor(idx) }}
                  />
                  <span className="font-mono num text-zinc-500">{idx}</span>
                  <span className="truncate flex-1 text-left">{cls}</span>
                </button>
              ))
            )}
          </div>
        </section>
      )}

      {/* Selected BBox Editor */}
      {selectedBox && (
        <section className="p-3 rounded-lg bg-[#101114] border border-blue-500/35 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-blue-300 uppercase tracking-wider">
              Box Attributes
            </h3>
            <span className="font-mono num text-[13px] text-zinc-400">
              {(selectedBox.w * 100).toFixed(0)}×{(selectedBox.h * 100).toFixed(0)}%
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[13px]">
            <label className="flex items-center gap-2 text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(selectedBox.is_cipo)}
                onChange={(e) => {
                  updateSelectedBox({ is_cipo: e.target.checked });
                  e.currentTarget.blur();
                }}
                className="accent-rose-500"
              />
              CIPO Lead
            </label>
            <label className="flex items-center gap-2 text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(selectedBox.truncated)}
                onChange={(e) => {
                  updateSelectedBox({ truncated: e.target.checked });
                  e.currentTarget.blur();
                }}
                className="accent-blue-500"
              />
              Truncated
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[13px] text-zinc-400">Track ID</label>
              <NumericInput
                value={selectedBox.track_id ?? null}
                integer
                nullable
                min={0}
                placeholder="None"
                ariaLabel="Track ID"
                onCommit={(v) => updateSelectedBox({ track_id: v })}
                className="w-full mt-1 py-1"
              />
            </div>
            <div>
              <label className="text-[13px] text-zinc-400">Occlusion</label>
              <select
                value={selectedBox.occluded ?? 0}
                onChange={(e) => {
                  updateSelectedBox({ occluded: parseInt(e.target.value, 10) });
                  e.currentTarget.blur();
                }}
                className="studio-input w-full mt-1 py-1 text-[13px]"
              >
                <option value={0}>0 · Visible</option>
                <option value={1}>1 · Partial</option>
                <option value={2}>2 · Heavy</option>
                <option value={3}>3 · Unknown</option>
              </select>
            </div>
          </div>
        </section>
      )}

      {/* Selected Lane Editor */}
      {selectedLane && (
        <section className="p-3 rounded-lg bg-[#101114] border border-sky-500/35 space-y-2.5">
          <h3 className="text-[13px] font-semibold text-sky-300 uppercase tracking-wider">
            Lane Attributes
          </h3>
          <div className="space-y-1">
            <label className="text-[13px] text-zinc-400">Lane Type</label>
            <select
              value={selectedLane.lane_type}
              onChange={(e) => {
                updateSelectedLane({ lane_type: e.target.value });
                e.currentTarget.blur();
              }}
              className="studio-input w-full py-1 text-[13px]"
            >
              {project.lane_types.map((lt) => (
                <option key={lt} value={lt}>
                  {lt}
                </option>
              ))}
              {!project.lane_types.includes(selectedLane.lane_type) && (
                <option value={selectedLane.lane_type}>{selectedLane.lane_type}</option>
              )}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[13px] text-zinc-400">Line Style</label>
            <div className="grid grid-cols-4 gap-1">
              {LANE_STYLES.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => updateSelectedLane({ style: st })}
                  className={`py-1 rounded text-[13px] capitalize border ${
                    selectedLane.style === st
                      ? 'border-sky-400/70 bg-sky-500/15 text-sky-200'
                      : 'border-white/[0.08] bg-[#1b1e24] text-zinc-400'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Selected Polygon Editor */}
      {selectedPoly && (
        <section className="p-3 rounded-lg bg-[#101114] border border-cyan-500/35 space-y-2">
          <h3 className="text-[13px] font-semibold text-cyan-300 uppercase tracking-wider">
            Polygon Attributes
          </h3>
          <div className="space-y-1">
            <label className="text-[13px] text-zinc-400">Region Class</label>
            <select
              value={selectedPoly.category}
              onChange={(e) => {
                updateSelectedPoly(parseInt(e.target.value, 10));
                e.currentTarget.blur();
              }}
              className="studio-input w-full py-1 text-[13px]"
            >
              {project.polygon_classes.map((name, idx) => (
                <option key={idx} value={idx}>
                  {idx}: {name}
                </option>
              ))}
            </select>
          </div>
        </section>
      )}

      {/* Frame Annotations List (including Trajectory!) */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-[13px] font-semibold text-zinc-400 uppercase tracking-wider">
            Frame Objects
          </h3>
          <span className="font-mono num text-[13px] text-zinc-500">{totalCount}</span>
        </div>

        {totalCount === 0 ? (
          <div className="p-4 rounded-lg bg-[#101114] border border-white/[0.06] text-center text-[13px] text-zinc-500">
            No annotations on this frame yet.
          </div>
        ) : (
          <div className="space-y-1">
            {hasTrajectory && (
              <div
                onClick={() => onChangeMode('trajectory')}
                className={`px-2.5 py-1.5 rounded-md flex items-center gap-2 text-[13px] cursor-pointer border transition-colors ${
                  mode === 'trajectory'
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-zinc-100'
                    : 'border-white/[0.06] bg-[#1b1e24] text-zinc-300 hover:bg-[#232730]'
                }`}
              >
                <Route className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="flex-1 truncate">
                  Ego Path{' '}
                  <span className="font-mono num text-zinc-400">
                    ({labelData.waypoints.length}pt)
                  </span>
                </span>
                <button
                  type="button"
                  title="Clear trajectory (C in Path mode)"
                  aria-label="Clear trajectory"
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdate({ waypoints: [], control_points: [] });
                  }}
                  className="text-zinc-500 hover:text-rose-400 p-0.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {labelData.bboxes.map((b, i) => (
              <div
                key={b.id || `b_${i}`}
                onClick={() => onSelect({ kind: 'bbox', index: i })}
                className={`px-2.5 py-1.5 rounded-md flex items-center gap-2 text-[13px] cursor-pointer border transition-colors ${
                  selection.kind === 'bbox' && selection.index === i
                    ? 'border-blue-500/70 bg-blue-500/15 text-zinc-100'
                    : 'border-white/[0.06] bg-[#1b1e24] text-zinc-300 hover:bg-[#232730]'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: b.is_cipo ? '#ef4444' : getClassColor(b.category) }}
                />
                <span className="flex-1 truncate">
                  {b.is_cipo ? 'CIPO · ' : ''}
                  {project.classes[b.category] || `cls_${b.category}`}
                  {b.track_id != null ? ` #${b.track_id}` : ''}
                </span>
                <button
                  type="button"
                  aria-label="Delete bounding box"
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdate({ bboxes: labelData.bboxes.filter((_, idx) => idx !== i) });
                    onSelect({ kind: null, index: null });
                  }}
                  className="text-zinc-500 hover:text-rose-400 p-0.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}

            {labelData.polylines.map((ln, i) => (
              <div
                key={ln.id || `ln_${i}`}
                onClick={() => onSelect({ kind: 'lane', index: i })}
                className={`px-2.5 py-1.5 rounded-md flex items-center gap-2 text-[13px] cursor-pointer border transition-colors ${
                  selection.kind === 'lane' && selection.index === i
                    ? 'border-sky-400/70 bg-sky-500/15 text-zinc-100'
                    : 'border-white/[0.06] bg-[#1b1e24] text-zinc-300 hover:bg-[#232730]'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: getLaneColor(ln.lane_type) }}
                />
                <span className="flex-1 truncate">
                  {ln.lane_type}{' '}
                  <span className="font-mono num text-zinc-400">({ln.points.length}pt)</span>
                </span>
                <button
                  type="button"
                  aria-label="Delete lane"
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdate({ polylines: labelData.polylines.filter((_, idx) => idx !== i) });
                    onSelect({ kind: null, index: null });
                  }}
                  className="text-zinc-500 hover:text-rose-400 p-0.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}

            {labelData.polygons.map((pg, i) => (
              <div
                key={pg.id || `pg_${i}`}
                onClick={() => onSelect({ kind: 'polygon', index: i })}
                className={`px-2.5 py-1.5 rounded-md flex items-center gap-2 text-[13px] cursor-pointer border transition-colors ${
                  selection.kind === 'polygon' && selection.index === i
                    ? 'border-cyan-400/70 bg-cyan-500/15 text-zinc-100'
                    : 'border-white/[0.06] bg-[#1b1e24] text-zinc-300 hover:bg-[#232730]'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: getPolygonColor(pg.category) }}
                />
                <span className="flex-1 truncate">
                  {pg.label}{' '}
                  <span className="font-mono num text-zinc-400">({pg.points.length}pt)</span>
                </span>
                <button
                  type="button"
                  aria-label="Delete polygon"
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdate({ polygons: labelData.polygons.filter((_, idx) => idx !== i) });
                    onSelect({ kind: null, index: null });
                  }}
                  className="text-zinc-500 hover:text-rose-400 p-0.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
};
