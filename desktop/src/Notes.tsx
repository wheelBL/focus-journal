import { useCaptureWrite, useCaptureReceipt } from './useCaptureWrite';
import { editorKeys, useContentCreate } from './content-actions';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { isNote } from '../core/item-kind';
import { Button, Empty, Field, useWorkspaceJournal } from './ui';
import { WorkspaceContext } from './WorkspaceContext';
import { ContentGroups } from './ContentGroups';
import { useContentScope } from './content-navigation';
import { itemPath, scopeItems, useContentMemory, useContentLocate } from './content-page-state';
import { ContentParentPicker } from './ContentParentPicker';
import { RelatedDetail } from './RelatedDetail';
import { NoteEditor } from './NoteEditor';
export { NoteEditor } from './NoteEditor';
import './content-pages.css';

export function Notes() {
  const { data } = useWorkspaceJournal(),
    { scopeId, setScopeId } = useContentScope(data.dataPath);
  return (
    <NotesScope
      key={`${data.dataPath}.${scopeId}`}
      scopeId={scopeId}
      clearScope={() => setScopeId(null)}
    />
  );
}
function NotesScope({ scopeId, clearScope }: { scopeId: string | null; clearScope: () => void }) {
  const { data, run, busy } = useWorkspaceJournal(),
    key = `journal.notes.${data.dataPath}.${scopeId ?? 'all'}`;
  const [view, setView] = useContentMemory(key, {
      selected: null as string | null,
      query: '',
      tag: '',
      sort: 'updated',
      scrollTop: 0,
      creating: false,
    }),
    [related, setRelated] = useState<string | null>(null);
  const creating = view.creating,
    setCreating = (value: boolean) => setView(current => ({ ...current, creating: value }));
  useContentLocate('notes', id =>
    setView(current => ({ ...current, selected: id, creating: false })),
  );
  const notes = useMemo(
    () => scopeItems(data.state, scopeId).filter(isNote),
    [data.state, scopeId],
  );
  const matches = notes
    .filter(
      t =>
        (!view.query ||
          `${t.title}\n${t.description ?? ''}`
            .toLocaleLowerCase()
            .includes(view.query.toLocaleLowerCase())) &&
        (!view.tag || t.tagIds?.includes(view.tag)),
    )
    .sort((a, b) =>
      view.sort === 'title'
        ? a.title.localeCompare(b.title, 'zh-CN')
        : Date.parse(b.updatedAt ?? b.createdAt) - Date.parse(a.updatedAt ?? a.createdAt),
    );
  const selected = notes.find(t => t.id === view.selected) ?? (view.selected ? null : matches[0]),
    rows = selected && !matches.some(t => t.id === selected.id) ? [selected, ...matches] : matches;
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = view.scrollTop;
  }, []);
  const { create, cancel, trigger } = useContentCreate(
    () => {
      setRelated(null);
      setCreating(true);
    },
    () => setCreating(false),
  );
  const scopeLabel = scopeId ? itemPath(data.state, scopeId) : '全部分组';
  return (
    <section className="page content-page notes-page">
      <WorkspaceContext>
        <ContentGroups />
      </WorkspaceContext>
      <header className="page-header">
        <div>
          <h1>笔记</h1>
          <div className="content-scope">
            <span>{scopeLabel}</span>
            {scopeId && (
              <Button subtle onClick={clearScope}>
                查看全部分组
              </Button>
            )}
          </div>
        </div>
        <Button primary ref={trigger} onClick={create}>
          新增笔记
        </Button>
      </header>
      <div className="content-workspace">
        <section className="content-list-pane" aria-label="笔记列表">
          <div className="content-list-tools">
            <input
              type="search"
              aria-label="搜索笔记"
              placeholder="搜索标题与正文"
              value={view.query}
              onChange={e => setView({ ...view, query: e.target.value })}
            />
            <div>
              <select
                aria-label="按标签筛选笔记"
                value={view.tag}
                onChange={e => setView({ ...view, tag: e.target.value })}
              >
                <option value="">全部标签</option>
                {data.state.tags.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="笔记排序"
                value={view.sort}
                onChange={e => setView({ ...view, sort: e.target.value })}
              >
                <option value="updated">最近编辑</option>
                <option value="title">名称</option>
              </select>
            </div>
          </div>
          <div
            className="content-list-scroll"
            ref={scroll}
            onScroll={e => setView({ ...view, scrollTop: e.currentTarget.scrollTop })}
          >
            {rows.map(note => (
              <button
                type="button"
                className={`content-note-row ${!creating && selected?.id === note.id ? 'selected' : ''}`}
                aria-pressed={!creating && selected?.id === note.id}
                key={note.id}
                onClick={() => {
                  setView(current => ({ ...current, selected: note.id, creating: false }));
                  setRelated(null);
                }}
              >
                <strong>{note.title}</strong>
                <span>{note.description?.replace(/\s+/g, ' ').slice(0, 110) || '尚无正文'}</span>
                <small>
                  {itemPath(data.state, note.id).split(' / ').slice(0, -1).join(' / ') || '最外层'}
                  {note.tagIds
                    ?.map(id => data.state.tags.find(t => t.id === id)?.name)
                    .filter(Boolean)
                    .map(name => ` · ${name}`)
                    .join('')}
                </small>
              </button>
            ))}
            {!rows.length && (
              <Empty title="此范围没有笔记" text="当前分组和筛选条件没有匹配的内容。">
                <Button onClick={create}>在此新增笔记</Button>
                {scopeId && (
                  <Button subtle onClick={clearScope}>
                    查看全部分组
                  </Button>
                )}
              </Empty>
            )}
          </div>
          <small className="content-list-count">{matches.length} 篇笔记</small>
        </section>
        <aside className="content-detail-pane" aria-label="笔记详情">
          {related ? (
            <RelatedDetail key={related} id={related} onClose={() => setRelated(null)} />
          ) : creating ? (
            <NewNote
              scopeId={scopeId}
              onCancel={cancel}
              onSaved={id => {
                setView(current => ({
                  ...current,
                  selected: current.creating ? id : current.selected,
                  creating: false,
                }));
              }}
            />
          ) : selected ? (
            <NoteEditor
              key={selected.id}
              task={selected}
              scopeKey={`journal.note.${data.dataPath}`}
              onRelated={setRelated}
              retained={!matches.some(t => t.id === selected.id)}
            />
          ) : (
            <Empty title="选择一篇笔记" text="正文会在这里直接打开，可以接着阅读和编辑。" />
          )}
        </aside>
      </div>
    </section>
  );
}
function NewNote({
  scopeId,
  onCancel,
  onSaved,
}: {
  scopeId: string | null;
  onCancel: () => void;
  onSaved: (id: string) => void;
}) {
  const { data, run, busy } = useWorkspaceJournal(),
    key = `journal.new-note.${data.dataPath}.${scopeId ?? 'all'}`,
    [draft, updateDraft] = useContentMemory(key, { title: '', description: '', parentId: scopeId });
  const { saving, error, locked, perform, clearError } = useCaptureWrite(key),
    deliver = useCaptureReceipt(key, onSaved);
  const setDraft = (value: typeof draft) => {
    if (!locked()) {
      clearError();
      updateDraft(value);
    }
  };
  const save = async () => {
    if (busy) return;
    await perform(async () => {
      const result = await run({
        type: 'capture.create',
        payload: {
          parentId: draft.parentId,
          draft: {
            title: draft.title,
            description: draft.description,
            itemType: 'note',
            parentQuery: null,
            tagNames: [],
            plannedDate: null,
            dueAt: null,
            estimateMinutes: null,
            remindAt: null,
            eventAt: null,
            eventEnd: null,
          },
        },
      });
      const added = result.state.tasks.find(
        t => result.commandResult?.createdItemIds.includes(t.id) && isNote(t),
      );
      let unchanged = false;
      updateDraft(previous => {
        unchanged =
          previous.title === draft.title &&
          previous.description === draft.description &&
          previous.parentId === draft.parentId;
        return unchanged ? { title: '', description: '', parentId: scopeId } : previous;
      });
      if (unchanged && added) deliver(added.id);
    });
  };
  return (
    <form
      className="content-new-form"
      aria-label="新增笔记"
      aria-busy={saving}
      onSubmit={e => {
        e.preventDefault();
        void save();
      }}
      onKeyDown={e =>
        editorKeys(e, () => {
          if (!locked()) onCancel();
        })
      }
    >
      <h2>新增笔记</h2>
      <fieldset disabled={saving}>
        <Field label="笔记名称">
          <input
            autoFocus
            aria-label="笔记名称"
            required
            maxLength={120}
            value={draft.title}
            onChange={e => setDraft({ ...draft, title: e.target.value })}
          />
        </Field>
        <Field label="正文">
          <textarea
            aria-label="笔记正文"
            rows={10}
            maxLength={2000}
            value={draft.description}
            onChange={e => setDraft({ ...draft, description: e.target.value })}
          />
        </Field>
        <ContentParentPicker
          state={data.state}
          value={draft.parentId}
          onChange={parentId => setDraft({ ...draft, parentId })}
        />
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="actions">
          <Button primary type="submit" disabled={busy || saving || !draft.title.trim()}>
            {saving ? '正在保存…' : '保存笔记'}
          </Button>
          <Button type="button" subtle disabled={saving} onClick={onCancel}>
            返回笔记
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
export default Notes;
