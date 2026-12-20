import type Database from 'better-sqlite3';
import {
  computeDurationSeconds,
  type CreateProjectRequest,
  type CreateTimeEntryRequest,
  type ProjectDetail,
  type ProjectStatus,
  type ProjectSummary,
  type TimeEntry,
  type UpdateProjectRequest,
  type UpdateTimeEntryRequest,
} from '@ptt/shared';
import { conflict, notFound, validationError } from '../errors.js';

interface ProjectRow {
  id: number;
  name: string;
  status: ProjectStatus;
  notes: string | null;
  created_at: string;
  completed_at: string | null;
}

interface TimeEntryRow {
  id: number;
  project_id: number;
  started_at: string;
  ended_at: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
}

function normalizeProjectName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw validationError('Project name cannot be empty.');
  }
  if (trimmed.length > 120) {
    throw validationError('Project name must be 120 characters or fewer.');
  }
  return trimmed;
}

function normalizeIsoTimestamp(raw: string, fieldName: string): string {
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) {
    throw validationError(`Invalid timestamp for ${fieldName}.`);
  }
  return new Date(ms).toISOString();
}

function normalizeOptionalText(raw: string | null | undefined): string | null {
  if (raw === undefined || raw === null) {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === 'SQLITE_CONSTRAINT_UNIQUE'
  );
}

export class TrackerService {
  private readonly db: Database.Database;
  private readonly now: () => Date;

  constructor(db: Database.Database, now: () => Date = () => new Date()) {
    this.db = db;
    this.now = now;
  }

