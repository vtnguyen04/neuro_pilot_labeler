export type ToolMode = 'select' | 'bbox' | 'lane' | 'polygon' | 'trajectory';

export type ProjectMode = 'bbox' | 'lane' | 'polygon' | 'trajectory' | 'scene';

export interface BBox {
  cx: number;
  cy: number;
  w: number;
  h: number;
  category: number;
  id?: string;
  track_id?: number | null;
  confidence?: number | null;
  occluded?: number;
  truncated?: boolean;
  is_cipo?: boolean;
  attributes?: Record<string, string | number | boolean>;
}

export interface Waypoint {
  x: number;
  y: number;
}

export interface TrajectoryPoint3D {
  t: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  yaw: number;
  yaw_rate: number;
}

export interface CameraCalibration {
  fx?: number | null;
  fy?: number | null;
  cx?: number | null;
  cy?: number | null;
  hfov_deg: number;
  cam_height_m: number;
  pitch_deg: number;
  yaw_deg: number;
  roll_deg: number;
  width: number;
  height: number;
}

export interface CameraPresetInfo {
  id: string;
  name: string;
  cam_height_m: number;
  hfov_deg: number;
  pitch_deg: number;
  yaw_deg: number;
  roll_deg: number;
}

export interface Polyline {
  id: string;
  points: Waypoint[];
  lane_type: string;
  style: 'solid' | 'dashed' | 'double' | 'curb' | string;
  confidence?: number | null;
}

export interface Polygon {
  id: string;
  points: Waypoint[];
  category: number;
  label: string;
}

export interface SceneAttributes {
  weather: string;
  time_of_day: string;
  road_type: string;
  ego_speed_kmh?: number | null;
  curvature?: number | null;
  cipo_distance_m?: number | null;
  quality_flag: string;
}

export interface LabelState {
  command: number;
  bboxes: BBox[];
  waypoints: Waypoint[];
  control_points: Waypoint[];
  trajectory_3d?: TrajectoryPoint3D[];
  camera_calibration?: CameraCalibration | null;
  polylines: Polyline[];
  polygons: Polygon[];
  scene_attributes: SceneAttributes;
}

export interface Sample extends Partial<LabelState> {
  filename: string;
  is_labeled: boolean;
  updated_at?: string | null;
  data?: string | LabelState;
}

export interface Version {
  id: number;
  project_id: number;
  name: string;
  description?: string | null;
  created_at?: string | null;
  sample_count: number;
  path: string;
  export_format?: string;
}

export interface Project {
  id: number;
  name: string;
  description?: string | null;
  preset: string;
  modes: ProjectMode[];
  classes: string[];
  commands: string[];
  lane_types: string[];
  polygon_classes: string[];
  created_at?: string | null;
  sample_count?: number | null;
  labeled_count?: number | null;
}

export interface ProjectPreset {
  id: string;
  name: string;
  description: string;
  modes: ProjectMode[];
  classes: string[];
  commands: string[];
  lane_types: string[];
  polygon_classes: string[];
}

export interface ExportFormatInfo {
  id: string;
  name: string;
  description: string;
}

export interface AssistModelInfo {
  id: string;
  name: string;
  mode: string;
  available: boolean;
  checkpoint?: string | null;
  reason: string;
}

export interface AssistDraft {
  bboxes: BBox[];
  polylines: Polyline[];
  waypoints: Waypoint[];
  control_points?: Waypoint[];
  scene_attributes: Partial<SceneAttributes>;
  depth_overlay: string | null;
  ran_models: string[];
}

export interface Stats {
  raw: number;
  train: number;
  val: number;
  test: number;
  labeled: number;
  total: number;
}

export interface LayerVisibility {
  bboxes: boolean;
  lanes: boolean;
  polygons: boolean;
  trajectory: boolean;
  depth: boolean;
}

export interface CanvasSelection {
  kind: 'bbox' | 'lane' | 'polygon' | null;
  index: number | null;
}

export interface AnalyticsData {
  class_distribution: { id: number; name: string; count: number }[];
  command_distribution: { id: number; name: string; count: number }[];
  lane_distribution: { name: string; count: number }[];
  polygon_distribution: { name: string; count: number }[];
  weather_distribution: { name: string; count: number }[];
  time_of_day_distribution: { name: string; count: number }[];
  total_samples: number;
  labeled_samples: number;
  total_bboxes: number;
  total_waypoints: number;
  total_polylines: number;
  total_polygons: number;
  samples_with_waypoints: number;
  samples_with_lanes: number;
  samples_with_polygons: number;
}

export const DEFAULT_SCENE_ATTRIBUTES: SceneAttributes = {
  weather: 'clear',
  time_of_day: 'day',
  road_type: 'urban',
  ego_speed_kmh: null,
  curvature: null,
  cipo_distance_m: null,
  quality_flag: 'ok',
};

export const EMPTY_LABEL_STATE: LabelState = {
  command: 0,
  bboxes: [],
  waypoints: [],
  control_points: [],
  trajectory_3d: [],
  camera_calibration: null,
  polylines: [],
  polygons: [],
  scene_attributes: { ...DEFAULT_SCENE_ATTRIBUTES },
};
