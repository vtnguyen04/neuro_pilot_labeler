import {
  AnalyticsData,
  AssistDraft,
  AssistModelInfo,
  ExportFormatInfo,
  FlywheelItem,
  FlywheelMode,
  FlywheelOverview,
  FlywheelScanJob,
  LabelState,
  Project,
  ProjectMode,
  ProjectPreset,
  Sample,
  SimilarClustersResponse,
  SimilarSearchResponse,
  Stats,
  Version,
} from '../types';

const BASE_URL = '/api/v1';

function formatApiErrorDetail(detail: unknown, fallback: string): string {
  if (!detail) return fallback;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object') {
          const rec = item as { loc?: unknown[]; msg?: string };
          const loc = Array.isArray(rec.loc) ? rec.loc.filter((x) => x !== 'body').join('.') : '';
          return loc ? `${loc}: ${rec.msg || 'Invalid value'}` : rec.msg || JSON.stringify(item);
        }
        return String(item);
      })
      .join('; ');
  }
  if (typeof detail === 'object') {
    const rec = detail as { message?: string };
    return rec.message || JSON.stringify(detail);
  }
  return String(detail);
}

async function fetchJSON<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${BASE_URL}${endpoint}`, {
    ...options,
    headers: {
      ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...options.headers,
    },
  });

  let payload: unknown = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  } else {
    const txt = await response.text().catch(() => '');
    if (txt) {
      try {
        payload = JSON.parse(txt);
      } catch {
        payload = txt;
      }
    }
  }

  if (!response.ok) {
    const rec = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
    const msg = formatApiErrorDetail(
      rec?.detail ?? rec?.message ?? (typeof payload === 'string' ? payload : null),
      `HTTP ${response.status} ${response.statusText}`.trim()
    );
    throw new Error(msg);
  }

  if (
    payload &&
    typeof payload === 'object' &&
    !Array.isArray(payload) &&
    (payload as Record<string, unknown>).status === 'error'
  ) {
    throw new Error(
      formatApiErrorDetail((payload as Record<string, unknown>).message, 'Operation failed')
    );
  }

  return payload as T;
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
  summary?: boolean;
  sort_by?: string;
  pool?: string;
  min_error?: number;
  error_flag?: string;
}

export const API = {
  labels: {
    getPresets: () => fetchJSON<ProjectPreset[]>('/labels/presets'),
    list: (params: ListSamplesParams, signal?: AbortSignal) => {
      const query = new URLSearchParams();
      Object.entries(params).forEach(([key, val]) => {
        if (val !== undefined && val !== null && val !== '') {
          query.append(key, String(val));
        }
      });
      return fetchJSON<Sample[]>(`/labels/?${query.toString()}`, { signal });
    },
    getStats: (projectId?: number, signal?: AbortSignal) => {
      const query = projectId ? `?project_id=${projectId}` : '';
      return fetchJSON<Stats>(`/labels/stats${query}`, { signal });
    },
    getProjects: (signal?: AbortSignal) => fetchJSON<Project[]>('/labels/projects', { signal }),
    getProject: (projectId: number, signal?: AbortSignal) =>
      fetchJSON<Project>(`/labels/projects/${projectId}`, { signal }),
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
      fetchJSON<{ status: string }>(`/labels/projects/${projectId}`, { method: 'DELETE' }),
    mergeProjects: (projectIds: number[], newName: string, description?: string) =>
      fetchJSON<{ status: string; new_project_id: number }>('/labels/projects/merge', {
        method: 'POST',
        body: JSON.stringify({ project_ids: projectIds, new_name: newName, description }),
      }),
    deleteClass: (projectId: number, classIndex: number) =>
      fetchJSON<{ status: string; classes: string[] }>(
        `/labels/projects/${projectId}/classes/${classIndex}`,
        { method: 'DELETE' }
      ),
    getAnalytics: (projectId: number, signal?: AbortSignal) =>
      fetchJSON<AnalyticsData>(`/labels/projects/${projectId}/analytics`, { signal }),
    resampleProjectTrajectories: (
      projectId: number,
      numWaypoints: number,
      fitHandles = true,
      numHandles = 4,
      anchorStart = false,
      anchorX = 0.5,
      anchorY = 0.8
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
    deleteVersion: (versionId: number) =>
      fetchJSON<{ status: string }>(`/versions/${versionId}`, { method: 'DELETE' }),
    downloadVersion: (versionId: number) => `${BASE_URL}/versions/${versionId}/download`,

    get: (filename: string, signal?: AbortSignal) =>
      fetchJSON<Sample>(`/labels/${encodeURIComponent(filename)}`, { signal }),
    save: (filename: string, data: LabelState) =>
      fetchJSON<{ status: string; image: string; is_labeled?: boolean }>(
        `/labels/${encodeURIComponent(filename)}`,
        {
          method: 'POST',
          body: JSON.stringify(data),
        }
      ),
    propagate: (filename: string, sourceFilename: string, includeTrajectory = true) =>
      fetchJSON<LabelState & { status: string }>(`/labels/${encodeURIComponent(filename)}/propagate`, {
        method: 'POST',
        body: JSON.stringify({
          source_filename: sourceFilename,
          include_trajectory: includeTrajectory,
        }),
      }),
    delete: (filename: string) =>
      fetchJSON<{ status: string; physical_file_removed?: boolean }>(
        `/labels/${encodeURIComponent(filename)}`,
        { method: 'DELETE' }
      ),
    deleteBatch: (filenames: string[]) =>
      fetchJSON<{ status: string; deleted_count: number; files_removed?: number }>(
        '/labels/batch/delete',
        {
          method: 'POST',
          body: JSON.stringify({ filenames }),
        }
      ),
    deleteByFilter: (params: ListSamplesParams) =>
      fetchJSON<{ status: string; deleted_count: number; files_removed?: number; message?: string }>(
        '/labels/batch/delete-by-filter',
        {
          method: 'POST',
          body: JSON.stringify(params),
        }
      ),
    reset: (filename: string) =>
      fetchJSON<{ status: string; image: string }>(`/labels/${encodeURIComponent(filename)}/reset`, {
        method: 'POST',
      }),
    duplicate: (filename: string, newFilename: string) =>
      fetchJSON<{ status: string; new_image: string }>(
        `/labels/${encodeURIComponent(filename)}/duplicate?new_filename=${encodeURIComponent(newFilename)}`,
        { method: 'POST' }
      ),
  },
  assist: {
    listModels: () => fetchJSON<AssistModelInfo[]>('/assist/models'),
    predict: (
      filename: string,
      options: {
        models: string[];
        confThres?: number;
        command?: number;
        includeBBoxes?: boolean;
        includeWaypoints?: boolean;
        includeDepthOverlay?: boolean;
        checkpointPath?: string | null;
      }
    ) =>
      fetchJSON<AssistDraft>(`/assist/predict/${encodeURIComponent(filename)}`, {
        method: 'POST',
        body: JSON.stringify({
          models: options.models,
          conf_thres: options.confThres ?? 0.35,
          command: options.command ?? 0,
          include_bboxes: options.includeBBoxes ?? true,
          include_waypoints: options.includeWaypoints ?? true,
          include_depth_overlay: options.includeDepthOverlay ?? false,
          checkpoint_path: options.checkpointPath?.trim() || null,
        }),
      }),
  },
  flywheel: {
    overview: (projectId: number, signal?: AbortSignal) =>
      fetchJSON<FlywheelOverview>(`/flywheel/${projectId}/overview`, { signal }),
    startScan: (
      projectId: number,
      opts: {
        limit?: number | null;
        only_unscanned?: boolean;
        checkpoint_path?: string | null;
        conf_thres?: number;
      }
    ) =>
      fetchJSON<FlywheelScanJob>(`/flywheel/${projectId}/scan`, {
        method: 'POST',
        body: JSON.stringify(opts),
      }),
    cancelScan: (projectId: number) =>
      fetchJSON<FlywheelScanJob>(`/flywheel/${projectId}/scan/cancel`, { method: 'POST' }),
    queue: (
      projectId: number,
      mode: FlywheelMode,
      limit = 60,
      offset = 0,
      signal?: AbortSignal,
      opts?: { min_error?: number | null; error_flag?: string }
    ) => {
      const q = new URLSearchParams({
        mode,
        limit: String(limit),
        offset: String(offset),
      });
      if (opts?.min_error !== undefined && opts.min_error !== null) {
        q.set('min_error', String(opts.min_error));
      }
      if (opts?.error_flag) q.set('error_flag', opts.error_flag);
      return fetchJSON<FlywheelItem[]>(`/flywheel/${projectId}/queue?${q.toString()}`, { signal });
    },
    queueCount: (
      projectId: number,
      mode: FlywheelMode,
      opts?: { min_error?: number | null; error_flag?: string },
      signal?: AbortSignal
    ) => {
      const q = new URLSearchParams({ mode });
      if (opts?.min_error !== undefined && opts.min_error !== null) {
        q.set('min_error', String(opts.min_error));
      }
      if (opts?.error_flag) q.set('error_flag', opts.error_flag);
      return fetchJSON<{ count: number }>(`/flywheel/${projectId}/queue/count?${q.toString()}`, {
        signal,
      });
    },
    similar: (
      projectId: number,
      filename: string,
      topK = 0,
      includeUnlabeled = true,
      checkpointPath?: string | null,
      signal?: AbortSignal,
      minSim = 0,
      includeData = true
    ) => {
      const q = new URLSearchParams({
        top_k: String(topK),
        min_sim: String(minSim),
        include_unlabeled: String(includeUnlabeled),
        include_data: String(includeData),
      });
      if (checkpointPath?.trim()) q.set('checkpoint_path', checkpointPath.trim());
      return fetchJSON<SimilarSearchResponse>(
        `/flywheel/${projectId}/similar/${encodeURIComponent(filename)}?${q.toString()}`,
        { signal }
      );
    },
    clusters: (
      projectId: number,
      opts?: {
        sim_threshold?: number;
        min_cluster_size?: number;
        sort_by?: 'inconsistency' | 'size';
        limit?: number;
        offset?: number;
      },
      signal?: AbortSignal
    ) => {
      const q = new URLSearchParams({
        sim_threshold: String(opts?.sim_threshold ?? 0.85),
        min_cluster_size: String(opts?.min_cluster_size ?? 3),
        sort_by: opts?.sort_by ?? 'inconsistency',
        limit: String(opts?.limit ?? 40),
        offset: String(opts?.offset ?? 0),
      });
      return fetchJSON<SimilarClustersResponse>(
        `/flywheel/${projectId}/clusters?${q.toString()}`,
        { signal }
      );
    },
    pseudoLabel: (
      projectId: number,
      opts: {
        max_frames?: number;
        min_det_conf?: number;
        max_uncertainty?: number;
        checkpoint_path?: string | null;
      }
    ) =>
      fetchJSON<{ status: string; scanned: number; accepted: number; skipped: number }>(
        `/flywheel/${projectId}/pseudo-label`,
        { method: 'POST', body: JSON.stringify(opts) }
      ),
    freezeGoldVal: (projectId: number, count: number, replace = false) =>
      fetchJSON<{ status: string; locked_count: number; replace: boolean }>(
        `/flywheel/${projectId}/gold-val/freeze`,
        { method: 'POST', body: JSON.stringify({ count, replace }) }
      ),
    bulkDagger: (projectId: number, filenames: string[], isDagger = true, weight = 2.5) =>
      fetchJSON<{ status: string; updated: number; is_dagger: boolean }>(
        `/flywheel/${projectId}/dagger/bulk`,
        { method: 'POST', body: JSON.stringify({ filenames, is_dagger: isDagger, weight }) }
      ),
    getSample: (filename: string, signal?: AbortSignal) =>
      fetchJSON<FlywheelItem>(`/flywheel/sample/${encodeURIComponent(filename)}`, { signal }),
    patchFlags: (
      filename: string,
      patch: {
        is_dagger?: boolean;
        is_gold_val?: boolean;
        is_pseudo?: boolean;
        sample_weight?: number;
      }
    ) =>
      fetchJSON<FlywheelItem>(`/flywheel/sample/${encodeURIComponent(filename)}/flags`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    recordCorrection: (
      filename: string,
      aiDraft: Record<string, unknown>,
      savedLabel: Record<string, unknown>
    ) =>
      fetchJSON<FlywheelItem>(`/flywheel/sample/${encodeURIComponent(filename)}/correction`, {
        method: 'POST',
        body: JSON.stringify({ ai_draft: aiDraft, saved_label: savedLabel }),
      }),
  },
};
