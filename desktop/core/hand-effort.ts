import { periodEffort } from './review';
import type { Session } from './types';
export interface HandEffort {
  id: string;
  durationMs: number;
  lastSession: Session;
  summary: string;
  summaryAt?: string;
}
export const isEphemeralHandSession = (session: Pick<Session, 'taskId' | 'handEntryId'>): boolean =>
  session.taskId === null && !!session.handEntryId;
/** Converted records already belong to their task; a hand row never counts them again. */
export function handEffort(sessions: Session[], start: string, end: string): HandEffort[] {
  const rows = new Map<string, HandEffort>(),
    summaryAt = new Map<string, string>();
  for (const record of sessions) {
    if (!isEphemeralHandSession(record)) continue;
    const durationMs = periodEffort([record], start, end).cumulativeMs;
    if (durationMs <= 0) continue;
    const row = rows.get(record.handEntryId!) ?? {
      id: record.handEntryId!,
      durationMs: 0,
      lastSession: record,
      summary: '',
    };
    row.durationMs += durationMs;
    if (record.updatedAt >= row.lastSession.updatedAt) row.lastSession = record;
    if (record.summary && record.updatedAt >= (summaryAt.get(row.id) ?? '')) {
      row.summary = record.summary;
      row.summaryAt = record.updatedAt;
      summaryAt.set(row.id, record.updatedAt);
    }
    rows.set(row.id, row);
  }
  return [...rows.values()].sort((a, b) => b.durationMs - a.durationMs);
}

/** Active overlays never reparse or mutate historical records. */
export function mergeHandEffort(history: HandEffort[], active: HandEffort[]): HandEffort[] {
  const rows = new Map(history.map(row => [row.id, { ...row }]));
  for (const live of active) {
    const previous = rows.get(live.id);
    if (!previous) {
      rows.set(live.id, { ...live });
      continue;
    }
    previous.durationMs += live.durationMs;
    if (live.lastSession.updatedAt >= previous.lastSession.updatedAt)
      previous.lastSession = live.lastSession;
    if (live.summary && (live.summaryAt ?? '') >= (previous.summaryAt ?? '')) {
      previous.summary = live.summary;
      previous.summaryAt = live.summaryAt;
    }
  }
  return [...rows.values()].sort((a, b) => b.durationMs - a.durationMs);
}
