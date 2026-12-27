import React from 'react';
import { taskToNoteImpact } from '../core/item-kind';
import { Button, Modal, useWorkspaceJournal } from './ui';
import { useDialogAction } from './useDialogAction';

export function NoteConvertDialog({ id }: { id: string }) {
  const { data, run, dialog } = useWorkspaceJournal(),
    task = data.state.tasks.find(t => t.id === id),
    action = useDialogAction();
  if (!task)
    return (
      <Modal title="转为笔记" onClose={() => dialog(null)}>
        <p>这个事项已不存在。</p>
      </Modal>
    );
  const impact = taskToNoteImpact(data.state, id);
  const close = () => action.dismiss(() => dialog(null));
  const confirm = async () => {
    if (impact.blocked) return;
    if (
      await action.perform(() =>
        run({
          type: 'outline.patch',
          payload: { id, field: 'itemType', value: 'note', clearArrangements: true },
        }),
      )
    )
      dialog(null);
  };
  return (
    <Modal title="转为笔记" onClose={close} busy={action.saving}>
      <p className="dialog-task-title">{task.title}</p>
      {impact.blocked ? (
        <>
          <p className="form-error" role="alert">
            {impact.blocked}
          </p>
          <footer>
            <Button primary type="button" onClick={close}>
              关闭
            </Button>
          </footer>
        </>
      ) : (
        <form
          onSubmit={e => {
            e.preventDefault();
            void confirm();
          }}
        >
          <fieldset className="dialog-fields" disabled={action.saving}>
            {impact.arrangements.length > 0 && (
              <p>将清除以下任务安排：{impact.arrangements.join('、')}。</p>
            )}
            <p className="muted">标题、正文、标签、层级与子项都会保留，转换后可撤销。</p>
            {action.error && (
              <p className="form-error" role="alert">
                {action.error}
              </p>
            )}
            {action.saving && (
              <p className="muted" role="status">
                正在转为笔记…
              </p>
            )}
            <footer>
              <Button type="button" subtle disabled={action.saving} onClick={close}>
                取消
              </Button>
              <Button primary type="submit" disabled={action.saving}>
                {impact.arrangements.length > 0 ? '清除安排并转为笔记' : '转为笔记'}
              </Button>
            </footer>
          </fieldset>
        </form>
      )}
    </Modal>
  );
}
