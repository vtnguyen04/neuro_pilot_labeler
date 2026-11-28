import { ChevronDown } from 'lucide-react';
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
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Kbd } from '../ui/Kbd';
import { NumericInput } from '../ui/NumericInput';
import { useToast } from '../ui/Toast';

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

const PAIRED_TEMPLATES: readonly [ManeuverTemplate, string, string][] = [
  ['left', 'Left Turn', '2'],
  ['right', 'Right Turn', '3'],
  ['lc_left', 'Lane Chg L', '4'],
  ['lc_right', 'Lane Chg R', '5'],
  ['s_left_right', 'S-Curve L→R', '6'],
  ['s_right_left', 'S-Curve R→L', '7'],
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
  const { toast } = useToast();
  const [resampling, setResampling] = useState(false);
  const [anchorX, setAnchorX] = useState(0.5);
  const [anchorY, setAnchorY] = useState(0.8);
  const [batchConfirm, setBatchConfirm] = useState<null | { withAnchor: boolean }>(null);

  const executeBatchResample = async (withAnchor: boolean) => {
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
      setBatchConfirm(null);
      onReloadFrame();
      toast(`Updated ${res.updated} frames to ${res.num_waypoints} waypoints.`, 'success');
    } catch (err) {
      toast(`Resample failed: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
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

  const hasOutOfRangeCmd =
    labelData.command < 0 || labelData.command >= project.commands.length;
  const hasPath = labelData.waypoints.length >= 2 || labelData.control_points.length >= 2;

  return (
    <>
      <section className="space-y-2">
        <h3 className="text-[13px] font-semibold text-zinc-400 uppercase tracking-wider">
          Behavioral Command
        </h3>
        <select
          value={labelData.command}
          onChange={(e) => {
            onUpdate({ command: parseInt(e.target.value, 10) });
            e.currentTarget.blur();
          }}
          className="studio-input w-full text-[13px]"
        >
          {project.commands.map((cmd, idx) => (
            <option key={idx} value={idx}>
              {idx}: {cmd}
            </option>
          ))}
          {hasOutOfRangeCmd && (
            <option value={labelData.command}>#{labelData.command} (Out of schema)</option>
          )}
        </select>
      </section>

      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-[13px] font-semibold text-zinc-400 uppercase tracking-wider">
            Ego Trajectory
          </h3>
          {(labelData.waypoints.length > 0 || labelData.control_points.length > 0) && (
            <button
              type="button"
              onClick={() => onUpdate({ waypoints: [], control_points: [] })}
              className="text-[13px] text-rose-400 hover:text-rose-300"
            >
              Clear (C)
            </button>
          )}
        </div>

        <div className="p-3 rounded-lg bg-[#101114] border border-white/[0.08] space-y-2.5">
          <div className="flex items-center justify-between text-[13px]">
            <span className="text-zinc-400">Density</span>
            <span className="font-mono num text-emerald-400">
              {labelData.waypoints.length} pts · {labelData.control_points.length} ctrl
            </span>
          </div>

          <div className="grid grid-cols-6 gap-1">
            {WAYPOINT_PRESETS.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => onChangeNumWaypoints(n)}
                className={`py-1 rounded text-[13px] font-mono num border transition-colors ${
                  numWaypoints === n
                    ? 'border-blue-500/70 bg-blue-500/15 text-blue-200 font-medium'
                    : 'border-white/[0.08] bg-[#1b1e24] text-zinc-300 hover:border-white/[0.18]'
                }`}
              >
                {n}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2">
            <label className="text-[13px] text-zinc-400">Custom pts</label>
            <NumericInput
              value={numWaypoints}
              integer
              min={2}
              max={100}
              fallback={33}
              ariaLabel="Custom waypoint count"
              onCommit={(v) => {
                if (v !== null) onChangeNumWaypoints(v);
              }}
              className="w-20 py-1 text-right"
            />
          </div>

          {hasPath && (
            <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-white/[0.07]">
              <button type="button" onClick={handleSmooth} className="btn-secondary py-1 px-2">
                Smooth
              </button>
              <button type="button" onClick={onFitHandles} className="btn-secondary py-1 px-2">
                4 Ctrl
              </button>
              <button
                type="button"
                onClick={() => handleRefit(6)}
                className="btn-secondary py-1 px-2"
              >
                6 Ctrl
              </button>
            </div>
          )}

          <div className="pt-2 border-t border-white/[0.07] space-y-2">
            <div className="flex items-center justify-between gap-2 text-[13px]">
              <span className="text-zinc-400 shrink-0">Anchor P1</span>
              <div className="flex items-center gap-1.5">
                <span className="text-zinc-500 font-mono">X</span>
                <NumericInput
                  value={anchorX}
                  min={0}
                  max={1}
                  fallback={0.5}
                  ariaLabel="Anchor X"
                  onCommit={(v) => {
                    if (v !== null) setAnchorX(v);
                  }}
                  className="w-16 py-0.5 px-1.5"
                />
                <span className="text-zinc-500 font-mono">Y</span>
                <NumericInput
                  value={anchorY}
                  min={0}
                  max={1}
                  fallback={0.8}
                  ariaLabel="Anchor Y"
                  onCommit={(v) => {
                    if (v !== null) setAnchorY(v);
                  }}
                  className="w-16 py-0.5 px-1.5"
                />
              </div>
            </div>
            <button
              type="button"
              disabled={!hasPath}
              onClick={handleAnchorCurrent}
              className="w-full btn-secondary py-1.5"
            >
              Anchor Current Frame P1
            </button>
          </div>

          <details className="pt-2 border-t border-white/[0.07] group">
            <summary className="list-none cursor-pointer flex items-center justify-between text-[13px] text-zinc-400 hover:text-zinc-200 select-none">
              <span>Project-Wide Batch Ops</span>
              <ChevronDown className="w-3.5 h-3.5 transition-transform group-open:rotate-180" />
            </summary>
            <div className="grid grid-cols-2 gap-1.5 mt-2">
              <button
                type="button"
                disabled={resampling}
                onClick={() => setBatchConfirm({ withAnchor: false })}
                className="btn-secondary py-1.5 px-2 text-amber-200 border-amber-500/30"
              >
                Resample All
              </button>
              <button
                type="button"
                disabled={resampling}
                onClick={() => setBatchConfirm({ withAnchor: true })}
                className="btn-secondary py-1.5 px-2 text-amber-200 border-amber-500/30"
              >
                Anchor All
              </button>
            </div>
          </details>
        </div>

        {labelData.trajectory_3d && labelData.trajectory_3d.length > 0 && (
          <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-[13px] space-y-0.5">
            <div className="font-medium text-emerald-300">
              3D Hindsight Plan ({labelData.trajectory_3d.length} pts)
            </div>
            <div className="font-mono num text-zinc-300">
              0 → {labelData.trajectory_3d[labelData.trajectory_3d.length - 1].x.toFixed(1)}m ·{' '}
              {labelData.trajectory_3d[labelData.trajectory_3d.length - 1].t.toFixed(1)}s
            </div>
            {labelData.camera_calibration && (
              <div className="font-mono num text-zinc-400">
                H={labelData.camera_calibration.cam_height_m}m · FOV=
                {labelData.camera_calibration.hfov_deg}°
              </div>
            )}
          </div>
        )}

        {/* Balanced Templates Grid: Straight full-width + 3x2 symmetric maneuver pairs */}
        <div className="space-y-1.5 text-[13px]">
          <button
            type="button"
            onClick={() => onSpawnTemplate('straight')}
            className="w-full px-2.5 py-1.5 rounded-md border border-white/[0.08] bg-[#1b1e24] hover:bg-[#232730] hover:border-white/[0.16] text-zinc-200 flex items-center justify-between font-medium transition-colors"
          >
            <span>Straight</span>
            <Kbd>1</Kbd>
          </button>
          <div className="grid grid-cols-2 gap-1.5">
            {PAIRED_TEMPLATES.map(([tpl, lbl, key]) => (
              <button
                key={tpl}
                type="button"
                onClick={() => onSpawnTemplate(tpl)}
                className="px-2 py-1.5 rounded-md border border-white/[0.08] bg-[#1b1e24] hover:bg-[#232730] hover:border-white/[0.16] text-zinc-200 flex items-center justify-between gap-1 font-medium transition-colors"
              >
                <span className="truncate">{lbl}</span>
                <Kbd>{key}</Kbd>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Scene & Telemetry Context (Compact 2x2 Selects + 3 Numeric Fields incl. Curvature) */}
      <section className="space-y-2.5">
        <h3 className="text-[13px] font-semibold text-zinc-400 uppercase tracking-wider">
          Scene Context
        </h3>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ['weather', 'Weather', WEATHER_OPTIONS],
              ['time_of_day', 'Time', TIME_OPTIONS],
              ['road_type', 'Road', ROAD_OPTIONS],
              ['quality_flag', 'Quality', QUALITY_OPTIONS],
            ] as const
          ).map(([field, label, options]) => (
            <div key={field} className="space-y-1">
              <label className="text-[13px] text-zinc-400">{label}</label>
              <select
                value={labelData.scene_attributes[field]}
                onChange={(e) => {
                  onUpdate({
                    scene_attributes: {
                      ...labelData.scene_attributes,
                      [field]: e.target.value,
                    },
                  });
                  e.currentTarget.blur();
                }}
                className="studio-input w-full py-1 text-[13px] capitalize"
              >
                {options.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="text-[13px] text-zinc-400 block truncate">Speed</label>
            <NumericInput
              value={labelData.scene_attributes.ego_speed_kmh ?? null}
              nullable
              min={0}
              placeholder="km/h"
              ariaLabel="Ego speed km/h"
              onCommit={(v) =>
                onUpdate({
                  scene_attributes: { ...labelData.scene_attributes, ego_speed_kmh: v },
                })
              }
              className="w-full mt-1 py-1 px-2"
            />
          </div>
          <div>
            <label className="text-[13px] text-zinc-400 block truncate">CIPO m</label>
            <NumericInput
              value={labelData.scene_attributes.cipo_distance_m ?? null}
              nullable
              min={0}
              placeholder="m"
              ariaLabel="CIPO distance meters"
              onCommit={(v) =>
                onUpdate({
                  scene_attributes: { ...labelData.scene_attributes, cipo_distance_m: v },
                })
              }
              className="w-full mt-1 py-1 px-2"
            />
          </div>
          <div>
            <label className="text-[13px] text-zinc-400 block truncate">Curv</label>
            <NumericInput
              value={labelData.scene_attributes.curvature ?? null}
              nullable
              placeholder="1/m"
              ariaLabel="Road curvature"
              onCommit={(v) =>
                onUpdate({
                  scene_attributes: { ...labelData.scene_attributes, curvature: v },
                })
              }
              className="w-full mt-1 py-1 px-2"
            />
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={batchConfirm !== null}
        title={batchConfirm?.withAnchor ? 'Anchor & Resample All Frames' : 'Resample All Project Trajectories'}
        description={
          batchConfirm?.withAnchor
            ? `Anchor P1 to (${anchorX.toFixed(2)}, ${anchorY.toFixed(2)}) and resample every trajectory in "${project.name}" to ${numWaypoints} waypoints?`
            : `Resample every trajectory in "${project.name}" to ${numWaypoints} C2 B-Spline waypoints?`
        }
        confirmLabel={batchConfirm?.withAnchor ? 'Anchor All' : 'Resample All'}
        variant="primary"
        busy={resampling}
        onCancel={() => setBatchConfirm(null)}
        onConfirm={() => {
          if (batchConfirm) executeBatchResample(batchConfirm.withAnchor);
        }}
      />
    </>
  );
};
