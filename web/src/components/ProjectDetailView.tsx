import { useState, type FormEvent } from 'react';
import { formatDuration, type ProjectDetail, type TimeEntry } from '@ptt/shared';
import { api } from '../api/client';
import {
  formatLocalDate,
  formatLocalDateTime,
  isoToLocalInput,
  liveProjectSeconds,
  liveSessionSeconds,
  localInputToIso,
} from '../utils/datetime';

interface ProjectDetailViewProps {
  project: ProjectDetail;
  nowMs: number;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onDeleted: () => Promise<void>;
  onError: (message: string) => void;
}

export function ProjectDetailView({
  project,
  nowMs,
  onBack,
  onRefresh,
  onDeleted,
  onError,
}: ProjectDetailViewProps) {
  const [busy, setBusy] = useState(false);

  // Project edit state
  const [editingMeta, setEditingMeta] = useState(false);
  const [metaName, setMetaName] = useState(project.name);
  const [metaNotes, setMetaNotes] = useState(project.notes ?? '');

  // Manual entry creation state
  const [showAddEntry, setShowAddEntry] = useState(false);
  const [addStart, setAddStart] = useState(() =>
    isoToLocalInput(new Date(Date.now() - 60 * 60 * 1000).toISOString())
  );
  const [addEnd, setAddEnd] = useState(() => isoToLocalInput(new Date().toISOString()));
  const [addNote, setAddNote] = useState('');

  // Inline entry edit state
  const [editingEntryId, setEditingEntryId] = useState<number | null>(null);
  const [editStart, setEditStart] = useState('');
  const [editEnd, setEditEnd] = useState('');
  const [editNote, setEditNote] = useState('');

  const totalSec = liveProjectSeconds(
    project.completedSeconds,
    project.activeEntryStartedAt,
    nowMs
  );

  async function runAction(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  }

  function startEditingMeta() {
    setMetaName(project.name);
    setMetaNotes(project.notes ?? '');
    setEditingMeta(true);
  }

  async function handleSaveMeta(e: FormEvent) {
    e.preventDefault();
    await runAction(async () => {
      await api.updateProject(project.id, {
        name: metaName.trim(),
        notes: metaNotes.trim() || null,
      });
      setEditingMeta(false);
    });
  }

  async function handleDeleteProject() {
    const confirmed = window.confirm(
      `Delete "${project.name}" and all ${project.entryCount} time entries? This cannot be undone.`
    );
    if (!confirmed) return;
    setBusy(true);
    try {
      await api.deleteProject(project.id);
      await onDeleted();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to delete project.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddEntry(e: FormEvent) {
    e.preventDefault();
    await runAction(async () => {
      await api.createTimeEntry(project.id, {
        startedAt: localInputToIso(addStart),
        endedAt: localInputToIso(addEnd),
        note: addNote.trim() || null,
      });
      setAddNote('');
      setShowAddEntry(false);
    });
  }

  function beginEditEntry(entry: TimeEntry) {
    setEditingEntryId(entry.id);
    setEditStart(isoToLocalInput(entry.startedAt));
    // Default end time to now when fixing a forgotten running timer
    setEditEnd(isoToLocalInput(entry.endedAt ?? new Date().toISOString()));
    setEditNote(entry.note ?? '');
  }

  async function handleSaveEntry(e: FormEvent, entryId: number) {
    e.preventDefault();
    await runAction(async () => {
      await api.updateTimeEntry(entryId, {
        startedAt: localInputToIso(editStart),
        endedAt: editEnd ? localInputToIso(editEnd) : null,
        note: editNote.trim() || null,
      });
      setEditingEntryId(null);
    });
  }

  async function handleDeleteEntry(entryId: number) {
    if (!window.confirm('Delete this time entry?')) return;
    await runAction(async () => {
      await api.deleteTimeEntry(entryId);
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-400 transition hover:text-white"
        >
          &larr; Back to Projects
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {project.status === 'active' ? (
            <>
              {project.isRunning ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => runAction(() => api.stopProject(project.id).then(() => undefined))}
                  className="rounded-lg bg-amber-500 px-3.5 py-1.5 text-sm font-semibold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
                >
                  Stop Timer
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(() => api.startProject(project.id).then(() => undefined))
                  }
                  className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
                >
                  Start Timer
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(() => api.completeProject(project.id).then(() => undefined))
                }
                className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-1.5 text-sm font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
              >
                Complete Project
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                runAction(() =>
                  api.updateProject(project.id, { status: 'active' }).then(() => undefined)
                )
              }
              className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-3.5 py-1.5 text-sm font-medium text-sky-300 transition hover:bg-sky-500/20 disabled:opacity-50"
            >
              Reopen Project
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={startEditingMeta}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white disabled:opacity-50"
          >
            Edit
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={handleDeleteProject}
            className="rounded-lg border border-rose-500/30 bg-rose-950/30 px-3 py-1.5 text-sm font-medium text-rose-300 transition hover:bg-rose-900/50 disabled:opacity-50"
          >
            Delete
          </button>
        </div>
      </div>

      {/* Project Summary Card */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        {editingMeta ? (
          <form onSubmit={handleSaveMeta} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-slate-400" htmlFor="edit-project-name">
                  Project Name
                </label>
                <input
                  id="edit-project-name"
                  type="text"
                  required
                  value={metaName}
                  onChange={(e) => setMetaName(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400" htmlFor="edit-project-notes">
                  Notes
                </label>
                <input
                  id="edit-project-notes"
                  type="text"
                  value={metaNotes}
                  onChange={(e) => setMetaNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingMeta(false)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || !metaName.trim()}
                className="rounded-lg bg-sky-500 px-3.5 py-1.5 text-sm font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
              >
                Save Changes
              </button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-2xl font-bold text-white">{project.name}</h2>
                {project.isRunning ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    Running
                  </span>
                ) : project.status === 'completed' ? (
                  <span className="rounded-full bg-slate-700/70 px-2.5 py-0.5 text-xs font-medium text-slate-300">
                    Completed
                  </span>
                ) : (
                  <span className="rounded-full bg-sky-500/15 px-2.5 py-0.5 text-xs font-medium text-sky-300">
                    Active
                  </span>
                )}
              </div>
              {project.notes && <p className="mt-1.5 text-sm text-slate-400">{project.notes}</p>}
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                <span>ID #{project.id}</span>
                <span>Created {formatLocalDate(project.createdAt)}</span>
                {project.completedAt && (
                  <span>Completed {formatLocalDate(project.completedAt)}</span>
                )}
              </div>
            </div>

            <div className="text-right">
              <div className="text-xs uppercase tracking-wider text-slate-400">
                Total Build Time
              </div>
              <div className="mt-0.5 font-mono text-3xl font-bold text-white">
                {formatDuration(totalSec, project.isRunning)}
              </div>
              <div className="text-xs text-slate-500">
                {project.entryCount} {project.entryCount === 1 ? 'session' : 'sessions'}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Time Log Section */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-white">Time Log</h3>
            <p className="text-xs text-slate-400">
              Edit any entry to correct forgotten timer stops, or add missed sessions manually.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddEntry((prev) => !prev)}
            className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-100 transition hover:bg-slate-700"
          >
            {showAddEntry ? 'Cancel' : '+ Add Manual Entry'}
          </button>
        </div>

        {showAddEntry && (
          <form
            onSubmit={handleAddEntry}
            className="rounded-xl border border-slate-800 bg-slate-900 p-4"
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-slate-400" htmlFor="add-entry-start">
                  Start Time
                </label>
                <input
                  id="add-entry-start"
                  type="datetime-local"
                  required
                  value={addStart}
                  onChange={(e) => setAddStart(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400" htmlFor="add-entry-end">
                  End Time
                </label>
                <input
                  id="add-entry-end"
                  type="datetime-local"
                  required
                  value={addEnd}
                  onChange={(e) => setAddEnd(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400" htmlFor="add-entry-note">
                  Note (optional)
                </label>
                <input
                  id="add-entry-note"
                  type="text"
                  value={addNote}
                  onChange={(e) => setAddNote(e.target.value)}
                  placeholder="e.g. Bridle assembly"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-sky-500 px-4 py-1.5 text-sm font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
              >
                Add Entry
              </button>
            </div>
          </form>
        )}

        {project.entries.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/40 px-6 py-10 text-center text-sm text-slate-400">
            No time entries recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80 overflow-hidden rounded-xl border border-slate-800 bg-slate-900/70">
            {project.entries.map((entry) => {
              const isEditing = editingEntryId === entry.id;
              const isRunningEntry = entry.endedAt === null;
              const seconds = isRunningEntry
                ? liveSessionSeconds(entry.startedAt, nowMs)
                : entry.durationSeconds;

              if (isEditing) {
                return (
                  <form
                    key={entry.id}
                    onSubmit={(e) => handleSaveEntry(e, entry.id)}
                    className="space-y-3 bg-slate-900 p-4"
                  >
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-xs text-slate-400">Start Time</label>
                        <input
                          type="datetime-local"
                          required
                          value={editStart}
                          onChange={(e) => setEditStart(e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white focus:border-sky-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-slate-400">
                          End Time {isRunningEntry ? '(setting this stops the timer)' : ''}
                        </label>
                        <input
                          type="datetime-local"
                          required
                          value={editEnd}
                          onChange={(e) => setEditEnd(e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white focus:border-sky-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-slate-400">Note</label>
                        <input
                          type="text"
                          value={editNote}
                          onChange={(e) => setEditNote(e.target.value)}
                          placeholder="Reason for edit or session note"
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingEntryId(null)}
                        className="rounded-lg border border-slate-700 px-3 py-1 text-xs text-slate-300 hover:bg-slate-800"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={busy}
                        className="rounded-lg bg-sky-500 px-3.5 py-1 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                      >
                        Save Entry
                      </button>
                    </div>
                  </form>
                );
              }

              return (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 text-sm text-slate-200">
                      <span>{formatLocalDateTime(entry.startedAt)}</span>
                      <span className="text-slate-500">&rarr;</span>
                      {entry.endedAt ? (
                        <span>{formatLocalDateTime(entry.endedAt)}</span>
                      ) : (
                        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-300">
                          Running now
                        </span>
                      )}
                    </div>
                    {entry.note && <p className="text-xs text-slate-400">{entry.note}</p>}
                  </div>

                  <div className="flex items-center gap-3">
                    <span
                      className={`font-mono text-sm font-semibold ${
                        isRunningEntry ? 'text-emerald-300' : 'text-slate-200'
                      }`}
                    >
                      {formatDuration(seconds, isRunningEntry)}
                    </span>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => beginEditEntry(entry)}
                      className="rounded-md border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white disabled:opacity-50"
                    >
                      Edit
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDeleteEntry(entry.id)}
                      className="rounded-md border border-rose-500/30 px-2.5 py-1 text-xs font-medium text-rose-300 transition hover:bg-rose-950/60 disabled:opacity-50"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
