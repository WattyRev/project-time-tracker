import { useCallback, useEffect, useState } from 'react';
import type {
  HealthResponse,
  ProjectDetail,
  ProjectSummary,
  UpdateStatusResponse,
} from '@ptt/shared';
import { api } from './api/client';
import { ActiveTimersBanner } from './components/ActiveTimersBanner';
import { ProjectDetailView } from './components/ProjectDetailView';
import { ProjectList } from './components/ProjectList';

type FilterTab = 'active' | 'completed' | 'all';

export function App() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selectedProject, setSelectedProject] = useState<ProjectDetail | null>(null);
  const [filter, setFilter] = useState<FilterTab>('active');
  const [loading, setLoading] = useState(true);
  const [busyProjectId, setBusyProjectId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatusResponse | null>(null);
  const [updating, setUpdating] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [showUpToDate, setShowUpToDate] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadProjects = useCallback(async () => {
    try {
      const list = await api.listProjects('all');
      setProjects(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load projects.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSelectedProject = useCallback(async (id: number) => {
    try {
      const detail = await api.getProject(id);
      setSelectedProject(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load project.');
      setSelectedId(null);
      setSelectedProject(null);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    await loadProjects();
    if (selectedId !== null) {
      await loadSelectedProject(selectedId);
    }
  }, [loadProjects, loadSelectedProject, selectedId]);

  useEffect(() => {
    void loadProjects();
    void api.getHealth().then(setHealth).catch(() => undefined);
    void api.getUpdateStatus().then(setUpdateStatus).catch(() => undefined);

    const updateInterval = window.setInterval(() => {
      void api.getUpdateStatus().then(setUpdateStatus).catch(() => undefined);
    }, 15 * 60 * 1000);
    return () => window.clearInterval(updateInterval);
  }, [loadProjects]);

  useEffect(() => {
    if (selectedId !== null) {
      void loadSelectedProject(selectedId);
    } else {
      setSelectedProject(null);
    }
  }, [selectedId, loadSelectedProject]);

  // Keep UI in sync with Home Assistant voice commands via polling and focus refresh
  useEffect(() => {
    const onFocus = () => void refreshAll();
    window.addEventListener('focus', onFocus);
    const interval = window.setInterval(() => void refreshAll(), 15_000);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.clearInterval(interval);
    };
  }, [refreshAll]);

  const runningProjects = projects.filter((p) => p.isRunning);
  const anyRunning = runningProjects.length > 0 || (selectedProject?.isRunning ?? false);

  useEffect(() => {
    if (!anyRunning) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [anyRunning]);

  async function handleCreateProject(name: string, notes: string) {
    setError(null);
    try {
      await api.createProject({ name, notes: notes || null });
      await loadProjects();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project.');
      throw err;
    }
  }

  async function runProjectAction(id: number, action: () => Promise<unknown>) {
    setError(null);
    setBusyProjectId(id);
    try {
      await action();
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyProjectId(null);
    }
  }

  useEffect(() => {
    if (!showUpToDate) return;
    const timer = window.setTimeout(() => setShowUpToDate(false), 4000);
    return () => window.clearTimeout(timer);
  }, [showUpToDate]);

  async function handleCheckForUpdates() {
    if (checkingUpdate || updating) return;
    setError(null);
    setShowUpToDate(false);
    setCheckingUpdate(true);

    try {
      const status = await api.getUpdateStatus(true);
      setUpdateStatus(status);
      if (status.error) {
        setError(`Update check failed: ${status.error}`);
      } else if (!status.updateAvailable) {
        setShowUpToDate(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to check for updates.');
    } finally {
      setCheckingUpdate(false);
    }
  }

  async function handleTriggerUpdate() {
    if (updating) return;
    setError(null);
    setUpdating(true);
    const previousSha = health?.gitSha ?? updateStatus?.currentSha ?? null;

    try {
      await api.triggerUpdate();
    } catch (err) {
      setUpdating(false);
      setError(err instanceof Error ? err.message : 'Failed to trigger update.');
      return;
    }

    let sawDisconnect = false;
    const deadline = Date.now() + 90_000;

    while (Date.now() < deadline) {
      await new Promise((resolve) => window.setTimeout(resolve, 2000));
      try {
        const nextHealth = await api.getHealth();
        if ((previousSha && nextHealth.gitSha !== previousSha) || sawDisconnect) {
          window.location.reload();
          return;
        }
      } catch {
        sawDisconnect = true;
      }
    }

    setUpdating(false);
    setError(
      'Update was triggered, but the server did not report a new version within 90 seconds. Try refreshing.'
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4">
          <button
            type="button"
            onClick={() => setSelectedId(null)}
            className="text-left transition hover:opacity-80"
          >
            <h1 className="text-lg font-bold tracking-tight text-white">Project Time Tracker</h1>
            <p className="text-xs text-slate-400">Workshop builds &amp; voice-logged time</p>
          </button>

          <button
            type="button"
            onClick={() => void refreshAll()}
            className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-700 hover:text-white"
          >
            Refresh
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-4 py-6">
        {error && (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-500/40 bg-rose-950/50 px-4 py-2.5 text-sm text-rose-200">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-xs font-semibold text-rose-300 hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}

        {loading ? (
          <div className="py-16 text-center text-sm text-slate-400">Loading projects...</div>
        ) : selectedProject ? (
          <ProjectDetailView
            project={selectedProject}
            nowMs={nowMs}
            onBack={() => setSelectedId(null)}
            onRefresh={refreshAll}
            onDeleted={async () => {
              setSelectedId(null);
              setSelectedProject(null);
              await loadProjects();
            }}
            onError={setError}
          />
        ) : (
          <>
            <ActiveTimersBanner
              runningProjects={runningProjects}
              nowMs={nowMs}
              busyProjectId={busyProjectId}
              onStop={(id) => runProjectAction(id, () => api.stopProject(id))}
              onSelect={setSelectedId}
            />

            <ProjectList
              projects={projects}
              filter={filter}
              nowMs={nowMs}
              busyProjectId={busyProjectId}
              onFilterChange={setFilter}
              onCreate={handleCreateProject}
              onStart={(id) => runProjectAction(id, () => api.startProject(id))}
              onStop={(id) => runProjectAction(id, () => api.stopProject(id))}
              onComplete={(id) => runProjectAction(id, () => api.completeProject(id))}
              onSelect={setSelectedId}
            />
          </>
        )}
      </main>

      <footer className="mx-auto mt-8 max-w-4xl border-t border-slate-900 px-4 py-4 text-xs text-slate-500">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>Self-hosted SQLite time tracker</span>
          <div className="flex flex-wrap items-center gap-3">
            {updating ? (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-950/50 px-2.5 py-1 text-xs font-medium text-amber-200">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
                Updating...
              </span>
            ) : updateStatus?.updateAvailable ? (
              updateStatus.canTriggerUpdate ? (
                <button
                  type="button"
                  onClick={() => void handleTriggerUpdate()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-950/60 px-2.5 py-1 text-xs font-medium text-emerald-200 transition hover:border-emerald-400 hover:bg-emerald-900/70 hover:text-white"
                  title={
                    updateStatus.latestSha
                      ? `Pull and restart with image ${updateStatus.latestSha}`
                      : 'Pull and restart with the latest image'
                  }
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  Update available{updateStatus.latestSha ? ` (${updateStatus.latestSha})` : ''}
                </button>
              ) : (
                <span
                  className="inline-flex items-center gap-1.5 rounded-md border border-sky-500/30 bg-sky-950/40 px-2.5 py-1 text-xs font-medium text-sky-300"
                  title="Newer image available on GHCR. Enable the Watchtower updater profile to update from the UI."
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
                  Update available{updateStatus.latestSha ? ` (${updateStatus.latestSha})` : ''}
                </span>
              )
            ) : null}
            {!updating && !updateStatus?.updateAvailable && (
              <button
                type="button"
                onClick={() => void handleCheckForUpdates()}
                disabled={checkingUpdate}
                className="rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-300 transition hover:border-slate-700 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                {checkingUpdate ? 'Checking...' : showUpToDate ? 'Up to date' : 'Check for updates'}
              </button>
            )}
            {health && (
              <span className="font-mono">
                {health.version} ({health.gitSha})
              </span>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
