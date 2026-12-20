import { formatDuration, type ProjectSummary } from '@ptt/shared';
import { liveProjectSeconds, liveSessionSeconds } from '../utils/datetime';

interface ActiveTimersBannerProps {
  runningProjects: ProjectSummary[];
  nowMs: number;
  busyProjectId: number | null;
  onStop: (id: number) => void;
  onSelect: (id: number) => void;
}

export function ActiveTimersBanner({
  runningProjects,
  nowMs,
  busyProjectId,
  onStop,
  onSelect,
}: ActiveTimersBannerProps) {
  if (runningProjects.length === 0) {
    return null;
  }

  return (
    <section className="rounded-xl border border-emerald-500/30 bg-emerald-950/30 p-4">
      <div className="mb-3 flex items-center gap-2">
        <span className="relative flex h-2.5 w-2.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
        </span>
        <h2 className="text-sm font-semibold uppercase tracking-wider text-emerald-300">
          Running Timers ({runningProjects.length})
        </h2>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {runningProjects.map((project) => {
          const sessionSec = project.activeEntryStartedAt
            ? liveSessionSeconds(project.activeEntryStartedAt, nowMs)
            : 0;
          const totalSec = liveProjectSeconds(
            project.completedSeconds,
            project.activeEntryStartedAt,
            nowMs
          );
          const isBusy = busyProjectId === project.id;

          return (
            <div
              key={project.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/20 bg-slate-900/80 px-4 py-3"
            >
              <button
                type="button"
                onClick={() => onSelect(project.id)}
                className="min-w-0 flex-1 text-left hover:opacity-90"
              >
                <div className="truncate font-semibold text-white">{project.name}</div>
                <div className="mt-0.5 flex flex-wrap items-baseline gap-x-3 text-xs text-slate-400">
                  <span className="font-mono text-base font-semibold text-emerald-300">
                    {formatDuration(sessionSec, true)}
                  </span>
                  <span>Total: {formatDuration(totalSec, false)}</span>
                </div>
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => onStop(project.id)}
                className="rounded-lg bg-amber-500 px-3 py-1.5 text-sm font-semibold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
              >
                Stop
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
