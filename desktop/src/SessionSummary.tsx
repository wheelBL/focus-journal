import { HandWorkActions } from './HandWorkActions';
import { useHandStore } from './hand-session';
import React, { useMemo, useState } from 'react';
import { latestEndedSession, localDate } from '../core/types';
import { sessionTitle } from '../core/session-label';
import { CheckmarkCircle20Filled } from '@fluentui/react-icons';
import { useItemActions } from './useItemActions';
import { useDialogAction } from './useDialogAction';
import { restUnavailableReason } from './rest-availability';
import { useNextStepDraft } from './next-step-draft';
import { Button, Field, Modal, minuteText, timeText, useWorkspaceJournal } from './ui';

export function SummaryForm({ id }: { id: string }) {
  const { data, run, dialog, notify } = useWorkspaceJournal(),
    { session: hand } = useHandStore(data.dataPath),
    requestState = useItemActions();
  const session = data.state.sessions.find(s => s.id === id),
    task = data.state.tasks.find(t => t.id === session?.taskId);
  const sessions = data.state.sessions,
    taskId = task?.id;
  const canSetNext = useMemo(
    () =>
      !!taskId &&
      task?.status === 'open' &&
      latestEndedSession(sessions, s => s.taskId === taskId)?.id === id,
    [sessions, taskId, task?.status, id],
  );
  const [summaryDraft, setSummaryDraft] = useState<string | null>(null),
    [remaining, setRemaining] = useState('');
  // A clean editor follows the journal. Esc must not save an old snapshot over a newer summary.
  const summary = summaryDraft ?? session?.summary ?? '';
  const currentNext = task?.nextAction ?? '';
  const nextDraft = useNextStepDraft(data.dataPath, id, currentNext);
  const nextAction = nextDraft.text.trim();
  const nextConflict = canSetNext && nextDraft.conflict;
  const changedNext = canSetNext && !nextConflict && !!nextAction && nextAction !== currentNext;
  const { perform, dismiss, saving, error } = useDialogAction();
  const persist = (rest = false) =>
    run({
      type: 'session.summary',
      payload: {
        id,
        summary,
        remainingMinutes: remaining === '' ? null : Number(remaining),
        rest,
        ...(changedNext ? { nextAction, expectedNextAction: nextDraft.base } : {}),
      },
    });
  const clearSavedDraft = () => {
    if (canSetNext && !nextConflict) nextDraft.clear();
  };
  const save = async (rest = false) => {
    if (await perform(() => persist(rest))) {
      clearSavedDraft();
      dialog(null);
      notify(nextConflict ? '小结已保存，下一步草稿已保留' : '小结已保存', id);
    }
  };
  const complete = () =>
    perform(async () => {
      await persist();
      clearSavedDraft();
      const completed = await requestState(task!.id, 'done');
      if (completed) dialog(null);
      notify(completed ? '小结已保存，事项已完成' : '小结已保存', id);
    });
  const dirty = !!session && (summary !== session.summary || remaining !== '' || changedNext);
  const restReason = restUnavailableReason(data);
  const close = () => {
    if (dirty) void save();
    else dismiss(() => dialog(null));
  };
  if (!session)
    return (
      <Modal title="结束本次后" onClose={() => dialog(null)}>
        <p>这段投入已更新，请返回查看。</p>
        <Button onClick={() => dialog(null)}>返回</Button>
      </Modal>
    );
  return (
    <Modal title="结束本次后" onClose={close} busy={saving}>
      <form
        onSubmit={e => {
          e.preventDefault();
          void save();
        }}
      >
        <fieldset disabled={saving} className="dialog-fields">
          <div className="saved-heading">
            <CheckmarkCircle20Filled />
            <div>
              <h3>已记录 {minuteText(session.durationMs)}</h3>
              <p>
                {timeText(session.start)}–{timeText(session.end)} ·{' '}
                {task
                  ? task.status === 'done'
                    ? '任务已完成'
                    : '任务继续进行'
                  : session.handEntryId
                    ? '手头在做'
                    : '未关联事项'}
              </p>
            </div>
          </div>
          <p className="dialog-task-title">
            {sessionTitle(data.state, session.taskId, session, hand.list)}
          </p>
          <p className="muted">时间已经保存。选择「稍后填写」也会保存已填的内容。</p>
          <Field label="本次推进了什么">
            <textarea
              autoFocus
              aria-label="本次推进了什么"
              rows={3}
              maxLength={2000}
              value={summary}
              onChange={e =>
                setSummaryDraft(e.target.value === session.summary ? null : e.target.value)
              }
              placeholder="留下可回顾的结果，而不只是一个时长"
            />
          </Field>
          {canSetNext && (
            <Field
              label="下次从哪开始（可选）"
              hint={currentNext ? '留空会保留现有的下一步。' : undefined}
            >
              <input
                aria-label="下次从哪开始"
                maxLength={2000}
                value={nextDraft.exists ? nextDraft.text : currentNext}
                onChange={e => nextDraft.edit(e.target.value)}
                placeholder={currentNext || '例如，先核对第 3 条报价'}
              />
            </Field>
          )}
          {nextConflict && (
            <p role="status">
              下一步已更新为「{currentNext || '空白'}」。保存小结会保留这条更新和你的草稿。
              <Button type="button" subtle onClick={nextDraft.acceptCurrent}>
                继续使用草稿
              </Button>
            </p>
          )}
          {!canSetNext && nextDraft.text && (
            <Field label="这次留下的下一步草稿">
              <textarea rows={2} readOnly value={nextDraft.text} />
            </Field>
          )}
          {task && (
            <Field
              label="估计还需要多少分钟（可选）"
              hint={`原估计 ${task.estimateMinutes ?? '未填写'} 分钟将继续保留。`}
            >
              <input
                type="number"
                min={0}
                max={1440}
                value={remaining}
                onChange={e => setRemaining(e.target.value)}
              />
            </Field>
          )}
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          {restReason && (
            <p className="muted" role="status">
              {restReason}
            </p>
          )}
          <footer className="modal-actions">
            <Button subtle type="button" disabled={saving} onClick={close}>
              {dirty ? '保存进展，稍后填写' : '稍后填写'}
            </Button>
            {task?.status === 'open' && (
              <Button type="button" disabled={saving} onClick={() => void complete()}>
                完成事项…
              </Button>
            )}
            <Button
              type="button"
              disabled={saving || !!restReason}
              title={restReason ?? undefined}
              onClick={() => void save(true)}
            >
              保存并休息 {data.state.settings.breakMinutes} 分钟
            </Button>
            <Button primary type="submit" disabled={saving}>
              保存小结
            </Button>
          </footer>
        </fieldset>
      </form>
    </Modal>
  );
}

