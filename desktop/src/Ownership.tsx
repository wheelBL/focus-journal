import { recordOperation } from './operation-entry';
import React, { useMemo, useState } from 'react';
import { completionLabels, ownershipLabel, type CompletionBy } from '../core/activity';
import { branchIds, outlineIndex, outlinePath } from '../core/outline';
import { isInformation } from '../core/item-kind';
import type { Task } from '../core/types';
import { Button, Field, Modal, localDateTimeInput, useWorkspaceJournal } from './ui';
import { useDialogAction } from './useDialogAction';
export function OwnershipControl({ task }: { task: Task }) {
  const { dialog } = useWorkspaceJournal();
  return (
    <section className="ownership-control">
      <div>
        <strong>{ownershipLabel(task)}</strong>
        {task.status === 'done' && <span>{completionLabels[task.completionBy ?? 'unknown']}</span>}
      </div>
      {task.ownership && (
        <>
          <small>
            交接于 {new Date(task.ownership.at).toLocaleString('zh-CN')} {task.ownership.note}
          </small>
          {task.ownership.reminder && (
            <small>
              下次跟进{' '}
              {new Date(
                task.ownership.reminder.snoozedUntil ?? task.ownership.reminder.at,
              ).toLocaleString('zh-CN')}{' '}
              · {task.ownership.reminder.state === 'dismissed' ? '已处理' : '待跟进'}
            </small>
          )}
        </>
      )}
      {task.status === 'handed-off' && (
        <p className="muted">本人责任已关闭，不计入完成量；重新接手后恢复为未完成。</p>
      )}
      <div className="actions">
        {['open', 'handed-off'].includes(task.status) && !task.deletedAt && (
          <Button
            subtle
            data-operation-entry="items.inspector.ownership"
            onClick={() => dialog({ type: 'handoff', id: task.id })}
          >
            {task.ownership ? '调整交接' : '交接给他人…'}
          </Button>
        )}
        {task.status === 'done' && !task.deletedAt && (
          <Button subtle onClick={() => dialog({ type: 'completion', id: task.id })}>
            调整完成归属
          </Button>
        )}
      </div>
    </section>
  );
}
export function OwnershipDialog({
  id,
  entry = 'dialog.ownership',
}: {
  id: string;
  entry?: string;
}) {
  const { data, run, dialog } = useWorkspaceJournal(),
    task = data.state.tasks.find(t => t.id === id),
    index = useMemo(() => outlineIndex(data.state), [data.state]),
    ids = branchIds(index, id);
  const candidates = data.state.tasks.filter(
    t =>
      ids.has(t.id) &&
      ['open', 'handed-off'].includes(t.status) &&
      !t.deletedAt &&
      !isInformation(t),
  );
  const [selected, setSelected] = useState<string[]>([id]),
    [assignee, setAssignee] = useState(task?.ownership?.assignee ?? ''),
    [follow, setFollow] = useState(task?.ownership?.followUp ?? false),
    [remind, setRemind] = useState(localDateTimeInput(task?.ownership?.reminder?.at)),
    [note, setNote] = useState(task?.ownership?.note ?? '');
  const [initial] = useState(() => ({ input: localDateTimeInput(data.now), iso: data.now })),
    [at, setAt] = useState(initial.input),
    [confirmed, setConfirmed] = useState(false);
  const { perform, dismiss, saving, error } = useDialogAction(),
    close = () =>
      dismiss(() => {
        recordOperation('item.handoff', entry, 'cancelled');
        dialog(null);
      }),
    timers = data.timers.filter(t => !!t.taskId && selected.includes(t.taskId));
  const save = async (reclaim = false) => {
    if (
      await perform(() =>
        run({
          type: reclaim ? 'item.reclaim' : 'item.handoff',
          payload: {
            id,
            ids: selected,
            ...(reclaim
              ? {}
              : {
                  assignee,
                  followUp: follow,
                  followUpAt: follow && remind ? new Date(remind).toISOString() : null,
                  note,
                  at: at === initial.input ? initial.iso : new Date(at).toISOString(),
                  confirmTimers: confirmed,
                }),
          },
        }),
      )
    )
      dialog(null);
  };
  if (!task)
    return (
      <Modal title="事项已变化" onClose={close}>
        <p>请返回后重新选择。</p>
      </Modal>
    );
  return (
    <Modal title="交接与责任" onClose={close} busy={saving}>
      <form
        onSubmit={e => {
          e.preventDefault();
          void save();
        }}
      >
        <fieldset className="dialog-fields" disabled={saving}>
          <h3>{task.title}</h3>
          <p>
            交接后保留事项和本人已有投入，本人的执行责任同时关闭，不计入完成量。子项只处理下方明确勾选的部分。
          </p>
          <Field label="接手人">
            <input
              aria-label="接手人"
              required
              maxLength={120}
              value={assignee}
              onChange={e => setAssignee(e.target.value)}
            />
          </Field>
          <Field label="实际交接时间">
            <input
              aria-label="实际交接时间"
              type="datetime-local"
              required
              value={at}
              max={localDateTimeInput(data.now)}
              onChange={e => setAt(e.target.value)}
            />
          </Field>
          <Field label="交接说明（可选）">
            <textarea
              aria-label="交接说明"
              value={note}
              maxLength={2000}
              rows={2}
              onChange={e => setNote(e.target.value)}
            />
          </Field>
          <label>
            <input
              aria-label="继续跟进"
              type="checkbox"
              checked={follow}
              onChange={e => setFollow(e.target.checked)}
            />
            我仍需要跟进
          </label>
          {follow && (
            <Field label="下次跟进时间（可选）">
              <input
                aria-label="下次跟进时间"
                type="datetime-local"
                value={remind}
                onChange={e => setRemind(e.target.value)}
              />
            </Field>
          )}
          <p className="muted">
            {follow
              ? '本人责任已关闭，进入待他人跟进视图；跟进时间独立于原截止时间。'
              : '从本人执行与星标退出，可在已交接视图找到。'}
            此前的事项提醒保留，交接期间仅使用跟进提醒。
          </p>
          {candidates.length > 1 && (
            <details>
              <summary>同时交接子项（默认只处理本项）</summary>
              {candidates.map(t => (
                <label key={t.id} className="ownership-child">
                  <input
                    type="checkbox"
                    checked={selected.includes(t.id)}
                    disabled={t.id === id}
                    onChange={e => {
                      setSelected(
                        e.target.checked ? [...selected, t.id] : selected.filter(id => id !== t.id),
                      );
                      setConfirmed(false);
                    }}
                  />
                  {outlinePath(index, t.id)
                    .map(n => n.title)
                    .join(' / ')}
                </label>
              ))}
            </details>
          )}
          {timers.length > 0 && (
            <label className="info-line">
              <input
                aria-label="确认结束相关计时"
                type="checkbox"
                checked={confirmed}
                onChange={e => setConfirmed(e.target.checked)}
              />
              确认结束并保存选中事项的 {timers.length} 个计时器；已投入时长保留。
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          <footer className="modal-actions">
            <Button type="button" onClick={close}>
              取消
            </Button>
            {task.ownership && (
              <Button
                type="button"
                data-operation-entry="items.ownership.reclaim"
                onClick={() => void save(true)}
              >
                重新接手所选
              </Button>
            )}
            <Button
              primary
              type="submit"
              data-operation-entry="items.ownership.handoff"
              disabled={saving || !assignee.trim() || (timers.length > 0 && !confirmed)}
            >
              {saving ? '正在保存…' : '保存交接'}
            </Button>
          </footer>
        </fieldset>
      </form>
    </Modal>
  );
}
export function CompletionDialog({ id }: { id: string }) {
  const { data, run, dialog } = useWorkspaceJournal(),
    task = data.state.tasks.find(t => t.id === id),
    [by, setBy] = useState<CompletionBy>(task?.completionBy ?? 'unknown'),
    [initial] = useState(() => ({
      input: localDateTimeInput(task?.completedAt),
      iso: task?.completedAt,
    })),
    [at, setAt] = useState(initial.input),
    { perform, dismiss, saving, error } = useDialogAction(),
    close = () =>
      dismiss(() => {
        recordOperation('item.completion', 'dialog.completion', 'cancelled');
        dialog(null);
      });
  return (
    <Modal title="完成归属" onClose={close} busy={saving}>
      <form
        onSubmit={e => {
          e.preventDefault();
          void perform(() =>
            run({
              type: 'item.completion',
              payload: {
                id,
                by,
                at: at === initial.input ? initial.iso : new Date(at).toISOString(),
              },
            }),
          ).then(ok => {
            if (ok) dialog(null);
          });
        }}
      >
        <fieldset disabled={saving} className="dialog-fields">
          <h3>{task?.title}</h3>
          <Field label="成果由谁完成">
            <select
              aria-label="完成归属"
              value={by}
              onChange={e => setBy(e.target.value as CompletionBy)}
            >
              {Object.entries(completionLabels).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="实际完成时间">
            <input
              aria-label="实际完成时间"
              type="datetime-local"
              required
              value={at}
              onChange={e => setAt(e.target.value)}
            />
          </Field>
          <p>本人、他人及共同完成分别统计；原投入不变。</p>
          {error && <p role="alert">{error}</p>}
          <footer className="modal-actions">
            <Button type="button" onClick={close}>
              取消
            </Button>
            <Button primary type="submit">
              保存归属
            </Button>
          </footer>
        </fieldset>
      </form>
    </Modal>
  );
}
