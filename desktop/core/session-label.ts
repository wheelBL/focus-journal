import type { JournalState, Session } from './types';
import type { NowDoingList } from './now-doing';

/** Stable device-local identity resolves titles without putting text into journal data. */
export function handTitle(list: NowDoingList | null | undefined, id: string): string {
  return (
    list?.entries.find(entry => entry.id === id)?.text ??
    list?.formerTitles?.find(entry => entry.id === id)?.text ??
    '手头在做'
  );
}
export function sessionTitle(
  state: JournalState,
  taskId: string | null,
  session?: Pick<Session, 'handEntryId'>,
  list?: NowDoingList | null,
): string {
  return taskId !== null
    ? (state.tasks.find(t => t.id === taskId)?.title ?? '事项')
    : session?.handEntryId
      ? handTitle(list, session.handEntryId)
      : '未关联事项';
}
export function sessionWorkKey(session: Pick<Session, 'taskId' | 'handEntryId'>): string {
  return session.taskId
    ? `task:${session.taskId}`
    : session.handEntryId
      ? `hand:${session.handEntryId}`
      : 'unassigned';
}
