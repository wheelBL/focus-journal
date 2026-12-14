import { useCaptureWrite, useCaptureReceipt } from './useCaptureWrite';
import { editorKeys, useContentCreate, draftSaveHint } from './content-actions';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Recurrence, Task } from '../core/types';
import { isEvent, isReminder } from '../core/item-kind';
import { contentOutline } from './content-outline-model';
import { effectiveItemReminder, reminderEligibility, reminderTime } from '../core/item-reminders';
import { recurrenceLabel } from '../core/recurrence';
import { Button, Empty, Field, localDateTimeInput, useWorkspaceJournal } from './ui';
import { WorkspaceContext } from './WorkspaceContext';
import { ContentGroups } from './ContentGroups';
import { useContentScope } from './content-navigation';
import {
  itemPath,
  scopeItems,
  useContentMemory,
  useContentDraft,
  useContentMounted,
  useContentLocate,
} from './content-page-state';
import { ContentParentPicker } from './ContentParentPicker';
import {
  ReminderRuleFields,
  ReminderScheduleEditor,
  normalizeReminderRule,
} from './ReminderScheduleEditor';
import { RelatedDetail } from './RelatedDetail';
import { ActionPopover } from './ActionPopover';
import './content-pages.css';

export function reminderSourceLabel(task: Task) {
  return isReminder(task)
    ? '独立提醒'
    : task.ownership
      ? '任务跟进'
      : isEvent(task)
        ? '事件提醒'
        : '任务提醒';
}
export function sourceReminderRule(task: Task): Recurrence | null {
  return task.ownership
    ? null
    : isReminder(task) || isEvent(task)
      ? (task.recurrence ?? null)
      : ((task as Task & { reminderRecurrence?: Recurrence | null }).reminderRecurrence ?? null);
}
export function Reminders() {
  const { data } = useWorkspaceJournal(),
    { scopeId, setScopeId } = useContentScope(data.dataPath);
  return (
    <RemindersScope
      key={`${data.dataPath}.${scopeId}`}
      scopeId={scopeId}
      clearScope={() => setScopeId(null)}
    />
  );
}
function RemindersScope({
  scopeId,
  clearScope,
}: {
  scopeId: string | null;
  clearScope: () => void;
}) {
  const { data, run, busy, dialog } = useWorkspaceJournal(),
    key = `journal.reminders.${data.dataPath}.${scopeId ?? 'all'}`;
  const [view, setView] = useContentMemory(key, {
      selected: null as string | null,
      query: '',
      filter: 'active',
      scrollTop: 0,
      creating: false,
    }),
    [related, setRelated] = useState<string | null>(null),
    [error, setError] = useState(''),
    [pendingId, setPendingId] = useState<string | null>(null),
    mounted = useContentMounted(),
    pending = useRef(false),
    scroll = useRef<HTMLDivElement>(null);
  const creating = view.creating,
    setCreating = (value: boolean) => setView(current => ({ ...current, creating: value }));
  useContentLocate('reminders', id =>
    setView(current => ({ ...current, selected: id, creating: false })),
  );
  const sources = useMemo(
    () => scopeItems(data.state, scopeId).filter(t => effectiveItemReminder(t)),
    [data.state, scopeId],
  );
  const eligible = useMemo(
    () => reminderEligibility(data.state, contentOutline(data.state).index),
    [data.state],
  );
  const stopped = (t: Task) => effectiveItemReminder(t)?.state === 'dismissed' || !eligible(t),
    matches = useMemo(
      () =>
        sources
          .filter(
            t =>
              (view.filter === 'all' || (view.filter === 'stopped' ? stopped(t) : !stopped(t))) &&
              (!view.query ||
                `${t.title} ${t.description ?? ''} ${itemPath(data.state, t.id)}`
                  .toLocaleLowerCase()
                  .includes(view.query.toLocaleLowerCase())),
          )
          .sort(
            (a, b) =>
              Number(effectiveItemReminder(b)?.state === 'pending') -
                Number(effectiveItemReminder(a)?.state === 'pending') ||
              Date.parse(reminderTime(a) ?? '') - Date.parse(reminderTime(b) ?? ''),
          ),
      [sources, eligible, view.filter, view.query, data.state],
    );
  const selected = sources.find(t => t.id === view.selected) ?? (view.selected ? null : matches[0]),
    rows = selected && !matches.some(t => t.id === selected.id) ? [selected, ...matches] : matches;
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
  const detailPane = useRef<HTMLElement>(null);
  const selectReminder = (id: string, editTime = false) => {
    setView(current => ({ ...current, selected: id, creating: false }));
    setRelated(null);
    if (editTime)
      requestAnimationFrame(() => {
        const pane = detailPane.current;
        if (pane?.dataset.reminderId === id && !pane.closest('[hidden],[inert]'))
          pane.querySelector<HTMLInputElement>('input[aria-label="提醒时间"]')?.focus();
      });
  };
  const act = async (id: string, type: string) => {
    if (pending.current || busy) return;
    pending.current = true;
    setPendingId(id);
    setError('');
    try {
      await run({ type, payload: { id } });
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      pending.current = false;
      if (mounted.current) setPendingId(null);
    }
  };
  return (
    <section className="page content-page reminders-page">
      <WorkspaceContext>
        <ContentGroups />
      </WorkspaceContext>
      <header className="page-header">
        <div>
          <h1>提醒</h1>
          <div className="content-scope">
            <span>{scopeId ? itemPath(data.state, scopeId) : '全部分组'}</span>
            {scopeId && (
              <Button subtle onClick={clearScope}>
                查看全部分组
              </Button>
            )}
          </div>
        </div>
        <Button primary ref={trigger} onClick={create}>
          新增提醒
        </Button>
      </header>
      <div className="content-workspace">
        <section className="content-list-pane" aria-label="提醒列表">
          <div className="content-list-tools">
            <input
              type="search"
              aria-label="搜索提醒"
              placeholder="搜索提醒与来源路径"
              value={view.query}
              onChange={e => setView({ ...view, query: e.target.value })}
            />
            <select
              aria-label="提醒状态筛选"
              value={view.filter}
              onChange={e => setView({ ...view, filter: e.target.value })}
            >
              <option value="active">待处理与已安排</option>
              <option value="stopped">已处理或停止</option>
              <option value="all">全部提醒</option>
            </select>
          </div>
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <div
            className="content-list-scroll"
            ref={scroll}
            onScroll={e => setView({ ...view, scrollTop: e.currentTarget.scrollTop })}
          >
            {rows.map(task => {
              const reminder = effectiveItemReminder(task)!,
                rule = sourceReminderRule(task),
                isPending = reminder.state === 'pending' && !stopped(task);
              return (
                <article
                  key={task.id}
                  className={`content-reminder-row ${!creating && selected?.id === task.id ? 'selected' : ''}`}
                  aria-label={`${task.title}的提醒`}
                >
                  <button
                    className="content-reminder-select"
                    aria-pressed={!creating && selected?.id === task.id}
                    onClick={() => selectReminder(task.id)}
                  >
                    <strong>{task.title}</strong>
                    <small>
                      {reminderSourceLabel(task)} ·{' '}
                      {stopped(task)
                        ? '已处理或停止'
                        : isPending
                          ? '待处理'
                          : reminder.state === 'snoozed'
                            ? '稍后提醒'
                            : '已安排'}
                    </small>
                  </button>
                  <button
                    className="content-reminder-time"
                    aria-label={`修改 ${task.title} 的提醒时间`}
                    title="修改提醒时间"
                    onClick={() => selectReminder(task.id, true)}
                  >
                    {localDateTimeInput(reminderTime(task)).replace('T', ' ')}
                    <small>{rule ? recurrenceLabel(rule) : '不重复'}</small>
                  </button>
                  {isPending && (
                    <div className="content-reminder-actions">
                      <Button
                        primary
                        disabled={busy || !!pendingId}
                        onClick={() => void act(task.id, 'item-reminder.dismiss')}
                      >
                        {pendingId === task.id ? '处理中…' : '确认本次'}
                      </Button>
                      <Button
                        disabled={busy || !!pendingId}
                        onClick={() => void act(task.id, 'item-reminder.snooze')}
                      >
                        稍后 5 分钟
                      </Button>
                    </div>
                  )}
                </article>
              );
            })}
            {!rows.length && (
              <Empty title="此范围没有提醒" text="任务、事件的附带提醒与独立提醒会统一显示。">
                <Button onClick={create}>在此新增提醒</Button>
                {scopeId && (
                  <Button subtle onClick={clearScope}>
                    查看全部分组
                  </Button>
                )}
              </Empty>
            )}
          </div>
          <small className="content-list-count">{matches.length} 个提醒</small>
        </section>
        <aside
          ref={detailPane}
          data-reminder-id={selected?.id}
          className="content-detail-pane"
          aria-label="提醒详情"
        >
          {related ? (
            <RelatedDetail key={related} id={related} onClose={() => setRelated(null)} />
          ) : creating ? (
            <NewReminder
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
            <div key={selected.id} className="content-reminder-detail">
              <div className="content-detail-heading">
                <small>{reminderSourceLabel(selected)}</small>
                <h2>{selected.title}</h2>
                <p className="muted">{itemPath(data.state, selected.id)}</p>
              </div>
              {!matches.some(t => t.id === selected.id) && (
                <p className="content-retained">此提醒不再符合当前筛选，暂时保留以便继续查看。</p>
              )}
              {isReminder(selected) ? (
                <StandaloneReminderEditor task={selected} />
              ) : (
                <ReminderScheduleEditor task={selected} />
              )}
              <div className="content-note-actions">
                <Button onClick={() => setRelated(selected.id)}>查看来源</Button>
                <Button
                  subtle
                  disabled={busy || !!pendingId || stopped(selected)}
                  onClick={() => void act(selected.id, 'reminder.stop')}
                >
                  停止提醒
                </Button>
                {isReminder(selected) && (
                  <ActionPopover entry="reminders.more" label="提醒更多操作">
                    <button
                      disabled={busy || !!pendingId}
                      onClick={() =>
                        dialog({
                          type: 'state',
                          id: selected.id,
                          action: selected.deletedAt ? 'restore' : 'delete',
                        })
                      }
                    >
                      {selected.deletedAt ? '恢复提醒' : '移入回收站'}
                    </button>
                  </ActionPopover>
                )}
              </div>
              {!isReminder(selected) && <p className="muted">停止提醒不影响任务状态和计时。</p>}
            </div>
          ) : (
            <Empty title="选择一个提醒" text="点击提醒时间，在这里同时修改时间和重复安排。" />
          )}
        </aside>
      </div>
    </section>
  );
}
function StandaloneReminderEditor({ task }: { task: Task }) {
  const { data, run, busy } = useWorkspaceJournal(),
    key = `journal.reminder-content.${data.dataPath}.${task.id}`,
    [draft, setDraft, markSaved, conflict, dirty] = useContentDraft(
      key,
      {
        title: task.title,
        description: task.description ?? '',
        at: localDateTimeInput(reminderTime(task)),
        rule: task.recurrence ?? null,
      },
      ['title', 'description', 'at', 'rule'],
    ),
    [saving, setSaving] = useState(false),
    [error, setError] = useState(''),
    mounted = useContentMounted(),
    pending = useRef(false);
  const save = async () => {
    if (pending.current || busy || !dirty || !draft.title.trim()) return;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      if (!draft.at) throw Error('请选择提醒时间。');
      const result = await run({
        type: 'reminder.update',
        payload: {
          id: task.id,
          title: draft.title,
          description: draft.description,
          at: new Date(draft.at).toISOString(),
          rule: normalizeReminderRule(draft.rule, draft.at, reminderTime(task)),
        },
      });
      const saved = result.state.tasks.find(t => t.id === task.id);
      if (saved)
        markSaved({
          title: saved.title,
          description: saved.description ?? '',
          at: localDateTimeInput(reminderTime(saved)),
          rule: saved.recurrence ?? null,
        });
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      pending.current = false;
      if (mounted.current) setSaving(false);
    }
  };
  return (
    <form
      aria-label="编辑独立提醒"
      className="content-new-form"
      aria-busy={saving}
      onSubmit={e => {
        e.preventDefault();
        void save();
      }}
      onKeyDown={e => editorKeys(e)}
    >
      <fieldset disabled={saving}>
        {conflict && (
          <p className="content-retained" role="status">
            提醒已在别处修改。你的草稿仍保留；保存将应用当前编辑内容。
          </p>
        )}
        <Field label="提醒名称">
          <input
            aria-label="提醒名称"
            maxLength={120}
            required
            value={draft.title}
            onChange={e => setDraft({ ...draft, title: e.target.value })}
          />
        </Field>
        <Field label="提醒说明">
          <textarea
            aria-label="提醒说明"
            rows={4}
            maxLength={2000}
            value={draft.description}
            onChange={e => setDraft({ ...draft, description: e.target.value })}
          />
        </Field>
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
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="content-save-bar">
          <small role="status">{saving ? '正在保存…' : dirty ? draftSaveHint() : '已保存'}</small>
          <Button
            primary
            type="submit"
            disabled={busy || saving || !dirty || !draft.title.trim() || !draft.at}
          >
            {saving ? '正在保存…' : '保存提醒'}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
function NewReminder({
  scopeId,
  onCancel,
  onSaved,
}: {
  scopeId: string | null;
  onCancel: () => void;
  onSaved: (id: string) => void;
}) {
  const { data, run, busy } = useWorkspaceJournal(),
    key = `journal.new-reminder.${data.dataPath}.${scopeId ?? 'all'}`,
    [draft, updateDraft] = useContentMemory(key, {
      title: '',
      description: '',
      at: '',
      rule: null as Recurrence | null,
      parentId: scopeId,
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
    if (busy) return;
    await perform(async () => {
      if (!draft.at) throw Error('请选择提醒时间。');
      const result = await run({
          type: 'reminder.create',
          payload: {
            ...draft,
            at: new Date(draft.at).toISOString(),
            rule: normalizeReminderRule(draft.rule, draft.at),
          },
        }),
        added = result.state.tasks.find(
          t => result.commandResult?.createdItemIds.includes(t.id) && isReminder(t),
        );
      let unchanged = false;
      updateDraft(previous => {
        unchanged = JSON.stringify(previous) === JSON.stringify(draft);
        return unchanged
          ? { title: '', description: '', at: '', rule: null, parentId: scopeId }
          : previous;
      });
      if (unchanged && added) deliver(added.id);
    });
  };
  return (
    <form
      className="content-new-form"
      aria-label="新增独立提醒"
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
      <h2>新增独立提醒</h2>
      <fieldset disabled={saving}>
        <Field label="提醒名称">
          <input
            autoFocus
            aria-label="提醒名称"
            required
            maxLength={120}
            value={draft.title}
            onChange={e => setDraft({ ...draft, title: e.target.value })}
          />
        </Field>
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
          value={draft.rule}
          at={draft.at}
          onChange={rule => setDraft({ ...draft, rule })}
        />
        <Field label="提醒说明（可选）">
          <textarea
            aria-label="提醒说明"
            maxLength={2000}
            rows={4}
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
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <Button
            primary
            type="submit"
            disabled={busy || saving || !draft.title.trim() || !draft.at}
          >
            {saving ? '正在保存…' : '保存提醒'}
          </Button>
          <Button subtle type="button" disabled={saving} onClick={onCancel}>
            返回提醒
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
export default Reminders;
