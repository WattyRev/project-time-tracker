export type ProjectStatus = 'active' | 'completed';

export interface ProjectSummary {
  id: number;
  name: string;
  status: ProjectStatus;
  notes: string | null;
  createdAt: string;
  completedAt: string | null;
  /** Accumulated seconds across all completed entries (excludes currently running entry). */
  completedSeconds: number;
  /** Total accumulated seconds including any currently running entry at query time. */
  totalSeconds: number;
  isRunning: boolean;
  activeEntryId: number | null;
  activeEntryStartedAt: string | null;
  entryCount: number;
}

export interface TimeEntry {
  id: number;
  projectId: number;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectDetail extends ProjectSummary {
  entries: TimeEntry[];
}

export interface HaCommandRequest {
  name: string;
}

export interface HaCommandResponse {
  ok: true;
  message: string;
  project: ProjectSummary;
  entry?: TimeEntry | null;
}

export interface ApiErrorResponse {
  ok: false;
  error: string;
  message: string;
}

export interface HealthResponse {
  status: 'ok';
  version: string;
  gitSha: string;
  timestamp: string;
}

export interface UpdateStatusResponse {
  currentVersion: string;
  currentSha: string;
  latestSha: string | null;
  latestVersion: string | null;
  updateAvailable: boolean;
  canTriggerUpdate: boolean;
  checkedAt: string | null;
  error: string | null;
}

export interface TriggerUpdateResponse {
  ok: true;
  message: string;
}

export interface CreateProjectRequest {
  name: string;
  notes?: string | null;
}

export interface UpdateProjectRequest {
  name?: string;
  notes?: string | null;
  status?: ProjectStatus;
}

export interface CreateTimeEntryRequest {
  startedAt: string;
  endedAt: string;
  note?: string | null;
}

export interface UpdateTimeEntryRequest {
  startedAt?: string;
  endedAt?: string | null;
  note?: string | null;
}
