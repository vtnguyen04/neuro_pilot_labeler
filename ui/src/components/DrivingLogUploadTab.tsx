import { Compass, FileSpreadsheet, Video } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { CameraPresetInfo } from '../types';
import { NumericInput } from './ui/NumericInput';

interface DrivingLogUploadTabProps {
  projectId: number;
  disabled: boolean;
  onSubmit: (
    endpoint: string,
    formData: FormData,
    progressText: string,
    formatSuccess: (res: Record<string, unknown>) => string
  ) => void;
}

export const DrivingLogUploadTab: React.FC<DrivingLogUploadTabProps> = ({
  projectId,
  disabled,
  onSubmit,
}) => {
  const [presets, setPresets] = useState<CameraPresetInfo[]>([]);
  const [presetId, setPresetId] = useState('automotive_1x');
  const [camHeight, setCamHeight] = useState(1.22);
  const [hfov, setHfov] = useState(70.0);
  const [pitch, setPitch] = useState(0.0);
  const [sampleRate, setSampleRate] = useState(5);
  const [defaultSpeed, setDefaultSpeed] = useState(5.0);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [telemetryFile, setTelemetryFile] = useState<File | null>(null);

  useEffect(() => {
    fetch('/api/v1/upload/camera-presets')
      .then((r) => (r.ok ? r.json() : []))
      .then((items: CameraPresetInfo[]) => setPresets(items))
      .catch(() => {});
  }, []);

  const applyPreset = (id: string) => {
    setPresetId(id);
    const found = presets.find((p) => p.id === id);
    if (found) {
      setCamHeight(found.cam_height_m);
      setHfov(found.hfov_deg);
      setPitch(found.pitch_deg);
    }
  };

  const handleRun = () => {
    if (!videoFile) return;
    const fd = new FormData();
    fd.append('project_id', String(projectId));
    fd.append('video', videoFile);
    if (telemetryFile) fd.append('telemetry', telemetryFile);
    fd.append('sample_rate', String(sampleRate));
    fd.append('camera_preset', presetId);
    fd.append('cam_height_m', String(camHeight));
    fd.append('hfov_deg', String(hfov));
    fd.append('pitch_deg', String(pitch));
    fd.append('default_speed_mps', String(defaultSpeed));

    const modeLabel = telemetryFile ? 'CAN/IMU Telemetry' : 'Visual Odometry';
    onSubmit(
      '/api/v1/upload/driving-log',
      fd,
      `Running Openpilot 3D Hindsight Labeling (${modeLabel})...`,
      (res) =>
        `Auto-labeled ${res.labeled_count ?? 0} frames in 3D+2D (${String(res.mode ?? modeLabel)}).`
    );
  };

  return (
    <div className="space-y-4">
      <div className="p-3 rounded-lg bg-blue-500/10 border border-blue-500/25 text-[13px] text-zinc-200 flex items-start gap-2.5">
        <Compass className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
        <span>
          Reconstructs a 33-step 3D future trajectory (0→10s) from CSV/JSONL telemetry or pure-video
          Visual Odometry and projects it onto frames automatically.
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="p-3.5 rounded-lg border border-dashed border-white/[0.16] bg-[#101114]/80 hover:border-blue-500/50 cursor-pointer block transition-colors">
          <div className="flex items-center gap-2 text-[13px] font-medium text-zinc-100">
            <Video className="w-4 h-4 text-blue-400" />
            <span>1. Driving Video (Required)</span>
          </div>
          <p className="text-[13px] text-zinc-400 mt-1 truncate">
            {videoFile ? videoFile.name : 'MP4 / AVI / MOV dashcam recording'}
          </p>
          <input
            type="file"
            accept="video/*"
            disabled={disabled}
            onChange={(e) => setVideoFile(e.target.files?.[0] || null)}
            className="hidden"
          />
        </label>

        <label className="p-3.5 rounded-lg border border-dashed border-white/[0.16] bg-[#101114]/80 hover:border-emerald-500/50 cursor-pointer block transition-colors">
          <div className="flex items-center gap-2 text-[13px] font-medium text-zinc-100">
            <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
            <span>2. Telemetry Log (Optional)</span>
          </div>
          <p className="text-[13px] text-zinc-400 mt-1 truncate">
            {telemetryFile ? telemetryFile.name : 'CSV / JSONL (t, v_ego, yaw_rate or x, y, yaw)'}
          </p>
          <input
            type="file"
            accept=".csv,.jsonl,.json"
            disabled={disabled}
            onChange={(e) => setTelemetryFile(e.target.files?.[0] || null)}
            className="hidden"
          />
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-[13px] text-zinc-300">Vehicle / Camera Preset</label>
          <select
            value={presetId}
            onChange={(e) => applyPreset(e.target.value)}
            disabled={disabled}
            className="studio-input w-full text-[13px]"
          >
            {(presets.length > 0
              ? presets
              : [
                  { id: 'automotive_1x', name: 'Standard Car / comma 3X (1:1)' },
                  { id: 'vinfast_front', name: 'SUV / VinFast Front ADAS Cam' },
                  { id: 'bfmc_rc_1_10', name: 'BFMC 1:10 Scale Autonomous Car' },
                ]
            ).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-[13px] text-zinc-300">
            Sample Rate: <span className="font-mono num text-blue-400">{sampleRate} fps</span>
          </label>
          <input
            type="range"
            min={1}
            max={20}
            value={sampleRate}
            onChange={(e) => setSampleRate(parseInt(e.target.value, 10))}
            disabled={disabled}
            className="w-full accent-blue-500 mt-2 cursor-pointer"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div>
          <label className="text-[13px] text-zinc-400">Cam Height (m)</label>
          <NumericInput
            value={camHeight}
            min={0.05}
            max={5}
            fallback={1.22}
            disabled={disabled}
            ariaLabel="Camera height meters"
            onCommit={(v) => {
              if (v !== null) setCamHeight(v);
            }}
            className="w-full mt-1"
          />
        </div>
        <div>
          <label className="text-[13px] text-zinc-400">HFOV (°)</label>
          <NumericInput
            value={hfov}
            min={20}
            max={160}
            fallback={70}
            disabled={disabled}
            ariaLabel="Horizontal field of view"
            onCommit={(v) => {
              if (v !== null) setHfov(v);
            }}
            className="w-full mt-1"
          />
        </div>
        <div>
          <label className="text-[13px] text-zinc-400">Pitch (°)</label>
          <NumericInput
            value={pitch}
            min={-45}
            max={45}
            fallback={0}
            disabled={disabled}
            ariaLabel="Camera pitch degrees"
            onCommit={(v) => {
              if (v !== null) setPitch(v);
            }}
            className="w-full mt-1"
          />
        </div>
        <div>
          <label className="text-[13px] text-zinc-400">VO Speed (m/s)</label>
          <NumericInput
            value={defaultSpeed}
            min={0.1}
            max={60}
            fallback={5}
            disabled={disabled || Boolean(telemetryFile)}
            ariaLabel="Visual odometry default speed"
            onCommit={(v) => {
              if (v !== null) setDefaultSpeed(v);
            }}
            className="w-full mt-1 disabled:opacity-40"
          />
        </div>
      </div>

      <button
        type="button"
        disabled={disabled || !videoFile}
        onClick={handleRun}
        className="w-full btn-primary py-2"
      >
        Generate 3D Hindsight Trajectories &amp; Import
      </button>
    </div>
  );
};
