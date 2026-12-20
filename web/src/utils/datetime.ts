/**
 * Convert a UTC ISO-8601 timestamp into the "YYYY-MM-DDTHH:mm" format required
 * by HTML <input type="datetime-local"> in the user's local timezone.
 */
export function isoToLocalInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

/**
 * Convert an HTML <input type="datetime-local"> string into a UTC ISO-8601 timestamp.
 */
export function localInputToIso(localValue: string): string {
  const date = new Date(localValue);
  if (Number.isNaN(date.getTime())) {
    throw new Error('Please enter a valid date and time.');
  }
  return date.toISOString();
}

export function formatLocalDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatLocalDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * Compute live total seconds for a project summary using the client's current clock.
 */
export function liveProjectSeconds(
  completedSeconds: number,
  activeEntryStartedAt: string | null,
  nowMs: number
): number {
  if (!activeEntryStartedAt) {
    return completedSeconds;
  }
  const startMs = Date.parse(activeEntryStartedAt);
  if (Number.isNaN(startMs) || nowMs <= startMs) {
    return completedSeconds;
  }
  return completedSeconds + Math.floor((nowMs - startMs) / 1000);
}

export function liveSessionSeconds(startedAt: string, nowMs: number): number {
  const startMs = Date.parse(startedAt);
  if (Number.isNaN(startMs) || nowMs <= startMs) {
    return 0;
  }
  return Math.floor((nowMs - startMs) / 1000);
}
