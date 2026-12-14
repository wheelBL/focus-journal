import React, { useMemo, useState } from 'react';
import { isTask } from '../core/item-kind';
import { previewDependencyChange } from '../core/dependencies';
import { Button, Modal, useWorkspaceJournal, deadlineText } from './ui';
import { useDialogAction } from './useDialogAction';
import './dependencies.css';
export function DependencyChainDialog({
  ids,
  onClose,
  onDone,
}: {
  ids: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const { data, run, busy } = useWorkspaceJournal(),
    [order, setOrder] = useState(() => ids.slice()),
    [parents] = useState(
      () => new Map(ids.map(id => [id, data.state.tasks.find(t => t.id === id)?.parentId])),
    ),
    write = useDialogAction();
  const preview = useMemo(() => {
    try {
      if (order.length < 2) throw Error('请至少选择两个任务。');
      for (const id of order) {
        const t = data.state.tasks.find(t => t.id === id);
        if (t && parents.get(id) !== t.parentId) throw Error('所选任务已移动，请返回重新选择。');
        if (!t || !isTask(t) || t.deletedAt || t.archived || t.recurrence)
          throw Error('所选内容包含分组、信息、重复模板或已不可用任务，请返回重新选择。');
      }
      return {
        value: previewDependencyChange(data.state, {
          type: 'dependency.chain',
          payload: { ids: order },
        }),
        error: '',
      };
    } catch (e) {
      return { value: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [data.state, order]);
  const move = (at: number, by: number) =>
    setOrder(old => {
      const next = old.slice();
      [next[at], next[at + by]] = [next[at + by], next[at]];
      return next;
    });
  const save = async () => {
    if (await write.perform(() => run({ type: 'dependency.chain', payload: { ids: order } }))) {
      onDone();
      onClose();
    }
  };
  return (
    <Modal title="按顺序建立依赖" busy={write.saving} onClose={() => write.dismiss(onClose)}>
      <div data-operation-entry="items.batch.dependencies">
        <p>按以下顺序添加前置关系，保留已有前置与原树排序。</p>
        <ol className="dependency-chain">
          {order.map((id, at) => (
            <li key={id}>
              <strong>{data.state.tasks.find(t => t.id === id)?.title ?? '已不可用'}</strong>
              <div>
                <Button
                  aria-label={`上移第 ${at + 1} 项`}
                  disabled={write.saving || at === 0}
                  onClick={() => move(at, -1)}
                >
                  ↑
                </Button>
                <Button
                  aria-label={`下移第 ${at + 1} 项`}
                  disabled={write.saving || at === order.length - 1}
                  onClick={() => move(at, 1)}
                >
                  ↓
                </Button>
              </div>
              {at < order.length - 1 && <span>↓ 前置于下一项</span>}
            </li>
          ))}
        </ol>
        <div aria-label="依赖日期预览">
          {preview.value?.changedIds.map(id => {
            const before = data.state.tasks.find(t => t.id === id),
              after = preview.value!.state.tasks.find(t => t.id === id);
            return before?.dueAt !== after?.dueAt || before?.plannedDate !== after?.plannedDate ? (
              <p key={id}>
                {after?.title}：{deadlineText(before?.dueAt)} → {deadlineText(after?.dueAt)}
                ；计划开始 {before?.plannedDate ?? '未设置'} → {after?.plannedDate ?? '未设置'}
              </p>
            ) : null;
          })}
          <small>已有截止按当前间隔跟随；缺少本项截止时，可按前置截止推导同日安排。</small>
        </div>
        {preview.error && <p role="alert">{preview.error}</p>}
        {write.error && <p role="alert">{write.error}</p>}
        <footer className="modal-actions">
          <Button disabled={write.saving} onClick={onClose}>
            取消
          </Button>
          <Button
            primary
            data-operation-entry="items.batch.dependencies"
            disabled={busy || write.saving || !!preview.error}
            onClick={() => void save()}
          >
            确认建立依赖
          </Button>
        </footer>
      </div>
    </Modal>
  );
}
