/** Shared semantic color palette and self-driving taxonomy tokens. */

export const CLASS_COLORS: string[] = [
  '#3b82f6', // Cobalt Blue
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#ef4444', // Rose Red
  '#06b6d4', // Cyan
  '#a855f7', // Violet
  '#f97316', // Orange
  '#84cc16', // Lime
  '#ec4899', // Pink
  '#14b8a6', // Teal
  '#6366f1', // Indigo
  '#eab308', // Yellow
];

export const LANE_COLORS: Record<string, string> = {
  left_ego: '#38bdf8',
  right_ego: '#38bdf8',
  left_outer: '#818cf8',
  right_outer: '#818cf8',
  center: '#10b981',
  road_edge_left: '#f43f5e',
  road_edge_right: '#f43f5e',
  stop_line: '#f59e0b',
};

export const POLYGON_COLORS: string[] = [
  '#10b981', // drivable_ego
  '#06b6d4', // drivable_alt
  '#f59e0b', // crosswalk
  '#64748b', // sidewalk
  '#f97316', // construction
  '#ef4444', // obstacle_zone
];

export const LANE_STYLES = ['solid', 'dashed', 'double', 'curb'] as const;

export const WEATHER_OPTIONS = ['clear', 'cloudy', 'rain', 'fog', 'snow'] as const;
export const TIME_OPTIONS = ['day', 'dusk', 'night'] as const;
export const ROAD_OPTIONS = ['urban', 'highway', 'intersection', 'roundabout', 'parking'] as const;
export const QUALITY_OPTIONS = ['ok', 'blur', 'glare', 'occluded', 'skip'] as const;

export const getClassColor = (category: number): string =>
  CLASS_COLORS[Math.abs(category) % CLASS_COLORS.length];

export const getLaneColor = (laneType: string): string =>
  LANE_COLORS[laneType] || '#38bdf8';

export const getPolygonColor = (category: number): string =>
  POLYGON_COLORS[Math.abs(category) % POLYGON_COLORS.length];