  private mapEntry(row: TimeEntryRow, currentTime: Date): TimeEntry {
    return {
      id: row.id,
      projectId: row.project_id,
      startedAt: row.started_at,
      endedAt: row.ended_at,
      durationSeconds: computeDurationSeconds(row.started_at, row.ended_at, currentTime),
      note: row.note,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private buildSummary(row: ProjectRow, entries: TimeEntryRow[], currentTime: Date): ProjectSummary {
    let completedSeconds = 0;
    let activeEntry: TimeEntryRow | null = null;

    for (const entry of entries) {
      if (entry.ended_at === null) {
        activeEntry = entry;
      } else {
        completedSeconds += computeDurationSeconds(entry.started_at, entry.ended_at, currentTime);
      }
    }

    const activeSeconds = activeEntry
      ? computeDurationSeconds(activeEntry.started_at, null, currentTime)
      : 0;

    return {
      id: row.id,
      name: row.name,
      status: row.status,
      notes: row.notes,
      createdAt: row.created_at,
      completedAt: row.completed_at,
      completedSeconds,
      totalSeconds: completedSeconds + activeSeconds,
      isRunning: activeEntry !== null,
      activeEntryId: activeEntry?.id ?? null,
      activeEntryStartedAt: activeEntry?.started_at ?? null,
      entryCount: entries.length,
    };
  }

  private getProjectRowOrThrow(id: number): ProjectRow {
    const row = this.db
      .prepare('SELECT * FROM projects WHERE id = ?')
      .get(id) as ProjectRow | undefined;
    if (!row) {
      throw notFound(`Project ${id} was not found.`);
    }
    return row;
  }

  private getActiveProjectRowByNameOrThrow(rawName: string): ProjectRow {
    const name = normalizeProjectName(rawName);
    const row = this.db
      .prepare("SELECT * FROM projects WHERE status = 'active' AND lower(name) = lower(?)")
      .get(name) as ProjectRow | undefined;
    if (!row) {
      throw notFound(`No active project named "${name}" was found.`);
    }
    return row;
  }

  private getEntriesForProject(projectId: number): TimeEntryRow[] {
    return this.db
      .prepare(
        'SELECT * FROM time_entries WHERE project_id = ? ORDER BY started_at DESC, id DESC'
      )
      .all(projectId) as TimeEntryRow[];
  }

  listProjects(statusFilter: 'active' | 'completed' | 'all' = 'all'): ProjectSummary[] {
    const currentTime = this.now();
    const projectRows = (
      statusFilter === 'all'
        ? this.db.prepare('SELECT * FROM projects ORDER BY created_at DESC, id DESC').all()
        : this.db
            .prepare('SELECT * FROM projects WHERE status = ? ORDER BY created_at DESC, id DESC')
            .all(statusFilter)
    ) as ProjectRow[];

    if (projectRows.length === 0) {
      return [];
    }

    const entriesByProject = new Map<number, TimeEntryRow[]>();
    const allEntries = this.db
      .prepare('SELECT * FROM time_entries ORDER BY started_at DESC, id DESC')
      .all() as TimeEntryRow[];

    for (const entry of allEntries) {
      const list = entriesByProject.get(entry.project_id);
      if (list) {
        list.push(entry);
      } else {
        entriesByProject.set(entry.project_id, [entry]);
      }
    }

    const summaries = projectRows.map((row) =>
      this.buildSummary(row, entriesByProject.get(row.id) ?? [], currentTime)
    );

    // Running projects first, then active, then completed, preserving recency within each group
    summaries.sort((a, b) => {
      if (a.isRunning !== b.isRunning) return a.isRunning ? -1 : 1;
      if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
      return b.createdAt.localeCompare(a.createdAt) || b.id - a.id;
    });

    return summaries;
  }

  getProjectDetail(id: number): ProjectDetail {
    const currentTime = this.now();
    const row = this.getProjectRowOrThrow(id);
    const entryRows = this.getEntriesForProject(id);
    const summary = this.buildSummary(row, entryRows, currentTime);
    return {
      ...summary,
      entries: entryRows.map((e) => this.mapEntry(e, currentTime)),
    };
  }

  createProject(input: CreateProjectRequest): ProjectSummary {
    const name = normalizeProjectName(input.name);
    const notes = normalizeOptionalText(input.notes);
    const currentTime = this.now();
    const nowIso = currentTime.toISOString();

    try {
      const result = this.db
        .prepare(
          `INSERT INTO projects (name, status, notes, created_at, completed_at)
           VALUES (?, 'active', ?, ?, NULL)`
        )
        .run(name, notes, nowIso);
      const id = Number(result.lastInsertRowid);
      const row = this.getProjectRowOrThrow(id);
      return this.buildSummary(row, [], currentTime);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw conflict(`An active project named "${name}" already exists.`);
      }
      throw err;
    }
  }

  updateProject(id: number, input: UpdateProjectRequest): ProjectSummary {
    const currentTime = this.now();
    const nowIso = currentTime.toISOString();

    const tx = this.db.transaction(() => {
      const existing = this.getProjectRowOrThrow(id);

      const nextName = input.name !== undefined ? normalizeProjectName(input.name) : existing.name;
      const nextNotes =
        input.notes !== undefined ? normalizeOptionalText(input.notes) : existing.notes;
      const nextStatus: ProjectStatus = input.status ?? existing.status;

      let nextCompletedAt = existing.completed_at;
      if (existing.status === 'active' && nextStatus === 'completed') {
        // Auto-stop any running entry when completing
        this.db
          .prepare(
            `UPDATE time_entries
             SET ended_at = ?, updated_at = ?
             WHERE project_id = ? AND ended_at IS NULL`
          )
          .run(nowIso, nowIso, id);
        nextCompletedAt = nowIso;
      } else if (existing.status === 'completed' && nextStatus === 'active') {
        nextCompletedAt = null;
      }

      try {
        this.db
          .prepare(
            `UPDATE projects
             SET name = ?, notes = ?, status = ?, completed_at = ?
             WHERE id = ?`
          )
          .run(nextName, nextNotes, nextStatus, nextCompletedAt, id);
      } catch (err) {
        if (isUniqueConstraintError(err)) {
          throw conflict(`An active project named "${nextName}" already exists.`);
        }
        throw err;
      }

      const updated = this.getProjectRowOrThrow(id);
      const entries = this.getEntriesForProject(id);
      return this.buildSummary(updated, entries, currentTime);
    });

    return tx();
  }

  deleteProject(id: number): void {
    const result = this.db.prepare('DELETE FROM projects WHERE id = ?').run(id);
    if (result.changes === 0) {
      throw notFound(`Project ${id} was not found.`);
    }
  }

  startProjectById(id: number): { project: ProjectSummary; entry: TimeEntry } {
    const currentTime = this.now();
    const nowIso = currentTime.toISOString();

    const tx = this.db.transaction(() => {
      const row = this.getProjectRowOrThrow(id);
      if (row.status !== 'active') {
        throw conflict(`Project "${row.name}" is completed and cannot be started.`);
      }

      try {
        const result = this.db
          .prepare(
            `INSERT INTO time_entries (project_id, started_at, ended_at, note, created_at, updated_at)
             VALUES (?, ?, NULL, NULL, ?, ?)`
          )
          .run(row.id, nowIso, nowIso, nowIso);

        const entryRow = this.db
          .prepare('SELECT * FROM time_entries WHERE id = ?')
          .get(Number(result.lastInsertRowid)) as TimeEntryRow;

        const entries = this.getEntriesForProject(row.id);
        return {
          project: this.buildSummary(row, entries, currentTime),
          entry: this.mapEntry(entryRow, currentTime),
        };
      } catch (err) {
        if (isUniqueConstraintError(err)) {
          throw conflict(`Project "${row.name}" is already running.`);
        }
        throw err;
      }
    });

    return tx();
  }

  stopProjectById(id: number): { project: ProjectSummary; entry: TimeEntry } {
    const currentTime = this.now();
    const nowIso = currentTime.toISOString();

    const tx = this.db.transaction(() => {
      const row = this.getProjectRowOrThrow(id);
      if (row.status !== 'active') {
        throw conflict(`Project "${row.name}" is completed and cannot be stopped.`);
      }

      const openEntry = this.db
        .prepare('SELECT * FROM time_entries WHERE project_id = ? AND ended_at IS NULL')
        .get(row.id) as TimeEntryRow | undefined;

      if (!openEntry) {
        throw conflict(`Project "${row.name}" is not currently running.`);
      }

      this.db
        .prepare('UPDATE time_entries SET ended_at = ?, updated_at = ? WHERE id = ?')
        .run(nowIso, nowIso, openEntry.id);

      const updatedEntry = this.db
        .prepare('SELECT * FROM time_entries WHERE id = ?')
        .get(openEntry.id) as TimeEntryRow;

      const entries = this.getEntriesForProject(row.id);
      return {
        project: this.buildSummary(row, entries, currentTime),
        entry: this.mapEntry(updatedEntry, currentTime),
      };
    });

    return tx();
  }

  completeProjectById(id: number): { project: ProjectSummary; closedEntry: TimeEntry | null } {
    const currentTime = this.now();
    const nowIso = currentTime.toISOString();

    const tx = this.db.transaction(() => {
      const row = this.getProjectRowOrThrow(id);
      if (row.status === 'completed') {
        throw conflict(`Project "${row.name}" is already completed.`);
      }

      const openEntry = this.db
        .prepare('SELECT * FROM time_entries WHERE project_id = ? AND ended_at IS NULL')
        .get(row.id) as TimeEntryRow | undefined;

      let closedEntry: TimeEntry | null = null;
      if (openEntry) {
        this.db
          .prepare('UPDATE time_entries SET ended_at = ?, updated_at = ? WHERE id = ?')
          .run(nowIso, nowIso, openEntry.id);
        const closedRow = this.db
          .prepare('SELECT * FROM time_entries WHERE id = ?')
          .get(openEntry.id) as TimeEntryRow;
        closedEntry = this.mapEntry(closedRow, currentTime);
      }

      this.db
        .prepare("UPDATE projects SET status = 'completed', completed_at = ? WHERE id = ?")
        .run(nowIso, row.id);

      const updatedProject = this.getProjectRowOrThrow(row.id);
      const entries = this.getEntriesForProject(row.id);
      return {
        project: this.buildSummary(updatedProject, entries, currentTime),
        closedEntry,
      };
    });

    return tx();
  }

  startProjectByName(name: string): { project: ProjectSummary; entry: TimeEntry } {
    const row = this.getActiveProjectRowByNameOrThrow(name);
    return this.startProjectById(row.id);
  }

  stopProjectByName(name: string): { project: ProjectSummary; entry: TimeEntry } {
    const row = this.getActiveProjectRowByNameOrThrow(name);
    return this.stopProjectById(row.id);
  }

  completeProjectByName(name: string): { project: ProjectSummary; closedEntry: TimeEntry | null } {
    const row = this.getActiveProjectRowByNameOrThrow(name);
    return this.completeProjectById(row.id);
  }

  createTimeEntry(
    projectId: number,
    input: CreateTimeEntryRequest
  ): { entry: TimeEntry; project: ProjectSummary } {
    const currentTime = this.now();
    const nowIso = currentTime.toISOString();

    const row = this.getProjectRowOrThrow(projectId);
    const startedAt = normalizeIsoTimestamp(input.startedAt, 'startedAt');
    const endedAt = normalizeIsoTimestamp(input.endedAt, 'endedAt');

    if (Date.parse(endedAt) <= Date.parse(startedAt)) {
      throw validationError('End time must be after start time.');
    }

    const note = normalizeOptionalText(input.note);

    const result = this.db
      .prepare(
        `INSERT INTO time_entries (project_id, started_at, ended_at, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(row.id, startedAt, endedAt, note, nowIso, nowIso);

    const entryRow = this.db
      .prepare('SELECT * FROM time_entries WHERE id = ?')
      .get(Number(result.lastInsertRowid)) as TimeEntryRow;

    const entries = this.getEntriesForProject(row.id);
    return {
      entry: this.mapEntry(entryRow, currentTime),
      project: this.buildSummary(row, entries, currentTime),
    };
  }

  updateTimeEntry(
    entryId: number,
    input: UpdateTimeEntryRequest
  ): { entry: TimeEntry; project: ProjectSummary } {
    const currentTime = this.now();
    const nowIso = currentTime.toISOString();

    const tx = this.db.transaction(() => {
      const existing = this.db
        .prepare('SELECT * FROM time_entries WHERE id = ?')
        .get(entryId) as TimeEntryRow | undefined;
      if (!existing) {
        throw notFound(`Time entry ${entryId} was not found.`);
      }

      const projectRow = this.getProjectRowOrThrow(existing.project_id);

      const nextStartedAt =
        input.startedAt !== undefined
          ? normalizeIsoTimestamp(input.startedAt, 'startedAt')
          : existing.started_at;

      let nextEndedAt: string | null = existing.ended_at;
      if (input.endedAt !== undefined) {
        if (input.endedAt === null) {
          if (projectRow.status !== 'active') {
            throw conflict('Cannot reopen a timer on a completed project.');
          }
          nextEndedAt = null;
        } else {
          nextEndedAt = normalizeIsoTimestamp(input.endedAt, 'endedAt');
        }
      }

      if (nextEndedAt !== null && Date.parse(nextEndedAt) <= Date.parse(nextStartedAt)) {
        throw validationError('End time must be after start time.');
      }

      const nextNote =
        input.note !== undefined ? normalizeOptionalText(input.note) : existing.note;

      try {
        this.db
          .prepare(
            `UPDATE time_entries
             SET started_at = ?, ended_at = ?, note = ?, updated_at = ?
             WHERE id = ?`
          )
          .run(nextStartedAt, nextEndedAt, nextNote, nowIso, entryId);
      } catch (err) {
        if (isUniqueConstraintError(err)) {
          throw conflict(`Project "${projectRow.name}" already has an active running timer.`);
        }
        throw err;
      }

      const updatedRow = this.db
        .prepare('SELECT * FROM time_entries WHERE id = ?')
        .get(entryId) as TimeEntryRow;

      const entries = this.getEntriesForProject(projectRow.id);
      return {
        entry: this.mapEntry(updatedRow, currentTime),
        project: this.buildSummary(projectRow, entries, currentTime),
      };
    });

    return tx();
  }

  deleteTimeEntry(entryId: number): ProjectSummary {
    const currentTime = this.now();
    const existing = this.db
      .prepare('SELECT * FROM time_entries WHERE id = ?')
      .get(entryId) as TimeEntryRow | undefined;

    if (!existing) {
      throw notFound(`Time entry ${entryId} was not found.`);
    }

    this.db.prepare('DELETE FROM time_entries WHERE id = ?').run(entryId);
    const projectRow = this.getProjectRowOrThrow(existing.project_id);
    const entries = this.getEntriesForProject(projectRow.id);
    return this.buildSummary(projectRow, entries, currentTime);
  }
}
