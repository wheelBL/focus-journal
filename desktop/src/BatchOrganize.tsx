import { ParentSelect } from './ParentSelect';
import { parentOptions } from '../core/outline-options';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { batchImpact, batchLabels, type BatchAction } from '../core/batch-model';
import { outlineIndex, outlinePath } from '../core/outline';
import { useWorkspaceJournal, Button, Field, Modal, deadlinePayload } from './ui';
import { DeadlineFields } from './DeadlineEditor';
import { useDialogAction } from './useDialogAction';
export function BatchOrganize({
  ids,
  onClose,
  onDone,
  initialAction = 'tag',
}: {
  ids: string[];
  onClose: () => void;
  onDone: () => void;
  initialAction?: BatchAction;
}) {
  const { data, run, busy, notify } = useWorkspaceJournal(),
    [action, setAction] = useState<BatchAction>(initialAction),
    [value, setValue] = useState(''),
    [namesOpen, setNamesOpen] = useState(false),
    write = useDialogAction(),
    active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const impact = useMemo(() => batchImpact(data.state, ids, action), [data.state, ids, action]),
    index = useMemo(() => outlineIndex(data.state), [data.state]);
  const destinations = useMemo(
    () => (action === 'move' ? parentOptions(index, ids) : []),
    [index, ids, action],
  );
  const close = () => write.dismiss(onClose);
  const save = async () => {
    if (
      (await write.perform(() =>
        run({
          type: 'items.batch',
          payload: {
            ids,
            action,
            value:
              action === 'dueAt'
                ? deadlinePayload(value)
                : action === 'move'
                  ? value === '__root__'
                    ? null
                    : value
                  : value,
            confirm: true,
          },
        }),
      )) &&
      active.current
    ) {
      notify('批量整理已保存，可撤销；投入记录保留。');
      onDone();
      onClose();
    }
  };
  return (
    <Modal title={`整理 ${ids.length} 个所选记录`} onClose={close} busy={write.saving}>
      <fieldset className="dialog-fields" disabled={write.saving}>
        <Field label="批量操作">
          <select
            aria-label="批量操作"
            value={action}
            onChange={e => {
              setAction(e.target.value as BatchAction);
              setValue(e.target.value === 'move' ? '__root__' : '');
            }}
          >
            {Object.entries(batchLabels).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        {action === 'tag' && (
          <Field label="自定义标签">
            <input
              aria-label="批量标签"
              value={value}
              maxLength={40}
              autoComplete="off"
              onChange={e => setValue(e.target.value)}
            />
          </Field>
        )}
        {action === 'untag' && (
          <Field label="要移除的标签">
            <select
              aria-label="批量移除标签"
              value={value}
              onChange={e => setValue(e.target.value)}
            >
              <option value="">选择标签</option>
              {data.state.tags.map(t => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {action === 'plannedDate' && (
          <Field label="计划开始（留空清除）">
            <input
              type="date"
              aria-label="批量计划开始"
              value={value}
              onChange={e => setValue(e.target.value)}
            />
          </Field>
        )}
        {action === 'dueAt' && (
          <DeadlineFields label="批量截止时间" value={value} onChange={setValue} />
        )}{' '}
        {action === 'move' && (
          <Field label="新的归属">
            <ParentSelect
              options={destinations}
              value={value}
              onChange={setValue}
              label="批量移动归属"
            />
          </Field>
        )}
        <div className="batch-impact">
          <h3>这次会影响</h3>
          <p>
            {impact.eligible.length} 条记录
            {impact.descendants > 0 ? `，其中 ${impact.descendants} 条为随父项处理的后代` : ''}。
            {impact.skipped > 0 ? ` ${impact.skipped} 条笔记或事件不适用此操作，将保留。` : ''}
            {action === 'move' ? '按最外层选中分支移动，后代和历史记录一起保留。' : ''}
          </p>
          {impact.timers.length > 0 && (
            <p role="status">
              {impact.timers.length} 个计时器将{action === 'pause' ? '暂停' : '结束并保存'}
              ，已记录投入保留。
            </p>
          )}
          <details onToggle={e => setNamesOpen(e.currentTarget.open)}>
            <summary>查看涉及的名称</summary>
            <ul>{namesOpen && impact.eligible.map(t => <li key={t.id}>{t.title}</li>)}</ul>
          </details>
          <small>撤销恢复整理或事项状态，不重新运行计时器。</small>
        </div>
        {write.error && (
          <p role="alert" className="form-error">
            {write.error}
          </p>
        )}
        {write.saving && (
          <p role="status" className="muted">
            正在保存批量整理…
          </p>
        )}
        <footer className="modal-actions">
          <Button disabled={write.saving} onClick={close}>
            返回
          </Button>
          <Button
            primary
            disabled={
              busy ||
              write.saving ||
              !impact.eligible.length ||
              (['tag', 'untag'].includes(action) && !value.trim())
            }
            onClick={() => void save()}
          >
            确认{batchLabels[action]}
          </Button>
        </footer>
      </fieldset>
    </Modal>
  );
}
