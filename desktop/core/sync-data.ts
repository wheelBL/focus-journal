import { createHash } from 'node:crypto';
import { parseJournalBackup } from './service';
import { emptyState, type JournalState } from './types';
import type { SyncConflictDiff, SyncSummary } from './sync-types';

export const MAX_SYNC_BYTES = 24 * 1024 * 1024;
const keys = [
  'projects',
  'tasks',
  'tags',
  'views',
  'sessions',
  'deletedSessions',
  'notes',
  'estimates',
  'reviews',
  'audit',
  'moves',
  'itemReviews',
  'activities',
] as const;
// Only journal content is portable. Device preferences and live timer/reminder state are local.
export function portableState(source: JournalState): JournalState {
  const state = structuredClone(source);
  state.settings = emptyState().settings;

  for (const s of state.sessions) {
    delete s.reminder;
    s.reminded = false;
    if (s.status !== 'ended') {
      s.status = 'paused';
      s.recovered = true;
    }
  }
  return state;
}
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, canonical(v)]),
    );
  return value;
}
export function fingerprint(state: JournalState): string {
  return createHash('sha256')
    .update(JSON.stringify(canonical(portableState(state))))
    .digest('hex');
}
export function syncDocument(state: JournalState, now = new Date().toISOString()): string {
  const result =
    JSON.stringify(
      { format: 'focus-journal-sync', version: 1, updatedAt: now, state: portableState(state) },
      null,
      2,
    ) + '\n';
  if (Buffer.byteLength(result) > MAX_SYNC_BYTES)
    throw new Error('同步内容超过 24 MB，请先导出备份并整理历史记录。');
  return result;
}
export function parseSyncDocument(content: string): { state: JournalState; updatedAt: string } {
  if (Buffer.byteLength(content) > MAX_SYNC_BYTES)
    throw new Error('远端同步文件超过 24 MB，未替换本机数据。');
  let data: any;
  try {
    data = JSON.parse(content);
  } catch {
    throw new Error('远端同步文件不是有效 JSON，未替换本机数据。');
  }
  if (
    data?.format !== 'focus-journal-sync' ||
    data.version !== 1 ||
    !data.state ||
    typeof data.updatedAt !== 'string' ||
    !Number.isFinite(Date.parse(data.updatedAt))
  )
    throw new Error('远端同步文件版本不受支持或内容不完整，未替换本机数据。');
  const state = parseJournalBackup(
    JSON.stringify({
      format: 'focus-journal',
      version: data.state.schemaVersion,
      state: data.state,
    }),
  );
  return { state: portableState(state), updatedAt: new Date(data.updatedAt).toISOString() };
}
export function isEmptyJournal(s: JournalState): boolean {
  const defaults = emptyState();
  return keys.every(k =>
    k === 'projects' || k === 'tasks'
      ? JSON.stringify(s[k]) === JSON.stringify(defaults[k])
      : (s[k] ?? []).length === 0,
  );
}
export function latestActivityAt(s: JournalState): string | null {
  let latestMs = -Infinity;
  const consider = (value: string | null | undefined) => {
    if (!value) return;
    const ms = Date.parse(value);
    if (Number.isFinite(ms) && ms > latestMs) latestMs = ms;
  };
  for (const task of s.tasks) {
    consider(task.updatedAt);
    consider(task.completedAt);
    consider(task.createdAt);
  }
  for (const session of s.sessions) {
    consider(session.updatedAt);
    consider(session.end);
    consider(session.start);
  }
  for (const activity of s.activities ?? []) consider(activity.at);
  for (const note of s.notes) consider(note.createdAt);
  for (const review of s.reviews) consider(review.updatedAt);
  for (const itemReview of s.itemReviews ?? []) {
    consider(itemReview.reviewedAt);
    consider(itemReview.undoneAt);
  }
  return Number.isFinite(latestMs) ? new Date(latestMs).toISOString() : null;
}
export function diffSyncStates(
  local: JournalState,
  remote: JournalState,
  maxTitles = 5,
): SyncConflictDiff {
  const l = portableState(local),
    r = portableState(remote);
  const localTasks = new Map(l.tasks.map(t => [t.id, t])),
    remoteTasks = new Map(r.tasks.map(t => [t.id, t]));
  const localOnlyTasks: string[] = [],
    remoteOnlyTasks: string[] = [],
    changedTasks: string[] = [];
  let localOnlyTaskCount = 0,
    remoteOnlyTaskCount = 0,
    changedTaskCount = 0;

  for (const lt of l.tasks) {
    const rt = remoteTasks.get(lt.id);
    if (!rt) {
      localOnlyTaskCount++;
      if (localOnlyTasks.length < maxTitles) localOnlyTasks.push(lt.title || '未命名');
    } else if (JSON.stringify(canonical(lt)) !== JSON.stringify(canonical(rt))) {
      changedTaskCount++;
      if (changedTasks.length < maxTitles) changedTasks.push(lt.title || rt.title || '未命名');
    }
  }
  for (const rt of r.tasks) {
    if (!localTasks.has(rt.id)) {
      remoteOnlyTaskCount++;
      if (remoteOnlyTasks.length < maxTitles) remoteOnlyTasks.push(rt.title || '未命名');
    }
  }

  const localSessions = new Map(l.sessions.map(s => [s.id, s])),
    remoteSessions = new Map(r.sessions.map(s => [s.id, s]));
  let localOnlySessions = 0,
    remoteOnlySessions = 0,
    changedSessions = 0;
  for (const ls of l.sessions) {
    const rs = remoteSessions.get(ls.id);
    if (!rs) localOnlySessions++;
    else if (JSON.stringify(canonical(ls)) !== JSON.stringify(canonical(rs))) changedSessions++;
  }
  for (const rs of r.sessions) {
    if (!localSessions.has(rs.id)) remoteOnlySessions++;
  }

  return {
    localOnlyTasks,
    localOnlyTaskCount,
    remoteOnlyTasks,
    remoteOnlyTaskCount,
    changedTasks,
    changedTaskCount,
    localOnlySessions,
    remoteOnlySessions,
    changedSessions,
  };
}
export function summarizeSync(s: JournalState): SyncSummary {
  return {
    items: s.tasks.length,
    projects: s.tasks.filter(t => t.isProject).length,
    sessions: s.sessions.length,
    notes: s.notes.length,
    minutes: Math.round(s.sessions.reduce((n, r) => n + r.durationMs, 0) / 60000),
  };
}
