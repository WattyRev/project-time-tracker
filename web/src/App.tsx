import { useCallback, useEffect, useState } from 'react';
import type { HealthResponse, ProjectDetail, ProjectSummary } from '@ptt/shared';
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

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4">
          <button
            type="button"
            onClick={() => setSelectedId(null)}
            className="text-left"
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
          {health && (
            <span className="font-mono">
              {health.version} ({health.gitSha})
            </span>
          )}
        </div>
      </footer>
    </div>
  );
}
