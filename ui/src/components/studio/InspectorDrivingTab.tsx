import React, { useState } from 'react';
import { API } from '../../api';
import {
  QUALITY_OPTIONS,
  ROAD_OPTIONS,
  TIME_OPTIONS,
  WEATHER_OPTIONS,
} from '../../theme/tokens';
import { LabelState, Project } from '../../types';
import {
  anchorTrajectoryStart,
  fitBSplineHandles,
  ManeuverTemplate,
  sampleBSpline,
  smoothControlHandles,
} from '../canvas/geometry';

interface InspectorDrivingTabProps {
  project: Project;
  labelData: LabelState;
  numWaypoints: number;
  onChangeNumWaypoints: (n: number) => void;
  onFitHandles: () => void;
  onReloadFrame: () => void;
  onUpdate: (patch: Partial<LabelState>) => void;
  onSpawnTemplate: (t: ManeuverTemplate) => void;
}

const WAYPOINT_PRESETS = [10, 20, 30, 33, 40, 53] as const;

const TEMPLATES: readonly [ManeuverTemplate, string][] = [
  ['straight', '1: Straight'],
  ['left', '2: Left Turn'],
  ['right', '3: Right Turn'],
  ['lc_left', '4: Lane Change L'],
  ['lc_right', '5: Lane Change R'],
  ['s_left_right', '6: S-Curve L→R'],
  ['s_right_left', '7: S-Curve R→L'],
];