export function SessionRecord({ id }: { id: string }) {
  const { data, dialog } = useWorkspaceJournal(),
    { session: hand } = useHandStore(data.dataPath),
    record = data.state.sessions.find(s => s.id === id);
  const endDate = record?.end ? localDate(record.end) : null;
  return (
    <Modal title="本次记录" onClose={() => dialog(null)}>
      {record ? (
        <>
          <h3>{sessionTitle(data.state, record.taskId, record, hand.list)}</h3>
          <p className="muted">
            {record.date} ·{' '}
            {record.start
              ? `${timeText(record.start)}–${endDate && endDate !== record.date ? `${endDate} ` : ''}${timeText(record.end)}`
              : '具体时间未指定'}{' '}
            · {minuteText(record.durationMs)}
          </p>
          <p className="record-summary">{record.summary || '尚未填写小结。'}</p>
        </>
      ) : (
        <p>这段投入记录已移除。</p>
      )}
      <footer className="modal-actions">
        {record?.handEntryId && record.taskId === null ? (
          <HandWorkActions id={record.handEntryId} summaryId={record.id} />
        ) : (
          record && (
            <Button
              onClick={() => dialog({ type: record.taskId ? 'summary' : 'assign', id: record.id })}
            >
              {record.taskId ? '编辑进展' : '补充事项'}
            </Button>
          )
        )}
        <Button primary onClick={() => dialog(null)}>
          关闭
        </Button>
      </footer>
    </Modal>
  );
}
