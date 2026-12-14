import { useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  Checkmark16Regular,
  Dismiss16Regular,
  Play20Filled,
  Pin20Regular,
} from '@fluentui/react-icons';
import { nowDoingTextLimit, type NowDoingChange } from '../core/now-doing';
import { useHandStore } from './hand-session';
import { ParallelStart } from './ParallelStart';
import { api } from './api';
import { Button, useWorkspaceJournal } from './ui';
import { readLocal, writeLocal } from './workspace-state';

export function NowDoing({
  dataPath,
  hiddenIds,
}: {
  dataPath: string;
  hiddenIds?: ReadonlySet<string>;
}) {
  const { data, run, dialog, busy, navigate } = useWorkspaceJournal();
  const [conversion, setConversion] = useState<{ taskId: string; receipt?: string } | null>(null);
  const { session, store } = useHandStore(dataPath);
  const { list, readFailed, editing, saving, error } = session;
  const editFocus = useRef(false);
  const headingId = useId();

  const update = (action: NowDoingChange) => session.change(store, action);
  const entries = list?.entries.filter(entry => !hiddenIds?.has(entry.id)) ?? [];
  const switching = data.timers.some(timer => !timer.paused);
  const first = entries.find(entry => entry.id === list?.firstId);
  const ordered = first ? [first, ...entries.filter(entry => entry !== first)] : entries;
  const removed = session.removed.at(-1);
  const closeEdit = () => {
    if (editing) session.edits.delete(editing);
    session.editing = null;
    editFocus.current = false;
    session.touch();
  };
  const convert = async (id: string, title: string) => {
    const result = await run({ type: 'hand.convert', payload: { handEntryId: id, title } });
    const taskId = result.commandResult?.createdItemIds[0];
    if (taskId) setConversion({ taskId, receipt: result.undoReceipt });
  };
  const organize = () => {
    if (!conversion) return;
    const key = `journal.inbox.${dataPath}`;
    writeLocal(key, { ...readLocal(key, {}), selected: conversion.taskId, creating: false });
    navigate('inbox');
  };

  return (
    <section
      className={'now-doing' + (!ordered.length && list ? ' now-empty' : '')}
      aria-labelledby={headingId}
    >
      <div className="today-section-heading">
        <h2 id={headingId}>
          <Pin20Regular aria-hidden="true" />
          手头在做
        </h2>
      </div>
      {list ? (
        <>
          {ordered.length > 0 && (
            <ul className="now-doing-list">
              {ordered.map(entry => {
                const task = data.state.tasks.find(
                  item => item.handEntryId === entry.id && !item.deletedAt,
                );
                return (
                  <li
                    key={entry.id}
                    className={entry.id === list.firstId ? 'now-doing-first' : undefined}
                  >
                    {editing === entry.id ? (
                      <EntryForm
                        value={session.edits.get(entry.id) ?? entry.text}
                        autoFocus={editFocus.current}
                        onDraft={text => {
                          session.edits.set(entry.id, text);
                          session.touch();
                        }}
                        busy={saving}
                        label="修改正在做的记录"
                        onCancel={closeEdit}
                        onSave={text => update({ type: 'edit', id: entry.id, text })}
                      />
                    ) : (
                      <>
                        <Button
                          subtle
                          type="button"
                          className="now-doing-title"
                          disabled={saving}
                          title={
                            session.edits.has(entry.id)
                              ? '继续编辑草稿'
                              : task
                                ? '打开任务'
                                : '修改记录'
                          }
                          onClick={() => {
                            if (task) {
                              dialog({ type: 'detail', id: task.id });
                              return;
                            }
                            session.editing = entry.id;
                            editFocus.current = true;
                            session.touch();
                          }}
                        >
                          {task?.title ?? entry.text}
                          {session.edits.has(entry.id) && <small className="muted"> · 草稿</small>}
                        </Button>
                        <Button
                          type="button"
                          subtle
                          className="hand-start action-start"
                          disabled={saving || busy}
                          aria-label={`${switching ? '切换到' : '开始'} ${task?.title ?? entry.text}`}
                          title={switching ? '暂停当前计时，切换到这件事' : '开始计时'}
                          onClick={() =>
                            void run({
                              type: 'hand.start',
                              payload: { handEntryId: entry.id },
                            }).catch(() => {})
                          }
                        >
                          <Play20Filled aria-hidden="true" />
                          <span>{switching ? '切换' : '开始'}</span>
                        </Button>
                        {switching &&
                          !data.state.sessions.some(
                            record =>
                              record.handEntryId === entry.id && record.status === 'running',
                          ) && (
                            <ParallelStart
                              label={`并行计时 ${entry.text}`}
                              command={{ type: 'hand.start', payload: { handEntryId: entry.id } }}
                              disabled={saving}
                            />
                          )}
                        {!task && (
                          <Button
                            type="button"
                            subtle
                            className="hand-secondary"
                            disabled={saving || busy}
                            aria-label={`转成任务 ${entry.text}`}
                            onClick={() => void convert(entry.id, entry.text).catch(() => {})}
                          >
                            转成任务
                          </Button>
                        )}
                        <Button
                          subtle
                          type="button"
                          aria-label={`先做 ${entry.text}`}
                          aria-pressed={entry.id === list.firstId}
                          disabled={saving}
                          onClick={() => void update({ type: 'choose', id: entry.id })}
                        >
                          {entry.id === list.firstId && <Checkmark16Regular aria-hidden="true" />}
                          先做
                        </Button>
                        <Button
                          subtle
                          type="button"
                          aria-label={`移出 ${entry.text}`}
                          title="移出清单"
                          disabled={saving}
                          onClick={() =>
                            void update({
                              type: 'remove',
                              id: entry.id,
                              retainTitle: [
                                ...data.state.sessions,
                                ...data.state.deletedSessions,
                              ].some(record => record.handEntryId === entry.id),
                            })
                          }
                        >
                          <Dismiss16Regular />
                        </Button>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <EntryForm
            value={session.draft}
            onDraft={text => {
              session.draft = text;
              session.touch();
            }}
            busy={saving}
            label="现在正在做什么"
            onSave={text => update({ type: 'add', text })}
          />
          {conversion &&
            data.state.tasks.some(
              task => task.id === conversion.taskId && task.parentId === 'inbox' && !task.deletedAt,
            ) && (
              <div className="hand-undo">
                <span role="status">已转入收件箱</span>
                <Button subtle onClick={organize}>
                  改分组
                </Button>
                {conversion.receipt && (
                  <Button
                    subtle
                    disabled={busy}
                    onClick={() =>
                      void run({ type: 'history.undo', payload: { receipt: conversion.receipt } })
                        .then(() => setConversion(null))
                        .catch(() => {})
                    }
                  >
                    撤销转成任务
                  </Button>
                )}
              </div>
            )}
          {removed && (
            <div className="hand-undo">
              <span role="status" title={removed.entry.text}>
                已移出「{removed.entry.text}」
              </span>
              <Button
                subtle
                disabled={saving}
                onClick={() => void update({ type: 'restore', removal: removed })}
              >
                撤销移出
              </Button>
            </div>
          )}
          {error && (
            <p className="now-doing-error" role="alert">
              {api.nowDoing ? error : '清单未保存，请重试。'}
            </p>
          )}
        </>
      ) : readFailed ? (
        <div className="now-doing-load">
          <span role="alert">暂时无法读取清单。</span>
          <Button subtle onClick={() => void session.read(store)}>
            重试读取
          </Button>
        </div>
      ) : (
        <p className="now-doing-load muted" role="status">
          正在读取清单…
        </p>
      )}
    </section>
  );
}

function EntryForm({
  value: text,
  busy,
  label,
  onSave,
  onCancel,
  onDraft,
  autoFocus = false,
}: {
  value: string;
  onDraft: (text: string) => void;
  autoFocus?: boolean;
  busy: boolean;
  label: string;
  onSave: (text: string) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const composing = useRef(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || composing.current || !text.trim()) return;
    void onSave(text);
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.stopPropagation();
      if (
        composing.current ||
        event.nativeEvent.isComposing ||
        event.nativeEvent.keyCode === 229 ||
        event.repeat
      )
        event.preventDefault();
    }
    if (
      event.key === 'Escape' &&
      onCancel &&
      !busy &&
      !composing.current &&
      !event.nativeEvent.isComposing
    ) {
      event.stopPropagation();
      onCancel();
    }
  }

  return (
    <form className="now-doing-form" onSubmit={submit}>
      <input
        aria-label={label}
        placeholder={onCancel ? '修改正在做的记录' : '记一件手头的事…'}
        value={text}
        maxLength={nowDoingTextLimit}
        autoComplete="off"
        autoFocus={autoFocus}
        readOnly={busy}
        onChange={event => onDraft(event.target.value)}
        onKeyDown={handleKey}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          composing.current = false;
        }}
      />
      <Button type="submit" disabled={busy || !text.trim()}>
        {onCancel ? '保存' : '添加'}
      </Button>
      {onCancel && (
        <Button subtle type="button" disabled={busy} onClick={onCancel}>
          取消
        </Button>
      )}
    </form>
  );
}
