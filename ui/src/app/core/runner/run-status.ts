import { StateColor } from '../../shared/state-color/state-color';
import { RunStatus } from './runner.models';

/** Badge colour for a run status (succeeded / failed / running …). */
export function runStatusColor(status: RunStatus | string | null | undefined): StateColor {
  switch (status) {
    case 'succeeded':
      return 'green';
    case 'failed':
    case 'cancelled':
      return 'red';
    case 'running':
      return 'blue';
    default:
      return 'gray';
  }
}

/** Badge colour for an insight request / entity status and for workflow step status. */
export function insightStatusColor(status: string | null | undefined): StateColor {
  switch (status) {
    case 'created':
    case 'success':
      return 'green';
    case 'failed':
      return 'red';
    case 'skipped':
    case 'warn':
      return 'yellow';
    case 'info':
      return 'blue';
    default:
      return 'gray';
  }
}

/** Wall-clock duration from startedAt to endedAt (or now while running); null when unknown. */
export function runDurationMs(run: { startedAt: string; endedAt: string | null; status: string }): number | null {
  const startMs = Date.parse(run.startedAt);
  if (!Number.isFinite(startMs)) return null;
  let endMs: number | null = null;
  if (run.endedAt) endMs = Date.parse(run.endedAt);
  else if (run.status === 'running') endMs = Date.now();
  if (endMs == null || !Number.isFinite(endMs) || endMs <= startMs) return null;
  return endMs - startMs;
}

/** "Run 1a2b3c4d" style short id. */
export const shortId = (id: string) => id.substring(0, 8);
