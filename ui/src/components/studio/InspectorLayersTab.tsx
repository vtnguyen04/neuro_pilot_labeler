import { Trash2 } from 'lucide-react';
import React from 'react';
import {
  getClassColor,
  getLaneColor,
  getPolygonColor,
  LANE_STYLES,
} from '../../theme/tokens';
import { CanvasSelection, LabelState, Project, ToolMode } from '../../types';

interface InspectorLayersTabProps {
  project: Project;
  mode: ToolMode;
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
}

export const InspectorLayersTab: React.FC<InspectorLayersTabProps> = ({
  project,
  mode,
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
}) => {
  const selectedBox =
    selection.kind === 'bbox' && selection.index !== null
      ? labelData.bboxes[selection.index]
      : null;

  const updateSelectedBox = (patch: Record<string, unknown>) => {
    if (selection.kind !== 'bbox' || selection.index === null) return;
    const next = [...labelData.bboxes];
    next[selection.index] = { ...next[selection.index], ...patch };
    onUpdate({ bboxes: next });
  };

  return (
    <>
      {mode === 'lane' && (
        <section className="space-y-2.5">
          <h3 className="text-[13px] font-semibold text-slate-400 uppercase tracking-wide">
            Active Lane Brush
          </h3>
          <div className="grid grid-cols-2 gap-1.5">
            {project.lane_types.map((lt) => (
              <button
                key={lt}
                type="button"
                onClick={() => onChangeLaneType(lt)}
                className={`px-2.5 py-1.5 rounded-md text-[13px] font-medium text-left flex items-center gap-2 border ${
                  activeLaneType === lt
                    ? 'border-blue-500 bg-blue-500/15 text-white'
                    : 'border-white/10 bg-[#171c27] text-slate-300 hover:bg-white/10'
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
          <div className="flex gap-1.5">
            {LANE_STYLES.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => onChangeLaneStyle(st)}
                className={`flex-1 py-1 rounded text-[13px] capitalize border ${
                  activeLaneStyle === st
                    ? 'border-blue-500 bg-blue-600/20 text-blue-200'
                    : 'border-white/10 bg-[#171c27] text-slate-400'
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
          <h3 className="text-[13px] font-semibold text-slate-400 uppercase tracking-wide">
            Polygon Region Class
          </h3>
          <div className="grid grid-cols-2 gap-1.5">
            {project.polygon_classes.map((name, idx) => (
              <button
                key={name}
                type="button"
                onClick={() => onChangePolygonIdx(idx)}
                className={`px-2.5 py-1.5 rounded-md text-[13px] font-medium flex items-center gap-2 border ${
                  activePolygonIdx === idx
                    ? 'border-cyan-400 bg-cyan-500/15 text-white'
                    : 'border-white/10 bg-[#171c27] text-slate-300'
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
          <h3 className="text-[13px] font-semibold text-slate-400 uppercase tracking-wide">
            Object Classes
          </h3>
          <div className="max-h-40 overflow-y-auto studio-scrollbar space-y-1 pr-1">
            {project.classes.map((cls, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  onChangeClassId(idx);
                  if (selectedBox) updateSelectedBox({ category: idx });
                }}
                className={`w-full px-2.5 py-1.5 rounded-md text-[13px] flex items-center gap-2 border ${
                  activeClassId === idx
                    ? 'border-blue-500 bg-blue-500/15 text-white font-medium'
                    : 'border-transparent bg-[#171c27] text-slate-300 hover:bg-white/10'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: getClassColor(idx) }}
                />
                <span className="truncate flex-1 text-left">
                  {idx}: {cls}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {selectedBox && (
        <section className="p-3 rounded-lg bg-[#171c27] border border-blue-500/30 space-y-2.5">
          <h3 className="text-[13px] font-semibold text-blue-300 uppercase">
            Selected Object Attributes
          </h3>
          <div className="grid grid-cols-2 gap-2 text-[13px]">
            <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(selectedBox.is_cipo)}
                onChange={(e) => updateSelectedBox({ is_cipo: e.target.checked })}
                className="accent-rose-500"
              />
              CIPO Lead
            </label>
            <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(selectedBox.truncated)}
                onChange={(e) => updateSelectedBox({ truncated: e.target.checked })}
                className="accent-blue-500"
              />
              Truncated
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[13px] text-slate-400">Track ID</label>
              <input
                type="number"
                value={selectedBox.track_id ?? ''}
                placeholder="None"
                onChange={(e) =>
                  updateSelectedBox({
                    track_id: e.target.value === '' ? null : parseInt(e.target.value, 10),
                  })
                }
                className="studio-input w-full mt-1 py-1 text-[13px]"
              />
            </div>
            <div>
              <label className="text-[13px] text-slate-400">Occlusion</label>
              <select
                value={selectedBox.occluded ?? 0}
                onChange={(e) => updateSelectedBox({ occluded: parseInt(e.target.value, 10) })}
                className="studio-input w-full mt-1 py-1 text-[13px]"
              >
                <option value={0}>0 - Visible</option>
                <option value={1}>1 - Partial</option>
                <option value={2}>2 - Heavy</option>
                <option value={3}>3 - Unknown</option>
              </select>
            </div>
          </div>
        </section>
      )}

      <section className="space-y-2">
        <h3 className="text-[13px] font-semibold text-slate-400 uppercase tracking-wide">
          Frame Annotations (
          {labelData.bboxes.length + labelData.polylines.length + labelData.polygons.length})
        </h3>
        <div className="space-y-1">
          {labelData.bboxes.map((b, i) => (
            <div
              key={`b_${i}`}
              onClick={() => onSelect({ kind: 'bbox', index: i })}
              className={`px-2.5 py-1.5 rounded-md flex items-center gap-2 text-[13px] cursor-pointer border ${
                selection.kind === 'bbox' && selection.index === i
                  ? 'border-blue-500 bg-blue-500/15 text-white'
                  : 'border-white/5 bg-[#171c27] text-slate-300 hover:bg-white/10'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: b.is_cipo ? '#ef4444' : getClassColor(b.category) }}
              />
              <span className="flex-1 truncate">
                {b.is_cipo ? '[CIPO] ' : ''}
                {project.classes[b.category] || `cls_${b.category}`}
                {b.track_id != null ? ` #${b.track_id}` : ''}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdate({ bboxes: labelData.bboxes.filter((_, idx) => idx !== i) });
                  onSelect({ kind: null, index: null });
                }}
                className="text-slate-500 hover:text-rose-400"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}

          {labelData.polylines.map((ln, i) => (
            <div
              key={ln.id}
              onClick={() => onSelect({ kind: 'lane', index: i })}
              className={`px-2.5 py-1.5 rounded-md flex items-center gap-2 text-[13px] cursor-pointer border ${
                selection.kind === 'lane' && selection.index === i
                  ? 'border-sky-400 bg-sky-500/15 text-white'
                  : 'border-white/5 bg-[#171c27] text-slate-300 hover:bg-white/10'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: getLaneColor(ln.lane_type) }}
              />
              <span className="flex-1 truncate">
                Lane: {ln.lane_type} ({ln.points.length}pt)
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdate({ polylines: labelData.polylines.filter((_, idx) => idx !== i) });
                  onSelect({ kind: null, index: null });
                }}
                className="text-slate-500 hover:text-rose-400"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}

          {labelData.polygons.map((pg, i) => (
            <div
              key={pg.id}
              onClick={() => onSelect({ kind: 'polygon', index: i })}
              className={`px-2.5 py-1.5 rounded-md flex items-center gap-2 text-[13px] cursor-pointer border ${
                selection.kind === 'polygon' && selection.index === i
                  ? 'border-cyan-400 bg-cyan-500/15 text-white'
                  : 'border-white/5 bg-[#171c27] text-slate-300 hover:bg-white/10'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: getPolygonColor(pg.category) }}
              />
              <span className="flex-1 truncate">
                Area: {pg.label} ({pg.points.length}pt)
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdate({ polygons: labelData.polygons.filter((_, idx) => idx !== i) });
                  onSelect({ kind: null, index: null });
                }}
                className="text-slate-500 hover:text-rose-400"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </section>
    </>
  );
};
