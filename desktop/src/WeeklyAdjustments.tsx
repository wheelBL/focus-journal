import { useMemo } from 'react';
import { localDate, type WorkRhythm } from '../core/types';
import { weeklyAdjustments } from '../core/weekly-adjustments';
import { Button, dateLabel, useWorkspaceJournal } from './ui';

/** Deliberately lives in review, never on the morning start path. */
export function WeeklyAdjustments() {
  const { data, dialog, run, notify, busy } = useWorkspaceJournal();
  const today = localDate(data.now);
  const results = useMemo(() => weeklyAdjustments(data.state, today), [data.state, today]);
  if (!results.length) return null;
  const apply = async (id: string, rule: WorkRhythm) => {
    const result = await run({ type: 'work-rhythm.set', payload: { id, afterToday: true, rule } });
    notify(
      '从明天起使用新安排，今天不变',
      undefined,
      result.undoReceipt
        ? { type: 'history.undo', payload: { receipt: result.undoReceipt } }
        : undefined,
    );
  };
  return (
    <section className="week-choices" aria-label="每周计划回顾">
      <h2>每周安排</h2>
      {results.map(
        ({ task, count, logged, minutes, interruptions, hint, suggestion, missing, canAdjust }) => (
          <details key={task.id}>
            <summary>
              <strong>{task.title}</strong>
              <span>
                本周安排 {count} 次 · {logged} 次有记录{minutes ? ' · ' + minutes + ' 分钟' : ''}
              </span>
            </summary>
            <p>
              {hint}
              {interruptions > 0 ? ' 本周有 ' + interruptions + ' 次计时中途暂停。' : ''}
            </p>
            <div className="actions">
              {suggestion && (
                <Button
                  disabled={busy}
                  onClick={() => void apply(task.id, suggestion.rule).catch(() => {})}
                >
                  {suggestion.label}
                </Button>
              )}
              {missing && (
                <Button
                  subtle
                  onClick={() => dialog({ type: 'manual', taskId: task.id, initialDate: missing })}
                >
                  补记{dateLabel(missing)}
                </Button>
              )}
              {canAdjust && (
                <Button subtle onClick={() => dialog({ type: 'work-rhythm', id: task.id })}>
                  换时段或频次
                </Button>
              )}
              <Button subtle onClick={() => dialog({ type: 'detail', id: task.id })}>
                查看任务
              </Button>
            </div>
          </details>
        ),
      )}
    </section>
  );
}
