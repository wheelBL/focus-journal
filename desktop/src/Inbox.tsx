import { useCaptureWrite, useCaptureReceipt } from './useCaptureWrite';
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { JournalState, Recurrence, Snapshot, Task } from '../core/types';
import { inboxItems } from '../core/inbox-review';
import { itemTypeLabels, type ItemType } from '../core/item-kind';
import { reminderTime } from '../core/item-reminders';
import { shortcutFromEvent } from '../core/shortcuts';
import { Button, Empty, Field, localDateTimeInput, useWorkspaceJournal } from './ui';
import { ItemStateDialog } from './ItemActions';
import { InboxReviewControl } from './InboxReviewControl';
import { ContentParentPicker } from './ContentParentPicker';
import { useContentDraft, useContentMemory } from './content-page-state';
import { readLocal, writeLocal } from './workspace-state';
import { ReminderRuleFields, normalizeReminderRule } from './ReminderScheduleEditor';
import { desktopPlatform, shortcutLabel } from './platform';
import './content-pages.css';

const itemType = (task: Task): ItemType => task.itemType ?? 'task';
const inboxTypeNames = { ...itemTypeLabels, task: '任务', note: '笔记' };

type DeleteRequest = {
  id: string;
  selected: string | null;
  selectionVersion: number;
  completed: boolean;
};
type DeletedNotice = { id: string; title: string; deletedAt: string };
type InboxView = {
  selected: string | null;
  scrollTop: number;
  creating: boolean;
  deletedNotice?: DeletedNotice | null;
};
const captureOrder = (a: Task, b: Task) =>
  Date.parse(a.createdAt) - Date.parse(b.createdAt) || (a.order ?? 0) - (b.order ?? 0);
const orderedInbox = (state: JournalState) => inboxItems(state).sort(captureOrder);

// Organizing removes the item from Inbox. Its write must outlive the editor that submitted it.
type OrganizeWrite = { saving: boolean; error: string };
const organizeWrites = new Map<string, OrganizeWrite>();
const organizeListeners = new Set<() => void>();
function subscribeOrganize(listener: () => void) {
  organizeListeners.add(listener);
  return () => {
    organizeListeners.delete(listener);
  };
}
function setOrganizeWrite(key: string, state: OrganizeWrite | null) {
  if (state) organizeWrites.set(key, state);
  else organizeWrites.delete(key);
  for (const listener of organizeListeners) listener();
}
const inboxFields = ['title', 'description', 'itemType', 'parentId', 'at', 'rule'] as const;
type InboxDraft = Record<(typeof inboxFields)[number], unknown>;
function submittedDraftVersion(key: string, draft: InboxDraft) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const stored = JSON.parse(raw);
    if (inboxFields.every(field => JSON.stringify(stored[field]) === JSON.stringify(draft[field])))
      return raw;
  } catch {
    /* An unavailable cache must never block the journal write. */
  }
  return null;
}
function clearSubmittedDraft(key: string, version: string | null) {
  try {
    if (version !== null && window.localStorage.getItem(key) === version)
      window.localStorage.removeItem(key);
  } catch {
    /* Leave an unreadable or changed cache in place. */
  }
}

function useInboxFormKeys(save: () => Promise<void>, escape: () => void) {
  const composing = useRef(false);
  return {
    onCompositionStart: () => {
      composing.current = true;
    },
    onCompositionEnd: () => {
      composing.current = false;
    },
    onSubmit: (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!composing.current) void save();
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLFormElement>) => {
      event.stopPropagation();
      const native = event.nativeEvent;
      const enter = event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter';
      if (composing.current || native.isComposing || native.keyCode === 229) {
        if (enter || (event.key === 'Process' && (event.ctrlKey || event.metaKey)))
          event.preventDefault();
        return;
      }
      const shortcut = shortcutFromEvent(native, desktopPlatform());
      if (
        enter &&
        event.repeat &&
        (shortcut === 'Primary+Enter' ||
          (event.target instanceof HTMLElement && event.target.matches('input,button')))
      ) {
        event.preventDefault();
        return;
      }
      if (shortcut === 'Primary+Enter') {
        event.preventDefault();
        event.currentTarget.requestSubmit();
      } else if (shortcut === 'Escape' && !event.repeat) escape();
    },
  };
}

