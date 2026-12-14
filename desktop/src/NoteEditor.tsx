import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { editorKeys, draftSaveHint } from './content-actions';
import type { Task } from '../core/types';
import { isTask } from '../core/item-kind';
import { contentOutline } from './content-outline-model';
import { relatedTasks } from '../core/content-workspace';
import { Button, Field, useWorkspaceJournal } from './ui';
import { itemPath, useContentDraft, useContentMounted } from './content-page-state';
import { TagEditor } from './Tags';
import { NoteTaskCreator } from './NoteTaskCreator';
import { ActionPopover } from './ActionPopover';
import './content-pages.css';

export function NoteEditor({
  task,
  scopeKey,
  onRelated,
  retained = false,
}: {
  task: Task;
  scopeKey: string;
  onRelated: (id: string) => void;
  retained?: boolean;
}) {
  const { data, run, busy, dialog } = useWorkspaceJournal(),
    key = `${scopeKey}.draft.${task.id}`;
  const [draft, setDraft, markSaved, conflict, dirty] = useContentDraft(
      key,
      { title: task.title, description: task.description ?? '', scrollTop: 0, start: 0, end: 0 },
      ['title', 'description'],
    ),
    [saving, setSaving] = useState(false),
    [error, setError] = useState(''),
    [generating, setGenerating] = useState(false),
    [selection, setSelection] = useState(() => draft.description.slice(draft.start, draft.end)),
    [linking, setLinking] = useState(false),
    [query, setQuery] = useState('');
  const mounted = useContentMounted(),
    pending = useRef(false),
    body = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = body.current;
    if (el) {
      el.setSelectionRange(draft.start, draft.end);
      el.scrollTop = draft.scrollTop;
    }
    return () => {
      const el = body.current;
      if (el) {
        const start = el.selectionStart,
          end = el.selectionEnd,
          scrollTop = el.scrollTop;
        setDraft(previous => ({ ...previous, start, end, scrollTop }));
      }
    };
  }, []);
  const save = async () => {
    if (pending.current || busy || !dirty || !draft.title.trim()) return;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      const result = await run({
        type: 'note.update',
        payload: { id: task.id, title: draft.title, description: draft.description },
      });
      const saved = result.state.tasks.find(t => t.id === task.id);
      if (saved) markSaved({ title: saved.title, description: saved.description ?? '' });
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      pending.current = false;
      if (mounted.current) setSaving(false);
    }
  };
  const generatorOrigin = useRef<{
      pane: HTMLElement | null;
      scrollTop: number;
      bodyScrollTop: number;
      start: number;
      end: number;
    } | null>(null),
    generatorOpen = useRef(false);
  const openGenerator = () => {
    const el = body.current,
      pane = el?.closest<HTMLElement>('.content-detail-pane,.inspector-scroll') ?? null;
    generatorOrigin.current = {
      pane,
      scrollTop: pane?.scrollTop ?? 0,
      bodyScrollTop: el?.scrollTop ?? draft.scrollTop,
      start: el?.selectionStart ?? draft.start,
      end: el?.selectionEnd ?? draft.end,
    };
    generatorOpen.current = true;
    setGenerating(true);
  };
  const closeGenerator = () => {
    generatorOpen.current = false;
    setGenerating(false);
    const origin = generatorOrigin.current;
    requestAnimationFrame(() => {
      if (!mounted.current || generatorOpen.current) return;
      const el = body.current;
      if (el) {
        el.focus({ preventScroll: true });
        el.setSelectionRange(origin?.start ?? draft.start, origin?.end ?? draft.end);
        el.scrollTop = origin?.bodyScrollTop ?? draft.scrollTop;
      }
      if (origin?.pane?.isConnected) origin.pane.scrollTop = origin.scrollTop;
    });
  };
  const linked = useMemo(() => relatedTasks(data.state, task.id), [data.state, task.id]);
  const candidates = useMemo(() => {
    if (!linking) return [];
    const outline = contentOutline(data.state),
      exclude = new Set(linked.map(t => t.id)),
      term = query.trim().toLocaleLowerCase();
    return outline
      .items(null)
      .filter(
        t =>
          isTask(t) &&
          !exclude.has(t.id) &&
          (!term || outline.path(t.id).toLocaleLowerCase().includes(term)),
      );
  }, [data.state, linked, linking, query]);
  const link = async (id: string, remove = false) => {
    if (pending.current || busy) return;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      await run({
        type: remove ? 'note.unlink-task' : 'note.link-task',
        payload: { id: task.id, taskId: id },
      });
      if (mounted.current) setLinking(false);
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      pending.current = false;
      if (mounted.current) setSaving(false);
    }
  };
  const convert = async () => {
    if (pending.current || busy) return;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      await run({
        type: 'outline.patch',
        payload: { id: task.id, field: 'itemType', value: 'task' },
      });
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      pending.current = false;
      if (mounted.current) setSaving(false);
    }
  };
  return (
    <div
      className="content-note-editor"
      aria-busy={saving}
      onKeyDown={e => {
        if (e.key !== 'Escape' && !(e.altKey && e.key === 'ArrowLeft')) e.stopPropagation();
      }}
    >
      {retained && <p className="content-retained">当前笔记已不符合筛选，离开此笔记后移出列表。</p>}
      {conflict && (
        <p className="content-retained" role="status">
          正文或标题已在别处修改。你的草稿仍保留；保存将应用当前编辑内容。
        </p>
      )}
      <form
        onKeyDown={e => editorKeys(e)}
        onSubmit={e => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="笔记名称">
          <input
            aria-label="笔记名称"
            maxLength={120}
            value={draft.title}
            readOnly={saving}
            onChange={e => setDraft({ ...draft, title: e.target.value })}
          />
        </Field>
        <label className="field">
          <span>正文</span>
          <textarea
            ref={body}
            aria-label="笔记正文"
            className="content-note-body"
            maxLength={2000}
            value={draft.description}
            readOnly={saving}
            onChange={e => setDraft({ ...draft, description: e.target.value })}
            onSelect={e => {
              const el = e.currentTarget;
              setDraft(previous => ({
                ...previous,
                start: el.selectionStart,
                end: el.selectionEnd,
              }));
              setSelection(el.value.slice(el.selectionStart, el.selectionEnd));
            }}
            onScroll={e => {
              const scrollTop = e.currentTarget.scrollTop;
              setDraft(previous => ({ ...previous, scrollTop }));
            }}
            onKeyDown={e => {
              if (e.key === 'Tab' && !e.shiftKey && !saving) {
                e.preventDefault();
                const el = e.currentTarget,
                  start = el.selectionStart,
                  end = el.selectionEnd;
                setDraft({
                  ...draft,
                  description: `${draft.description.slice(0, start)}\t${draft.description.slice(end)}`,
                  start: start + 1,
                  end: start + 1,
                });
                requestAnimationFrame(() => {
                  el.setSelectionRange(start + 1, start + 1);
                });
              }
            }}
          />
        </label>
        <div className="content-save-bar">
          <small role="status">{saving ? '正在保存…' : dirty ? draftSaveHint() : '已保存'}</small>
          <Button type="submit" primary disabled={saving || busy || !draft.title.trim() || !dirty}>
            保存笔记
          </Button>
        </div>
      </form>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="content-note-actions">
        <ActionPopover entry="notes.more" label="笔记更多操作">
          <button disabled={saving || busy} onClick={() => dialog({ type: 'ai', id: task.id })}>
            AI 帮我梳理
          </button>
          <button
            disabled={saving || busy || dirty || !!task.deletedAt || task.archived}
            title={dirty ? '先保存笔记再转换' : undefined}
            onClick={() => void convert()}
          >
            转为任务
          </button>
          <button
            disabled={saving || busy}
            onClick={() =>
              dialog({ type: 'state', id: task.id, action: task.deletedAt ? 'restore' : 'delete' })
            }
          >
            {task.deletedAt ? '恢复笔记' : '移入回收站'}
          </button>
        </ActionPopover>
        <Button disabled={saving || generating} onClick={openGenerator}>
          {selection.trim() ? '从选中文字生成任务' : '生成任务'}
        </Button>
        <Button subtle disabled={saving} onClick={() => setLinking(!linking)}>
          关联已有任务
        </Button>
      </div>
      {generating && (
        <NoteTaskCreator
          note={task}
          initialTitle={selection.trim().slice(0, 120)}
          onClose={closeGenerator}
        />
      )}
      <section className="content-related">
        <h2>
          相关任务 <small>{linked.length}</small>
        </h2>
        {linked.map(t => (
          <div className="content-related-row" key={t.id}>
            <button className="task-link" onClick={() => onRelated(t.id)}>
              {t.title}
            </button>
            {task.relatedTaskIds?.includes(t.id) && (
              <Button
                subtle
                disabled={saving || busy}
                aria-label={`解除关联 ${t.title}`}
                onClick={() => void link(t.id, true)}
              >
                解除关联
              </Button>
            )}
          </div>
        ))}
        {!linked.length && <p className="muted">生成任务后会保留笔记，并在这里建立关联。</p>}
        {linking && (
          <div className="content-link-picker">
            <input
              type="search"
              aria-label="搜索关联任务"
              placeholder="搜索任务名称或完整路径"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
            <div>
              {candidates.slice(0, 30).map(t => (
                <button disabled={saving || busy} key={t.id} onClick={() => void link(t.id)}>
                  {t.title}
                  <small>{itemPath(data.state, t.id)}</small>
                </button>
              ))}
            </div>
            {!candidates.length && <p className="muted">没有匹配的可关联任务。</p>}
          </div>
        )}
      </section>
      <TagEditor task={task} />
    </div>
  );
}