export const InspectorDrivingTab: React.FC<InspectorDrivingTabProps> = ({
  project,
  labelData,
  numWaypoints,
  onChangeNumWaypoints,
  onFitHandles,
  onReloadFrame,
  onUpdate,
  onSpawnTemplate,
}) => {
  const [resampling, setResampling] = useState(false);
  const [anchorX, setAnchorX] = useState(0.5);
  const [anchorY, setAnchorY] = useState(0.8);

  const handleResampleAll = async (withAnchor = false) => {
    const msg = withAnchor
      ? `Anchor P1 to (${anchorX.toFixed(2)}, ${anchorY.toFixed(2)}) & resample ALL trajectories in "${project.name}" to ${numWaypoints} pts?`
      : `Resample ALL trajectories in project "${project.name}" to ${numWaypoints} waypoints (C2 B-Spline, 4–6 handles)?`;
    if (!window.confirm(msg)) {
      return;
    }
    setResampling(true);
    try {
      const res = await API.labels.resampleProjectTrajectories(
        project.id,
        numWaypoints,
        true,
        4,
        withAnchor,
        anchorX,
        anchorY
      );
      onReloadFrame();
      alert(`Updated ${res.updated} frames to ${res.num_waypoints} waypoints.`);
    } catch (err) {
      alert(`Resample failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      setResampling(false);
    }
  };

  const handleAnchorCurrent = () => {
    const src =
      labelData.waypoints.length >= 2
        ? labelData.waypoints
        : sampleBSpline(labelData.control_points, numWaypoints);
    if (src.length < 2) return;
    const { control_points, waypoints } = anchorTrajectoryStart(src, anchorX, anchorY, numWaypoints);
    onUpdate({ control_points, waypoints });
  };

  const handleSmooth = () => {
    const src =
      labelData.control_points.length >= 3
        ? labelData.control_points
        : fitBSplineHandles(labelData.waypoints, 4);
    if (src.length < 3) return;
    const nextCtrls = smoothControlHandles(src, 0.5);
    onUpdate({ control_points: nextCtrls, waypoints: sampleBSpline(nextCtrls, numWaypoints) });
  };

  const handleRefit = (count: number) => {
    const src = labelData.waypoints.length >= 2 ? labelData.waypoints : labelData.control_points;
    if (src.length < 2) return;
    const nextCtrls = fitBSplineHandles(src, count);
    onUpdate({ control_points: nextCtrls, waypoints: sampleBSpline(nextCtrls, numWaypoints) });
  };

  return (
  <>
    <section className="space-y-2">
      <h3 className="text-[13px] font-semibold text-slate-400 uppercase tracking-wide">
        Behavioral Command
      </h3>
      <select
        value={labelData.command}
        onChange={(e) => onUpdate({ command: parseInt(e.target.value, 10) })}
        className="studio-input w-full text-[13px]"
      >
        {project.commands.map((cmd, idx) => (
          <option key={idx} value={idx}>
            {idx}: {cmd}
          </option>
        ))}
      </select>
    </section>

    <section className="space-y-2.5">
      <div className="flex items-center justify-between">
        <h3 className="text-[13px] font-semibold text-slate-400 uppercase tracking-wide">
          C2 B-Spline Path
        </h3>
        {(labelData.waypoints.length > 0 || labelData.control_points.length > 0) && (
          <button
            type="button"
            onClick={() => onUpdate({ waypoints: [], control_points: [] })}
            className="text-[13px] text-rose-400 hover:text-rose-300"
          >
            Clear Path
          </button>
        )}
      </div>

      {/* Waypoint density presets + custom input + Smooth/Refit controls */}
      <div className="p-2.5 rounded-lg bg-[#0b0d12] border border-white/10 space-y-2">
        <div className="flex items-center justify-between text-[13px]">
          <span className="text-slate-400">Sampled Points</span>
          <span className="font-mono text-emerald-400">
            {labelData.waypoints.length} pts · {labelData.control_points.length} ctrl
          </span>
        </div>
        <div className="grid grid-cols-6 gap-1">
          {WAYPOINT_PRESETS.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => onChangeNumWaypoints(n)}
              className={`py-1 rounded text-[13px] font-mono border transition-colors ${
                numWaypoints === n
                  ? 'border-emerald-500 bg-emerald-500/20 text-emerald-200 font-semibold'
                  : 'border-white/10 bg-[#171c27] text-slate-300 hover:border-white/25'
              }`}
            >
              {n}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <label className="text-[13px] text-slate-400 shrink-0">Custom:</label>
          <input
            type="number"
            min={2}
            max={100}
            value={numWaypoints}
            onChange={(e) => {
              const v = parseInt(e.target.value, 10);
              if (!Number.isNaN(v)) onChangeNumWaypoints(v);
            }}
            className="studio-input w-20 py-1 text-[13px] font-mono"
          />
          <button
            type="button"
            disabled={resampling}
            onClick={() => handleResampleAll(false).catch(console.error)}
            className="ml-auto px-2.5 py-1 rounded bg-blue-600/20 border border-blue-500/40 text-blue-200 hover:bg-blue-600/30 text-[13px] font-medium disabled:opacity-40"
          >
            {resampling ? 'Working...' : `Apply All (${numWaypoints})`}
          </button>
        </div>
        {(labelData.waypoints.length >= 2 || labelData.control_points.length >= 2) && (
          <div className="grid grid-cols-3 gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={handleSmooth}
              className="py-1 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/25 text-[13px] font-medium"
            >
              Smooth
            </button>
            <button
              type="button"
              onClick={onFitHandles}
              className="py-1 rounded bg-amber-500/15 border border-amber-500/40 text-amber-200 hover:bg-amber-500/25 text-[13px] font-medium"
            >
              4 Handles
            </button>
            <button
              type="button"
              onClick={() => handleRefit(6)}
              className="py-1 rounded bg-white/5 border border-white/15 text-slate-200 hover:bg-white/10 text-[13px] font-medium"
            >
              6 (S-Line)
            </button>
          </div>
        )}
        <div className="pt-1.5 border-t border-white/10 space-y-1.5">
          <div className="flex items-center justify-between gap-1.5 text-[13px]">
            <span className="text-slate-400 shrink-0">Anchor P1</span>
            <div className="flex items-center gap-1">
              <span className="text-slate-500">X</span>
              <input
                type="number"
                step="0.01"
                min={0}
                max={1}
                value={anchorX}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (!Number.isNaN(v)) setAnchorX(Math.max(0, Math.min(1, v)));
                }}
                className="studio-input w-16 py-0.5 px-1.5 text-[13px] font-mono"
              />
              <span className="text-slate-500">Y</span>
              <input
                type="number"
                step="0.01"
                min={0}
                max={1}
                value={anchorY}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (!Number.isNaN(v)) setAnchorY(Math.max(0, Math.min(1, v)));
                }}
                className="studio-input w-16 py-0.5 px-1.5 text-[13px] font-mono"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              disabled={labelData.waypoints.length < 2 && labelData.control_points.length < 2}
              onClick={handleAnchorCurrent}
              className="py-1 rounded bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 hover:bg-cyan-500/25 text-[13px] font-medium disabled:opacity-40"
            >
              Anchor P1
            </button>
            <button
              type="button"
              disabled={resampling}
              onClick={() => handleResampleAll(true).catch(console.error)}
              className="py-1 rounded bg-indigo-500/15 border border-indigo-500/40 text-indigo-200 hover:bg-indigo-500/25 text-[13px] font-medium disabled:opacity-40"
            >
              {resampling ? 'Working...' : 'Anchor All'}
            </button>
          </div>
        </div>
        <p className="text-[13px] text-slate-500 leading-snug">
          4 handles = smooth turn · Click curve to add handle for S-line · Right-click to remove
        </p>
      </div>

      {labelData.trajectory_3d && labelData.trajectory_3d.length > 0 && (
        <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[13px] space-y-0.5">
          <div className="font-medium text-emerald-300">
            3D Hindsight Plan ({labelData.trajectory_3d.length} pts)
          </div>
          <div className="font-mono text-slate-300">
            Range: 0 → {labelData.trajectory_3d[labelData.trajectory_3d.length - 1].x.toFixed(1)}m ·{' '}
            {labelData.trajectory_3d[labelData.trajectory_3d.length - 1].t.toFixed(1)}s
          </div>
          {labelData.camera_calibration && (
            <div className="font-mono text-slate-400">
              Cam H={labelData.camera_calibration.cam_height_m}m · FOV=
              {labelData.camera_calibration.hfov_deg}°
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-1.5 text-[13px]">
        {TEMPLATES.map(([tpl, lbl]) => (
          <button
            key={tpl}
            type="button"
            onClick={() => onSpawnTemplate(tpl)}
            className="px-2.5 py-2 rounded-md border border-white/10 bg-[#171c27] hover:border-emerald-500/50 hover:text-emerald-300 text-slate-200 text-left font-medium"
          >
            {lbl}
          </button>
        ))}
      </div>
    </section>

    <section className="space-y-3">
      <h3 className="text-[13px] font-semibold text-slate-400 uppercase tracking-wide">
        Scene &amp; Telemetry Context
      </h3>
      {(
        [
          ['weather', 'Weather', WEATHER_OPTIONS],
          ['time_of_day', 'Time of Day', TIME_OPTIONS],
          ['road_type', 'Road Type', ROAD_OPTIONS],
          ['quality_flag', 'Quality Flag', QUALITY_OPTIONS],
        ] as const
      ).map(([field, label, options]) => (
        <div key={field} className="space-y-1">
          <label className="text-[13px] text-slate-400">{label}</label>
          <select
            value={labelData.scene_attributes[field]}
            onChange={(e) =>
              onUpdate({
                scene_attributes: {
                  ...labelData.scene_attributes,
                  [field]: e.target.value,
                },
              })
            }
            className="studio-input w-full text-[13px] capitalize"
          >
            {options.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>
      ))}

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-[13px] text-slate-400">Speed (km/h)</label>
          <input
            type="number"
            step="0.5"
            value={labelData.scene_attributes.ego_speed_kmh ?? ''}
            onChange={(e) =>
              onUpdate({
                scene_attributes: {
                  ...labelData.scene_attributes,
                  ego_speed_kmh: e.target.value === '' ? null : parseFloat(e.target.value),
                },
              })
            }
            className="studio-input w-full mt-1 text-[13px]"
          />
        </div>
        <div>
          <label className="text-[13px] text-slate-400">CIPO Dist (m)</label>
          <input
            type="number"
            step="0.5"
            value={labelData.scene_attributes.cipo_distance_m ?? ''}
            onChange={(e) =>
              onUpdate({
                scene_attributes: {
                  ...labelData.scene_attributes,
                  cipo_distance_m: e.target.value === '' ? null : parseFloat(e.target.value),
                },
              })
            }
            className="studio-input w-full mt-1 text-[13px]"
          />
        </div>
      </div>
    </section>
  </>
  );
};
