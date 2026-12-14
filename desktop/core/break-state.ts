import type { NowDoingList } from './now-doing';
import { blockedReason } from './item-state';
import { outlineIndex } from './outline';
import { sessionTitle } from './session-label';
import type { JournalState } from './types';

export interface BreakContinuation {
  taskId: string | null;
  handEntryId?: string;
  sessionId: string | null;
  title: string;
}
export function breakContinuation(
  s: JournalState,
  handTitles?: NowDoingList | null,
): BreakContinuation {
  const record = s.sessions.find(r => r.id === s.settings.rest?.sessionId),
    taskId = record?.taskId ?? null;
  if (taskId === null && record?.handEntryId) {
    const paused = s.sessions.find(
      r => r.handEntryId === record.handEntryId && r.taskId === null && r.status === 'paused',
    );
    return {
      taskId: null,
      handEntryId: record.handEntryId,
      sessionId: paused?.id ?? null,
      title: sessionTitle(s, null, record, handTitles),
    };
  }
  if (
    taskId === null ||
    !s.tasks.some(t => t.id === taskId) ||
    blockedReason(outlineIndex(s), taskId)
  )
    return { taskId: null, sessionId: null, title: '先计时，结束后补充事项' };
  const paused = s.sessions.find(r => r.taskId === taskId && r.status === 'paused');
  return { taskId, sessionId: paused?.id ?? null, title: sessionTitle(s, taskId) };
}
