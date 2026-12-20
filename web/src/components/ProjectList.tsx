import { useState, type FormEvent } from 'react';
import { formatDuration, type ProjectSummary } from '@ptt/shared';
import { formatLocalDate, liveProjectSeconds } from '../utils/datetime';

type FilterTab = 'active' | 'completed' | 'all';

interface ProjectListProps {
  projects: ProjectSummary[];
  filter: FilterTab;
  nowMs: number;
  busyProjectId: number | null;
  onFilterChange: (filter: FilterTab) => void;
  onCreate: (name: string, notes: string) => Promise<void>;
  onStart: (id: number) => void;
  onStop: (id: number) => void;
  onComplete: (id: number) => void;
  onSelect: (id: number) => void;
}

export function ProjectList({
  projects,
  filter,
  nowMs,
  busyProjectId,
  onFilterChange,
  onCreate,
  onStart,
  onStop,
  onComplete,
  onSelect,
}: ProjectListProps) {
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [creating, setCreating] = useState(false);

  const filtered = projects.filter((project) => {
    if (filter !== 'all' && project.status !== filter) {
      return false;
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        project.name.toLowerCase().includes(q) ||
        (project.notes?.toLowerCase().includes(q) ?? false)
      );
    }
    return true;
  });

  const activeCount = projects.filter((p) => p.status === 'active').length;
  const completedCount = projects.filter((p) => p.status === 'completed').length;

  async function handleCreateSubmit(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      await onCreate(newName.trim(), newNotes.trim());
      setNewName('');
      setNewNotes('');
      setShowCreate(false);
    } finally {
      setCreating(false);
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-800 bg-slate-900 p-1">
          {(
            [
              { id: 'active', label: `Active (${activeCount})` },
              { id: 'completed', label: `Completed (${completedCount})` },
              { id: 'all', label: `All (${projects.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onFilterChange(tab.id)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                filter === tab.id
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-1 items-center justify-end gap-2 sm:flex-initial">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter projects..."
            className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none sm:w-52"
          />
          <button
            type="button"
            onClick={() => setShowCreate((prev) => !prev)}
            className="shrink-0 rounded-lg bg-sky-500 px-3.5 py-1.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400"
          >
            {showCreate ? 'Cancel' : '+ New Project'}
          </button>
        </div>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreateSubmit}
          className="rounded-xl border border-slate-800 bg-slate-900 p-4"
        >
          <h3 className="mb-3 text-sm font-semibold text-white">Create New Project</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-slate-400" htmlFor="new-project-name">
                Project Name
              </label>
              <input
                id="new-project-name"
                type="text"
                required
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Essentials"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400" htmlFor="new-project-notes">
                Notes (optional)
              </label>
              <input
                id="new-project-notes"
                type="text"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder="e.g. Red/black ripstop, custom spar"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>
          <div className="mt-3 flex justify-end">
            <button
              type="submit"
              disabled={creating || !newName.trim()}
              className="rounded-lg bg-sky-500 px-4 py-1.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
            >
              {creating ? 'Creating...' : 'Create Project'}
            </button>
          </div>
        </form>
      )}

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/40 px-6 py-12 text-center">
          <p className="text-sm text-slate-400">
            {projects.length === 0
              ? 'No projects yet. Say "Create project essentials" to Home Assistant or click "+ New Project" above.'
              : 'No projects match the current filter.'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-800/80 overflow-hidden rounded-xl border border-slate-800 bg-slate-900/70">
          {filtered.map((project) => {
            const totalSec = liveProjectSeconds(
              project.completedSeconds,
              project.activeEntryStartedAt,
              nowMs
            );
            const isBusy = busyProjectId === project.id;

            return (
              <div
                key={project.id}
                className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5 transition hover:bg-slate-800/40"
              >
                <button
                  type="button"
                  onClick={() => onSelect(project.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-white">{project.name}</span>
                    {project.isRunning ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        Running
                      </span>
                    ) : project.status === 'completed' ? (
                      <span className="rounded-full bg-slate-700/70 px-2 py-0.5 text-xs font-medium text-slate-300">
                        Completed
                      </span>
                    ) : (
                      <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-xs font-medium text-sky-300">
                        Active
                      </span>
                    )}
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                    <span>
                      {project.entryCount} {project.entryCount === 1 ? 'session' : 'sessions'}
                    </span>
                    <span>Created {formatLocalDate(project.createdAt)}</span>
                    {project.completedAt && (
                      <span>Completed {formatLocalDate(project.completedAt)}</span>
                    )}
                    {project.notes && (
                      <span className="truncate text-slate-500">{project.notes}</span>
                    )}
                  </div>
                </button>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onSelect(project.id)}
                    className="font-mono text-base font-semibold text-slate-100 hover:text-sky-300"
                    title="Inspect time log"
                  >
                    {formatDuration(totalSec, project.isRunning)}
                  </button>

                  {project.status === 'active' && (
                    <div className="flex items-center gap-1.5">
                      {project.isRunning ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onStop(project.id)}
                          className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
                        >
                          Stop
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onStart(project.id)}
                          className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
                        >
                          Start
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onComplete(project.id)}
                        className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
                        title="Complete and archive project"
                      >
                        Complete
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => onSelect(project.id)}
                    className="rounded-lg border border-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-700 hover:text-white"
                  >
                    Log
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
