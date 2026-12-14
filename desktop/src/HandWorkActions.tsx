import { handTitle } from '../core/session-label';
import { useHandStore } from './hand-session';
import { Button, useWorkspaceJournal } from './ui';
/** Named hand work is valid work on its own. Conversion is always optional. */
export function HandWorkActions({ id, summaryId }: { id: string; summaryId?: string }) {
  const { data, run, dialog, busy } = useWorkspaceJournal(),
    { session } = useHandStore(data.dataPath);
  const running = data.state.sessions.find(
    record => record.handEntryId === id && record.status !== 'ended',
  );
  const title = handTitle(session.list, id);
  return (
    <span className="actions hand-work-actions">
      {running?.status !== 'running' && (
        <Button
          subtle
          disabled={busy}
          onClick={() =>
            void run({ type: 'hand.start', payload: { handEntryId: id } }).catch(() => {})
          }
        >
          {running ? '恢复' : '继续做'}
        </Button>
      )}
      {summaryId && (
        <Button subtle onClick={() => dialog({ type: 'summary', id: summaryId })}>
          补充进展
        </Button>
      )}
      <Button
        subtle
        disabled={busy || !session.list}
        onClick={() =>
          void run({ type: 'hand.convert', payload: { handEntryId: id, title } }).catch(() => {})
        }
      >
        转成任务
      </Button>
    </span>
  );
}