export function Inbox() {
  const { data, run, busy } = useWorkspaceJournal(),
    key = `journal.inbox.${data.dataPath}`,
    [view, setView] = useContentMemory<InboxView>(key, {
      selected: null,
      scrollTop: 0,
      creating: false,
    }),
    scroll = useRef<HTMLDivElement>(null),
    page = useRef<HTMLElement>(null);
  const creating = view.creating,
    setCreating = (value: boolean) => {
      selectionVersion.current++;
      setView(current => ({ ...current, creating: value }));
    };
  const items = useMemo(() => orderedInbox(data.state), [data.state]),
    selected = items.find(t => t.id === view.selected) ?? items[0],
    inbox = data.state.tasks.find(t => t.id === 'inbox');
  const position = selected ? items.indexOf(selected) + 1 : 0;
  const deleted = view.deletedNotice ?? null,
    setDeleted = (notice: DeletedNotice | null) =>
      setView(current => ({ ...current, deletedNotice: notice }));
  const [deleting, setDeleting] = useState<DeleteRequest | null>(null),
    [restoring, setRestoring] = useState(false),
    [restoreError, setRestoreError] = useState(''),
    [focusRequest, setFocusRequest] = useState<{
      version: number;
      deleteButton: boolean;
      withinEditor: boolean;
    } | null>(null);
  const deletion = useRef<DeleteRequest | null>(null),
    selectionVersion = useRef(0),
    restorePending = useRef(false),
    mounted = useRef(true),
    latest = useRef({ data, view });
  latest.current = { data, view };
  useEffect(() => {
    mounted.current = true;
    if (scroll.current) scroll.current.scrollTop = view.scrollTop;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    const create = () => {
      if (!document.querySelector('dialog[open]')) setCreating(true);
    };
    window.addEventListener('journal:new-item', create);
    return () => window.removeEventListener('journal:new-item', create);
  }, []);
  const select = (id: string | null) => {
    selectionVersion.current++;
    setView(current => ({ ...current, selected: id, creating: false }));
  };
  const focusEditor = (version: number, deleteButton = false, withinEditor = false) =>
    setFocusRequest({ version, deleteButton, withinEditor });
  useEffect(() => {
    if (!focusRequest || deleting) return;
    setFocusRequest(null);
    if (
      !mounted.current ||
      selectionVersion.current !== focusRequest.version ||
      !page.current?.isConnected ||
      page.current.closest('[hidden],[inert]') ||
      document.querySelector('dialog[open]')
    )
      return;
    if (
      focusRequest.withinEditor &&
      document.activeElement !== document.body &&
      !page.current.contains(document.activeElement)
    )
      return;
    page.current
      .querySelector<HTMLInputElement | HTMLButtonElement>(
        focusRequest.deleteButton
          ? '[aria-label="删除当前收件箱条目"]'
          : selected
            ? '[aria-label="收件箱条目名称"]'
            : '[data-inbox-capture]',
      )
      ?.focus({ preventScroll: true });
  }, [focusRequest, deleting, selected?.id, creating]);
  const next = (id: string) => {
    const i = items.findIndex(t => t.id === id),
      target = items[i + 1] ?? items[0];
    select(target?.id === id ? null : (target?.id ?? null));
    focusEditor(selectionVersion.current);
  };
  const saved = (id: string, result: Snapshot, version: number) => {
    if (
      !mounted.current ||
      latest.current.data.dataPath !== result.dataPath ||
      version !== selectionVersion.current ||
      latest.current.view.creating
    )
      return;
    const remaining = orderedInbox(result.state),
      ids = new Set(remaining.map(t => t.id)),
      at = items.findIndex(t => t.id === id),
      target = items.slice(at + 1).find(t => ids.has(t.id)) ?? remaining[0];
    setView(current => ({ ...current, selected: target?.id ?? null }));
    focusEditor(version, false, true);
  };
  const currentVersion = selectionVersion.current;
  const captureSaved = (id: string) => {
    if (
      !mounted.current ||
      latest.current.data.dataPath !== data.dataPath ||
      selectionVersion.current !== currentVersion ||
      !latest.current.view.creating
    )
      return;
    select(id);
    focusEditor(selectionVersion.current, false, true);
  };
  const requestDelete = (id: string) => {
    if (deletion.current || busy || restorePending.current) return;
    const request = {
      id,
      selected: view.selected,
      selectionVersion: selectionVersion.current,
      completed: false,
    };
    deletion.current = request;
    setDeleting(request);
  };
  const closeDelete = () => {
    const request = deletion.current;
    deletion.current = null;
    if (!mounted.current) return;
    setDeleting(null);
    if (request && !request.completed) focusEditor(request.selectionVersion, true);
  };
  const deletedItem = (result: Snapshot) => {
    const request = deletion.current,
      task = request && result.state.tasks.find(t => t.id === request.id);
    if (!request || !task?.deletedAt) return;
    request.completed = true;
    const notice = { id: task.id, title: task.title, deletedAt: task.deletedAt },
      remaining = orderedInbox(result.state),
      ids = new Set(remaining.map(t => t.id));
    // Include the removed row as a cursor, then choose from the actual remaining Inbox.
    const order = result.state.tasks
        .filter(t => t.id === request.id || ids.has(t.id))
        .sort(captureOrder),
      at = order.findIndex(t => t.id === request.id),
      following = order.slice(at + 1).find(t => ids.has(t.id)),
      previous = order
        .slice(0, at)
        .reverse()
        .find(t => ids.has(t.id)),
      target = following?.id ?? previous?.id ?? remaining[0]?.id ?? null;
    if (!mounted.current) {
      const current = readLocal<InboxView>(key, latest.current.view);
      writeLocal(key, {
        ...current,
        deletedNotice: notice,
        ...(current.selected === request.selected && !current.creating ? { selected: target } : {}),
      });
      window.dispatchEvent(new CustomEvent('journal:content-memory', { detail: key }));
      return;
    }
    setDeleted(notice);
    setRestoreError('');
    if (
      selectionVersion.current !== request.selectionVersion ||
      latest.current.view.selected !== request.selected ||
      latest.current.view.creating
    )
      return;
    setView(current => ({ ...current, selected: target }));
    focusEditor(request.selectionVersion);
  };
  const restore = async () => {
    if (!deleted || restorePending.current || busy) return;
    const notice = deleted,
      current = latest.current.data.state.tasks.find(t => t.id === notice.id);
    if (current?.deletedAt !== notice.deletedAt) {
      setDeleted(null);
      return;
    }
    const version = selectionVersion.current,
      selectedAtStart = latest.current.view.selected;
    restorePending.current = true;
    setRestoring(true);
    setRestoreError('');
    try {
      const result = await run({
        type: 'item.change',
        payload: { id: notice.id, action: 'restore', confirmBranch: true },
        meta: { entry: 'inbox.restore' },
      });
      if (!mounted.current) return;
      setDeleted(null);
      if (
        selectionVersion.current === version &&
        latest.current.view.selected === selectedAtStart &&
        !latest.current.view.creating &&
        inboxItems(result.state).some(t => t.id === notice.id)
      ) {
        setView(current => ({ ...current, selected: notice.id, creating: false }));
        focusEditor(version);
      }
    } catch (e) {
      if (mounted.current) setRestoreError((e as Error).message);
    } finally {
      restorePending.current = false;
      if (mounted.current) setRestoring(false);
    }
  };
  const restoreAvailable =
    deleted && data.state.tasks.some(t => t.id === deleted.id && t.deletedAt === deleted.deletedAt);
  return (
    <>
      <section ref={page} className="page content-page inbox-page">
        <header className="page-header">
          <div>
            <h1>收件箱</h1>
            <div className="content-scope">
              <span role="status">
                {items.length ? `${items.length} 条待澄清` : '没有待澄清内容'}
              </span>
              <InboxReviewControl />
            </div>
          </div>
          <Button
            primary
            data-inbox-capture
            disabled={!inbox || !!inbox.deletedAt || inbox.archived || inbox.status !== 'open'}
            onClick={() => setCreating(true)}
          >
            记录到收件箱
          </Button>
        </header>
        {restoreAvailable && (
          <div className="inbox-delete-notice" role="status">
            <span>“{deleted.title}”已移入回收站，历史投入与层级已保留。</span>
            <Button
              type="button"
              subtle
              data-operation-entry="inbox.restore"
              disabled={busy || restoring}
              onClick={() => void restore()}
            >
              {restoring ? '正在恢复…' : '恢复刚删除的内容'}
            </Button>
            {restoreError && (
              <span role="alert" className="form-error">
                {restoreError}
              </span>
            )}
          </div>
        )}
        <div className="content-workspace" data-empty={(!items.length && !creating) || undefined}>
          <section className="content-list-pane" aria-label="收件箱内容">
            {items.length > 0 && <div className="content-list-caption">按记录时间排列</div>}
            <div
              ref={scroll}
              className="content-list-scroll"
              onScroll={e =>
                setView(current => ({ ...current, scrollTop: e.currentTarget.scrollTop }))
              }
            >
              {items.map(task => (
                <button
                  className={`content-note-row ${selected?.id === task.id ? 'selected' : ''}`}
                  key={task.id}
                  aria-pressed={selected?.id === task.id}
                  onClick={() => select(task.id)}
                >
                  <strong>{task.title}</strong>
                  {task.description?.trim() && (
                    <span>{task.description.replace(/\s+/g, ' ').slice(0, 100)}</span>
                  )}
                  <small>
                    {inboxTypeNames[itemType(task)]} ·{' '}
                    {localDateTimeInput(task.createdAt).replace('T', ' ')}
                  </small>
                </button>
              ))}
              {!items.length && (
                <Empty
                  title={inbox ? '没有待澄清内容' : '当前没有收件箱'}
                  text={
                    inbox
                      ? '已明确的内容保存后即可结束；需要稍后澄清的内容可以放到这里。'
                      : '原收件箱节点不可用。请在任务中恢复原节点；这里不会自动创建替代节点。'
                  }
                />
              )}
            </div>
          </section>
          <aside
            className={`content-detail-pane${selected && !creating ? ' inbox-editor-pane' : ''}`}
            aria-label="整理当前内容"
          >
            {creating ? (
              <InboxCapture
                key={data.dataPath}
                onClose={() => setCreating(false)}
                onSaved={captureSaved}
              />
            ) : selected ? (
              <InboxEditor
                key={JSON.stringify([data.dataPath, selected.id])}
                task={selected}
                position={position}
                total={items.length}
                deleting={!!deleting}
                onDelete={() => requestDelete(selected.id)}
                onSkip={() => next(selected.id)}
                onSaved={result => saved(selected.id, result, currentVersion)}
              />
            ) : null}
          </aside>
        </div>
      </section>
      {deleting && (
        <ItemStateDialog
          id={deleting.id}
          action="delete"
          entry="inbox.delete"
          unavailableReason={
            !items.some(t => t.id === deleting.id)
              ? '这条内容已离开收件箱，请返回查看当前内容。'
              : undefined
          }
          onClose={closeDelete}
          onSaved={deletedItem}
        />
      )}
    </>
  );
}
function InboxEditor({
  task,
  position,
  total,
  onSkip,
  onSaved,
  onDelete,
  deleting,
}: {
  task: Task;
  position: number;
  total: number;
  onSkip: () => void;
  onSaved: (result: Snapshot) => void;
  onDelete: () => void;
  deleting: boolean;
}) {
  const { data, run, busy } = useWorkspaceJournal(),
    key = `journal.inbox-draft.${data.dataPath}.${task.id}`;
  const [draft, updateDraft, , conflict] = useContentDraft(
    key,
    {
      title: task.title,
      description: task.description ?? '',
      itemType: itemType(task),
      parentId: null as string | null,
      at: localDateTimeInput(reminderTime(task)),
      rule: task.recurrence ?? (null as Recurrence | null),
    },
    inboxFields,
  );
  const writeKey = JSON.stringify([data.dataPath, task.id]);
  const write = useSyncExternalStore(subscribeOrganize, () => organizeWrites.get(writeKey));
  const saving = write?.saving ?? false,
    error = write?.error;
  const setDraft = (value: typeof draft) => {
    if (!organizeWrites.get(writeKey)?.saving) updateDraft(value);
  };
  const save = async () => {
    if (organizeWrites.get(writeKey)?.saving || busy || !draft.title.trim()) return;
    const version = submittedDraftVersion(key, draft);
    setOrganizeWrite(writeKey, { saving: true, error: '' });
    let result: Snapshot;
    try {
      if (draft.itemType === 'reminder' && !draft.at) throw Error('提醒需要具体时间。');
      const reminder =
        draft.itemType === 'reminder'
          ? {
              at: new Date(draft.at).toISOString(),
              rule: normalizeReminderRule(draft.rule, draft.at, reminderTime(task)),
            }
          : {};
      result = await run({
        type: 'inbox.organize',
        payload: {
          id: task.id,
          title: draft.title,
          description: draft.description,
          itemType: draft.itemType,
          parentId: draft.parentId,
          ...reminder,
        },
      });
    } catch (e) {
      setOrganizeWrite(writeKey, {
        saving: false,
        error: e instanceof Error ? e.message : String(e),
      });
      return;
    }
    clearSubmittedDraft(key, version);
    setOrganizeWrite(writeKey, null);
    onSaved(result);
  };
  const formKeys = useInboxFormKeys(save, () => {
    if (!organizeWrites.get(writeKey)?.saving) (document.activeElement as HTMLElement)?.blur();
  });
  const originalType = itemType(task),
    changedType = originalType !== draft.itemType,
    single = total === 1;
  const saveLabel = single
    ? '保存并结束整理'
    : draft.itemType === 'event'
      ? '保存并移出收件箱'
      : '保存并下一条';
  return (
    <form
      className="content-new-form inbox-editor"
      aria-label="整理收件箱条目"
      aria-busy={saving}
      {...formKeys}
    >
      <h2>
        整理第 {position} / {total} 条
      </h2>
      <div className="inbox-editor-fields">
        <fieldset disabled={saving}>
          <Field label="名称">
            <input
              aria-label="收件箱条目名称"
              required
              maxLength={120}
              value={draft.title}
              onChange={e => setDraft({ ...draft, title: e.target.value })}
            />
          </Field>
          <div className="inbox-routing">
            <Field label="内容类型">
              <select
                aria-label="整理内容类型"
                value={draft.itemType}
                onChange={e =>
                  setDraft({
                    ...draft,
                    itemType: e.target.value as typeof draft.itemType,
                    rule:
                      e.target.value === 'reminder' && draft.rule?.mode === 'completion'
                        ? { ...draft.rule, mode: 'calendar' }
                        : draft.rule,
                  })
                }
              >
                <option value="task">任务</option>
                <option value="note">笔记</option>
                <option value="reminder">提醒</option>
                {!['task', 'note', 'reminder'].includes(originalType) && (
                  <option value={originalType}>{inboxTypeNames[originalType]}（保留原类型）</option>
                )}
              </select>
            </Field>
            <ContentParentPicker
              state={data.state}
              value={draft.parentId}
              excludeInbox
              onChange={parentId => setDraft({ ...draft, parentId })}
            />
          </div>
          {changedType && (
            <p className="content-retained">
              将由{inboxTypeNames[originalType]}转为{inboxTypeNames[draft.itemType]}
              ，保留身份与子项。已有执行安排、投入或关联可能需要先处理；不支持的转换会保留输入并说明原因。
            </p>
          )}
          {draft.itemType === 'event' && (
            <p className="content-retained">
              事件已记录到日历/时间线，分组可选。保存会保留当前编辑，并将这条内容移出收件箱。
            </p>
          )}
          {draft.itemType === 'reminder' && (
            <>
              <Field label="提醒时间">
                <input
                  aria-label="提醒时间"
                  type="datetime-local"
                  required
                  value={draft.at}
                  onChange={e => setDraft({ ...draft, at: e.target.value })}
                />
              </Field>
              <ReminderRuleFields
                at={draft.at}
                value={draft.rule}
                onChange={rule => setDraft({ ...draft, rule })}
              />
            </>
          )}
          <InboxBody
            label="收件箱条目正文"
            value={draft.description}
            onChange={description => setDraft({ ...draft, description })}
          />
          {conflict && (
            <p role="status" className="content-retained">
              这条内容已在别处修改。已保留你的草稿，请核对后保存。
            </p>
          )}
        </fieldset>
      </div>
      <footer className="inbox-editor-footer">
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="content-save-bar">
          <small role="status">
            {saving ? '正在保存并整理…' : shortcutLabel('Ctrl+Enter 保存')}
          </small>
          <div className="actions">
            <Button
              type="button"
              className="inbox-delete-button"
              aria-label="删除当前收件箱条目"
              data-operation-entry="inbox.delete"
              disabled={busy || saving || deleting}
              onClick={onDelete}
            >
              删除…
            </Button>
            {!single && (
              <Button type="button" subtle disabled={saving} onClick={onSkip}>
                跳过，下一条
              </Button>
            )}
            <Button primary type="submit" disabled={busy || saving || !draft.title.trim()}>
              {saving ? '正在保存…' : saveLabel}
            </Button>
          </div>
        </div>
      </footer>
    </form>
  );
}
function InboxBody({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
}) {
  const [open, setOpen] = useState(() => Boolean(value.trim()));
  return (
    <details
      className="inbox-body"
      open={open}
      onToggle={event => setOpen(event.currentTarget.open)}
    >
      <summary>{value.trim() ? '正文' : '补充正文'}</summary>
      <textarea
        aria-label={label}
        rows={4}
        maxLength={2000}
        value={value}
        onChange={e => onChange(e.target.value)}
      />
    </details>
  );
}
function InboxCapture({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const { data, run, busy } = useWorkspaceJournal(),
    key = `journal.inbox-capture.${data.dataPath}`,
    [draft, updateDraft] = useContentMemory(key, {
      title: '',
      description: '',
      itemType: 'task' as 'task' | 'note',
    });
  const { saving, error, locked, perform, clearError } = useCaptureWrite(key),
    deliver = useCaptureReceipt(key, onSaved);
  const setDraft = (value: typeof draft) => {
    if (!locked()) {
      clearError();
      updateDraft(value);
    }
  };
  const save = async () => {
    if (busy || !draft.title.trim()) return;
    await perform(async () => {
      const result = await run({
          type: 'capture.create',
          payload: {
            destination: 'inbox',
            draft: {
              ...draft,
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
        }),
        added = result.commandResult?.createdItemIds[0];
      let unchanged = false;
      updateDraft(previous => {
        unchanged = JSON.stringify(previous) === JSON.stringify(draft);
        return unchanged ? { title: '', description: '', itemType: 'task' } : previous;
      });
      if (unchanged && added) deliver(added);
    });
  };
  const formKeys = useInboxFormKeys(save, () => {
    if (!locked()) onClose();
  });
  return (
    <form className="content-new-form" aria-label="记录到收件箱" aria-busy={saving} {...formKeys}>
      <h2>记录到收件箱</h2>
      <fieldset disabled={saving}>
        <Field label="名称">
          <input
            autoFocus
            required
            maxLength={120}
            aria-label="捕获内容名称"
            value={draft.title}
            onChange={e => setDraft({ ...draft, title: e.target.value })}
          />
        </Field>
        <Field label="内容类型">
          <select
            aria-label="捕获内容类型"
            value={draft.itemType}
            onChange={e => setDraft({ ...draft, itemType: e.target.value as 'task' | 'note' })}
          >
            <option value="task">任务</option>
            <option value="note">笔记</option>
          </select>
        </Field>
        <InboxBody
          label="捕获内容正文"
          value={draft.description}
          onChange={description => setDraft({ ...draft, description })}
        />
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="actions">
          <Button type="submit" primary disabled={busy || saving || !draft.title.trim()}>
            {saving ? '正在保存…' : '保存到收件箱'}
          </Button>
          <Button type="button" subtle disabled={saving} onClick={onClose}>
            返回整理
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
export default Inbox;
