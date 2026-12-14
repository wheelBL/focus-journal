import { useHandStore } from './hand-session';
import { sessionTitle } from '../core/session-label';
import { useRef, useState } from 'react';
import { latestEndedSession, type Session } from '../core/types';
import { timerTargetMs } from '../core/timer-target';
import { useDialogAction } from './useDialogAction';
import { useNextStepDraft } from './next-step-draft';
import { Button, minuteText, useWorkspaceJournal } from './ui';
import { RhythmSuggestion } from './WorkPlan';

export function FocusFinish({ floating = false }: { floating?: boolean }) {
  const { data, receiptId } = useWorkspaceJournal();
  const record = data.state.sessions.find(
    session => session.id === receiptId && session.status === 'ended',
  );
  return record ? <FinishRow key={record.id} record={record} floating={floating} /> : null;
}

function FinishRow({ record, floating }: { record: Session; floating: boolean }) {
  const { data, run, dialog, dismissReceipt, busy } = useWorkspaceJournal();
  const task = data.state.tasks.find(item => item.id === record.taskId),
    hand = useHandStore(data.dataPath);
  const title = sessionTitle(data.state, record.taskId, record, hand.session.list);
  const draft = useNextStepDraft(data.dataPath, record.id, task?.nextAction ?? '');
  const [saved, setSaved] = useState(false),
    { saving, error, perform } = useDialogAction();
  const isLatest =
    !!task &&
    task.status === 'open' &&
    latestEndedSession(data.state.sessions, r => r.taskId === task.id)?.id === record.id;
  const hadNextStep = useRef(isLatest);
  const early = record.durationMs < timerTargetMs(record);
  const offered =
    data.state.settings.rest?.phase === 'offered' &&
    data.state.settings.rest.sessionId === record.id;
  const dismiss = async () => {
    if (offered) await run({ type: 'break.stop' });
    dismissReceipt?.();
  };
  if (isLatest) hadNextStep.current = true;
  const save = async () => {
    const nextAction = draft.text.trim();
    if (!nextAction || !isLatest || saving || draft.conflict) return;
    if (
      await perform(() =>
        run({
          type: 'session.next-action',
          payload: { id: record.id, expected: draft.base, nextAction },
        }),
      )
    ) {
      draft.clear();
      setSaved(true);
    }
  };
  return (
    <div
      className={`focus-finish ${floating ? 'focus-finish-floating' : ''}`}
      aria-label="刚结束的计时"
    >
      <span role="status">
        <strong>已做 {minuteText(record.durationMs)}</strong>
        <span className="finish-title"> · {title}</span>
        {saved && ' · 下一步已保存'}
      </span>
      {hadNextStep.current && (
        <form
          inert={!isLatest}
          onSubmit={event => {
            event.preventDefault();
            void save();
          }}
        >
          <input
            value={draft.text}
            maxLength={2000}
            readOnly={saving}
            aria-label="顺手记一句下次从哪开始"
            placeholder="下次从哪接着做？"
            onChange={e => {
              draft.edit(e.target.value);
              setSaved(false);
            }}
            onKeyDown={e => {
              if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229))
                e.preventDefault();
            }}
          />
          {draft.text.trim() && (
            <Button type="submit" subtle disabled={saving || draft.conflict}>
              {saving ? '正在保存…' : '保存'}
            </Button>
          )}
        </form>
      )}
      <div className="actions">
        {offered && (
          <>
            <Button
              subtle
              disabled={busy}
              onClick={() =>
                void run({ type: 'break.start', payload: { sessionId: record.id } }).catch(() => {})
              }
            >
              休息 {data.state.settings.breakMinutes} 分钟
            </Button>
            {!early && (
              <Button
                subtle
                disabled={busy}
                onClick={() => void run({ type: 'break.stop' }).catch(() => {})}
              >
                暂不休息
              </Button>
            )}
          </>
        )}
        <Button
          subtle
          onClick={() =>
            dialog({ type: task || record.handEntryId ? 'summary' : 'assign', id: record.id })
          }
        >
          {task ? '查看小结' : record.handEntryId ? '补充进展' : '补充事项'}
        </Button>
        <Button subtle disabled={busy} onClick={() => void dismiss().catch(() => {})}>
          收起
        </Button>
      </div>
      {error && (
        <span role="alert" className="form-error">
          {error}。可以重试保存。
        </span>
      )}
      {isLatest && draft.conflict && (
        <span className="work-rhythm-suggestion" role="status">
          下一步已更新为「{task?.nextAction || '空白'}」。
          <Button type="button" subtle onClick={draft.acceptCurrent}>
            继续使用草稿
          </Button>
        </span>
      )}
      {task && isLatest && <RhythmSuggestion task={task} />}
    </div>
  );
}
