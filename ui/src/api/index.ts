import {
  AnalyticsData,
  AssistDraft,
  AssistModelInfo,
  ExportFormatInfo,
  LabelState,
  Project,
  ProjectMode,
  ProjectPreset,
  Sample,
  Stats,
  Version,
} from '../types';

const BASE_URL = '/api/v1';

async function fetchJSON<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${BASE_URL}${endpoint}`, {
    ...options,
    headers: {
      ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...options.headers,
    },
  });
  if (!response.ok) {
    let detail = response.statusText;
    try {
      const err = await response.json();
      if (err?.detail) detail = String(err.detail);
    } catch {
      // ignore non-json errors
    }
    throw new Error(detail);
  }
  return response.json();
}

export interface ListSamplesParams {
  limit?: number;
  offset?: number;
  is_labeled?: boolean;
  split?: string;
  project_id?: number;
  class_id?: number;
  command?: number;
  has_control_points?: boolean;
  has_lanes?: boolean;
  has_polygons?: boolean;
  weather?: string;
  time_of_day?: string;
  search?: string;
}

export const API = {
  labels: {
    getPresets: () => fetchJSON<ProjectPreset[]>('/labels/presets'),
    list: (params: ListSamplesParams) => {
      const query = new URLSearchParams();
      Object.entries(params).forEach(([key, val]) => {
        if (val !== undefined && val !== null && val !== '') {
          query.append(key, String(val));
        }
      });
      return fetchJSON<Sample[]>(`/labels/?${query.toString()}`);
    },
    getStats: (projectId?: number) => {
      const query = projectId ? `?project_id=${projectId}` : '';
      return fetchJSON<Stats>(`/labels/stats${query}`);
    },
    uploadData: (projectId: number, files: FileList) => {
      const formData = new FormData();
      for (let i = 0; i < files.length; i++) {
        formData.append('files', files[i]);
      }
      return fetchJSON(`/labels/projects/${projectId}/upload`, { method: 'POST', body: formData });
    },
    getProjects: () => fetchJSON<Project[]>('/labels/projects'),
    getProject: (projectId: number) => fetchJSON<Project>(`/labels/projects/${projectId}`),
    createProject: (payload: {
      name: string;
      description?: string;
      preset?: string;
      modes?: ProjectMode[];
      classes?: string[];
      commands?: string[];
    }) =>
      fetchJSON<number>('/labels/projects', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateProjectConfig: (
      projectId: number,
      payload: {
        modes?: ProjectMode[];
        classes?: string[];
        commands?: string[];
        lane_types?: string[];
        polygon_classes?: string[];
      }
    ) =>
      fetchJSON<Project>(`/labels/projects/${projectId}/config`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    deleteProject: (projectId: number) =>
      fetchJSON(`/labels/projects/${projectId}`, { method: 'DELETE' }),
    mergeProjects: (projectIds: number[], newName: string, description?: string) =>
      fetchJSON<{ status: string; new_project_id: number }>('/labels/projects/merge', {
        method: 'POST',
        body: JSON.stringify({ project_ids: projectIds, new_name: newName, description }),
      }),
    getClasses: (projectId: number) => fetchJSON<string[]>(`/labels/projects/${projectId}/classes`),
    getCommands: (projectId: number) =>
      fetchJSON<string[]>(`/labels/projects/${projectId}/commands`),
    deleteClass: (projectId: number, classIndex: number) =>
      fetchJSON(`/labels/projects/${projectId}/classes/${classIndex}`, { method: 'DELETE' }),
    updateClasses: (projectId: number, classes: string[]) =>
      fetchJSON(`/labels/projects/${projectId}/classes`, {
        method: 'POST',
        body: JSON.stringify(classes),
      }),
    updateCommands: (projectId: number, commands: string[]) =>
      fetchJSON(`/labels/projects/${projectId}/commands`, {
        method: 'POST',
        body: JSON.stringify(commands),
      }),
    getAnalytics: (projectId: number) =>
      fetchJSON<AnalyticsData>(`/labels/projects/${projectId}/analytics`),
    resampleProjectTrajectories: (
      projectId: number,
      numWaypoints: number,
      fitHandles = true,
      numHandles = 4,
      anchorStart = false,
      anchorX = 0.5,
      anchorY = 0.78
    ) =>
      fetchJSON<{
        status: string;
        updated: number;
        skipped: number;
        num_waypoints: number;
        max_deviation_norm: number;
      }>(`/labels/projects/${projectId}/resample-trajectories`, {
        method: 'POST',
        body: JSON.stringify({
          num_waypoints: numWaypoints,
          fit_handles: fitHandles,
          num_handles: numHandles,
          anchor_start: anchorStart,
          anchor_x: anchorX,
          anchor_y: anchorY,
        }),
      }),

    getExportFormats: () => fetchJSON<ExportFormatInfo[]>('/versions/formats'),
    getVersions: (projectId: number) => fetchJSON<Version[]>(`/versions/?project_id=${projectId}`),
    publish: (payload: {
      project_id: number;
      name: string;
      description?: string;
      train_ratio: number;
      val_ratio: number;
      test_ratio: number;
      resize_width?: number;
      resize_height?: number;
      export_format: string;
    }) =>
      fetchJSON('/versions/', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    deleteVersion: (versionId: number) => fetchJSON(`/versions/${versionId}`, { method: 'DELETE' }),
    downloadVersion: (versionId: number) => `${BASE_URL}/versions/${versionId}/download`,

    get: (filename: string) => fetchJSON<Sample>(`/labels/${encodeURIComponent(filename)}`),
    save: (filename: string, data: LabelState) =>
      fetchJSON(`/labels/${encodeURIComponent(filename)}`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    propagate: (filename: string, sourceFilename: string) =>
      fetchJSON<LabelState & { status: string }>(`/labels/${encodeURIComponent(filename)}/propagate`, {
        method: 'POST',
        body: JSON.stringify({ source_filename: sourceFilename }),
      }),
    delete: (filename: string) =>
      fetchJSON(`/labels/${encodeURIComponent(filename)}`, { method: 'DELETE' }),
    deleteBatch: (filenames: string[]) =>
      fetchJSON('/labels/batch/delete', {
        method: 'POST',
        body: JSON.stringify({ filenames }),
      }),
    deleteByFilter: (params: ListSamplesParams) =>
      fetchJSON<{ deleted_count?: number; message?: string }>('/labels/batch/delete-by-filter', {
        method: 'POST',
        body: JSON.stringify(params),
      }),
    reset: (filename: string) =>
      fetchJSON(`/labels/${encodeURIComponent(filename)}/reset`, { method: 'POST' }),
    duplicate: (filename: string, newFilename: string) =>
      fetchJSON(
        `/labels/${encodeURIComponent(filename)}/duplicate?new_filename=${encodeURIComponent(newFilename)}`,
        { method: 'POST' }
      ),
  },
  assist: {
    listModels: () => fetchJSON<AssistModelInfo[]>('/assist/models'),
    predict: (
      filename: string,
      models: string[],
      confThres: number = 0.45,
      includeDepthOverlay: boolean = false
    ) =>
      fetchJSON<AssistDraft>(`/assist/predict/${encodeURIComponent(filename)}`, {
        method: 'POST',
        body: JSON.stringify({
          models,
          conf_thres: confThres,
          include_depth_overlay: includeDepthOverlay,
        }),
      }),
  },
};
