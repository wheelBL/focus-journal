import React, { useMemo, useState } from 'react';
import { projectReview } from '../core/project-review';
import { effortReviewStatus, type EffortReviewIndex } from '../core/effort-review';
import { isGroup } from '../core/item-kind';
import { useWorkspaceJournal, minuteText, Button } from './ui';
export function ProjectReview({
  start,
  end,
  ids,
  model,
}: {
  start: string;
  end: string;
  ids: Set<string>;
  model?: EffortReviewIndex;
}) {
  const { data } = useWorkspaceJournal(),
    [open, setOpen] = useState(false),
    projects = useMemo(
      () => (open ? projectReview(data.state, start, end, ids, model) : []),
      [open, data.state, start, end, ids, model],
    );
  return (
    <details className="project-review-summary" onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>按分组和项目回顾{open ? ` · ${projects.length} 个范围` : ''}</summary>
      {open && (
        <>
          <p className="muted">按当前归属汇总，包含下层事项。父子范围的投入不能相加。</p>
          {projects.map(project => (
            <ProjectReviewRow key={project.id} project={project} start={start} end={end} />
          ))}
        </>
      )}
    </details>
  );
}
function ProjectReviewRow({
  project: p,
  start,
  end,
}: {
  project: ReturnType<typeof projectReview>[number];
  start: string;
  end: string;
}) {
  const { dialog } = useWorkspaceJournal(),
    [open, setOpen] = useState(false),
    [showUnrecorded, setShowUnrecorded] = useState(false);
  return (
    <details data-project-review-id={p.id} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary className="project-review-row">
        <span title={p.path}>{p.path}</span>
        <strong>{minuteText(p.ms)}</strong>
        <span>完成 {p.completed.length}</span>
        <span>投入未完 {p.ongoing.length}</span>
      </summary>
      {open && (
        <div className="project-review-items">
          {p.ongoing.length > 0 && (
            <p>
              投入较多仍未完成：
              {p.ongoing
                .slice(0, 3)
                .map(t => t.title)
                .join('、')}
            </p>
          )}
          {p.details.map(({ task, ms, outcome }) => (
            <div key={task.id}>
              <button onClick={() => dialog({ type: 'detail', id: task.id })}>
                {task.deletedAt ? '回收站 · ' : ''}
                {effortReviewStatus(task, start, end)} · {task.title} · {minuteText(ms)}
              </button>
              <p>{outcome ?? '本期推进内容尚未记录。'}</p>
              {!isGroup(task) && (
                <div className="actions">
                  <Button subtle onClick={() => dialog({ type: 'review', id: task.id })}>
                    补充成果 / 复盘
                  </Button>
                  {task.status === 'open' && !task.deletedAt && (
                    <>
                      <Button subtle onClick={() => dialog({ type: 'estimate', id: task.id })}>
                        调整剩余
                      </Button>
                      <Button subtle onClick={() => dialog({ type: 'plan', id: task.id })}>
                        修改计划
                      </Button>
                    </>
                  )}
                </div>
              )}
            </div>
          ))}
          {p.unrecorded.length > 0 && (
            <details
              open={showUnrecorded}
              onToggle={e => {
                e.stopPropagation();
                setShowUnrecorded(e.currentTarget.open);
              }}
            >
              <summary>{p.unrecorded.length} 个未完成事项本期无投入记录</summary>
              {showUnrecorded &&
                p.unrecorded.map(t => (
                  <button key={t.id} onClick={() => dialog({ type: 'detail', id: t.id })}>
                    {t.title}
                  </button>
                ))}
            </details>
          )}
        </div>
      )}
    </details>
  );
}
