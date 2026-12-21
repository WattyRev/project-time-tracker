import type {
  ApiErrorResponse,
  CreateProjectRequest,
  CreateTimeEntryRequest,
  HealthResponse,
  ProjectDetail,
  ProjectSummary,
  TimeEntry,
  TriggerUpdateResponse,
  UpdateProjectRequest,
  UpdateStatusResponse,
  UpdateTimeEntryRequest,
} from '@ptt/shared';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (init?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(url, {
    ...init,
    headers: {
      ...headers,
      ...(init?.headers as Record<string, string> | undefined),
    },
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const data = (await response.json()) as T | ApiErrorResponse;
  if (!response.ok) {
    const err = data as ApiErrorResponse;
    throw new Error(err?.message || `Request failed with status ${response.status}`);
  }

  return data as T;
}

export const api = {
  getHealth(): Promise<HealthResponse> {
    return request<HealthResponse>('/api/health');
  },

  getUpdateStatus(refresh = false): Promise<UpdateStatusResponse> {
    return request<UpdateStatusResponse>(
      refresh ? '/api/update/status?refresh=true' : '/api/update/status'
    );
  },

  triggerUpdate(): Promise<TriggerUpdateResponse> {
    return request<TriggerUpdateResponse>('/api/update/trigger', { method: 'POST' });
  },

  async listProjects(status: 'active' | 'completed' | 'all' = 'all'): Promise<ProjectSummary[]> {
    const data = await request<{ projects: ProjectSummary[] }>(`/api/projects?status=${status}`);
    return data.projects;
  },

  async getProject(id: number): Promise<ProjectDetail> {
    const data = await request<{ project: ProjectDetail }>(`/api/projects/${id}`);
    return data.project;
  },

  async createProject(payload: CreateProjectRequest): Promise<ProjectSummary> {
    const data = await request<{ project: ProjectSummary }>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return data.project;
  },

  async updateProject(id: number, payload: UpdateProjectRequest): Promise<ProjectSummary> {
    const data = await request<{ project: ProjectSummary }>(`/api/projects/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return data.project;
  },

  deleteProject(id: number): Promise<void> {
    return request<void>(`/api/projects/${id}`, { method: 'DELETE' });
  },

  startProject(id: number): Promise<{ project: ProjectSummary; entry: TimeEntry }> {
    return request(`/api/projects/${id}/start`, { method: 'POST' });
  },

  stopProject(id: number): Promise<{ project: ProjectSummary; entry: TimeEntry }> {
    return request(`/api/projects/${id}/stop`, { method: 'POST' });
  },

  completeProject(
    id: number
  ): Promise<{ project: ProjectSummary; closedEntry: TimeEntry | null }> {
    return request(`/api/projects/${id}/complete`, { method: 'POST' });
  },

  createTimeEntry(
    projectId: number,
    payload: CreateTimeEntryRequest
  ): Promise<{ entry: TimeEntry; project: ProjectSummary }> {
    return request(`/api/projects/${projectId}/entries`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateTimeEntry(
    entryId: number,
    payload: UpdateTimeEntryRequest
  ): Promise<{ entry: TimeEntry; project: ProjectSummary }> {
    return request(`/api/time-entries/${entryId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  async deleteTimeEntry(entryId: number): Promise<ProjectSummary> {
    const data = await request<{ project: ProjectSummary }>(`/api/time-entries/${entryId}`, {
      method: 'DELETE',
    });
    return data.project;
  },
};
