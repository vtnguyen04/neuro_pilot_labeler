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

export type FlywheelMode =
  | 'error'
  | 'uncertainty'
  | 'similar'
  | 'priority'
  | 'correction'
  | 'dagger'
  | 'gold_val'
  | 'pseudo';

export interface FlywheelScanJob {
  status: 'idle' | 'running' | 'cancelling' | 'cancelled' | 'completed' | 'error';
  processed: number;
  total: number;
  fps?: number;
  model_tag?: string;
  error?: string | null;
}

export interface FlywheelOverview {
  project_id: number;
  total_samples: number;
  labeled_samples: number;
  unlabeled_samples: number;
  scanned_samples: number;
  embedded_samples: number;
  suspected_errors: number;
  high_errors?: number;
  critical_errors?: number;
  error_flag_counts?: Record<string, number>;
  high_uncertainty: number;
  corrected_count: number;
  dagger_count: number;
  gold_val_count: number;
  pseudo_count: number;
  mean_error: number;
  mean_uncertainty: number;
  mean_weight: number;
  model_tag: string;
  last_scanned_at?: string | null;
  scan_job: FlywheelScanJob;
}

export interface FlywheelPredSummary {
  [key: string]: unknown;
  pred_bboxes?: BBox[];
  pred_waypoints?: Waypoint[];
}

export interface FlywheelItem {
  filename: string;
  project_id?: number;
  is_labeled?: boolean;
  data?: string | Partial<LabelState> | null;
  model_tag?: string;
  error_score: number;
  uncertainty_score: number;
  priority_score: number;
  correction_delta: number;
  sample_weight: number;
  is_dagger: boolean;
  is_gold_val: boolean;
  is_pseudo: boolean;
  error_flags: string[];
  pred_summary: FlywheelPredSummary;
  has_embedding: boolean;
  scanned_at?: string | null;
}

export interface SimilarMatch {
  filename: string;
  similarity: number;
  is_labeled: boolean;
  data?: string | Partial<LabelState> | null;
  error_score: number;
  uncertainty_score: number;
  is_dagger: boolean;
  is_gold_val: boolean;
  error_flags: string[];
}

export interface SimilarSearchResponse {
  seed_filename: string;
  seed?: SimilarMatch;
  total_indexed: number;
  matches: SimilarMatch[];
}

export interface ClusterPreviewItem {
  filename: string;
  similarity: number;
  is_labeled: boolean;
  data?: string | Partial<LabelState> | null;
}

export interface SimilarCluster {
  cluster_id: number;
  seed_filename: string;
  size: number;
  labeled_count: number;
  avg_similarity: number;
  inconsistency_score: number;
  flags: string[];
  filenames: string[];
  preview_items: ClusterPreviewItem[];
}

export interface SimilarClustersResponse {
  project_id: number;
  total_embedded: number;
  total_clusters: number;
  clustered_frames: number;
  inconsistent_clusters: number;
  sim_threshold: number;
  clusters: SimilarCluster[];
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
