import { isImeComposing } from './ime';
import { Options20Regular } from '@fluentui/react-icons';
import { resolveCaptureParent, type CaptureDestination } from '../core/capture-destination';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useCaptureDraft } from './useCaptureDraft';
import { useCaptureWrite } from './useCaptureWrite';
import { decodeCaptureDraft, encodeCaptureDraft } from './capture-draft-storage';
import { itemTypeLabels, type ItemType } from '../core/item-kind';
import { outlineIndex, outlinePath } from '../core/outline';
import { localDate, type Snapshot, type Command } from '../core/types';
import { Button, Field, deadlineText, localDateTimeInput } from './ui';
import { DeadlineFields } from './DeadlineEditor';

export { useCaptureDraft } from './useCaptureDraft';
type Model = ReturnType<typeof useCaptureDraft>;
// Pure reminders require reviewed conversion; capture currently accepts these four kinds.
const captureTypes = ['task', 'note', 'event', 'group'] as const;
export function CapturePreview({
  model,
  data,
  parentId,
  destination = model.destination,
  onDestinationChange,
  show = true,
  showDefaultDestination = false,
  disabled = false,
  outline = false,
}: {
  outline?: boolean;
  model: Model;
  data: Snapshot;
  parentId?: string | null;
  destination?: CaptureDestination;
  onDestinationChange?: (value: CaptureDestination) => void;
  show?: boolean;
  showDefaultDestination?: boolean;
  disabled?: boolean;
}) {
  const { draft: d, setField } = model,
    [edit, setEdit] = useState(false);
  const index = useMemo(() => outlineIndex(data.state), [data.state]);
  let resolved: string | null = null,
    destinationError = '';
  try {
    resolved = resolveCaptureParent(
      data.state,
      { destination, ...(parentId !== undefined ? { parentId } : {}) },
      d,
    ).parentId;
  } catch (e) {
    destinationError = (e as Error).message;
  }
  const parent =
      destinationError ||
      (resolved
        ? outlinePath(index, resolved)
            .map(n => n.title)
            .join(' / ')
        : '不分组'),
    problems = [...model.errors, ...(destinationError ? [destinationError] : [])];
  if (!show)
    return showDefaultDestination ? (
      <small className="capture-hint">新任务默认保存到{parent}</small>
    ) : null;
  const sameBranch = outline && resolved === parentId && !destinationError && !d.parentQuery;
  const plain =
    sameBranch &&
    !edit &&
    model.tokens.length === 0 &&
    !problems.length &&
    !d.description &&
    d.itemType === 'task' &&
    Object.keys(model.persistent.overrides).length === 0;
  return (
    <fieldset className={'capture-preview' + (plain ? ' simple-draft' : '')} disabled={disabled}>
      <div className="capture-chips">
        <button
          type="button"
          className="capture-chip"
          onClick={() => setEdit(!edit)}
          aria-expanded={edit}
        >
          {itemTypeLabels[d.itemType]}
        </button>
        {onDestinationChange ? (
          <label className="capture-destination">
            <span>保存去向</span>
            <select
              aria-label="保存去向"
              value={destination}
              onChange={e => onDestinationChange(e.target.value as CaptureDestination)}
            >
              <option value="auto">自动</option>
              <option value="inbox">稍后整理</option>
              <option value="unfiled">不分组</option>
            </select>
          </label>
        ) : null}
        {!sameBranch && (
          <span className="capture-chip capture-parent" title={parent}>
            {resolved === 'inbox' ? '稍后整理 · ' : ''}
            {parent}
          </span>
        )}
        {d.tagNames.map(tag => (
          <button type="button" className="capture-chip" key={tag} onClick={() => setEdit(true)}>
            %{tag}
          </button>
        ))}
        {d.plannedDate && (
          <button type="button" className="capture-chip" onClick={() => setEdit(true)}>
            开始 · {d.plannedDate}
          </button>
        )}
        {d.dueAt && (
          <button type="button" className="capture-chip" onClick={() => setEdit(true)}>
            截止 · {deadlineText(d.dueAt)}
          </button>
        )}
        {d.remindAt && (
          <button type="button" className="capture-chip" onClick={() => setEdit(true)}>
            提醒 · {localDateTimeInput(d.remindAt).replace('T', ' ')}
          </button>
        )}
        {d.eventAt && (
          <button type="button" className="capture-chip" onClick={() => setEdit(true)}>
            事件 ·{' '}
            {d.eventAt.length === 10 ? d.eventAt : localDateTimeInput(d.eventAt).replace('T', ' ')}
            {d.eventEnd &&
              `–${localDate(d.eventEnd) === localDate(d.eventAt) ? localDateTimeInput(d.eventEnd).slice(11) : localDateTimeInput(d.eventEnd).replace('T', ' ')}`}
          </button>
        )}
        {d.estimateMinutes !== null && (
          <button type="button" className="capture-chip" onClick={() => setEdit(true)}>
            估计 · {d.estimateMinutes} 分钟
          </button>
        )}
        <button
          type="button"
          className="text-button"
          title={plain ? '修改预览' : undefined}
          aria-expanded={edit}
          onClick={() => setEdit(!edit)}
        >
          {plain ? (
            <>
              <Options20Regular aria-hidden="true" />
              <span className="draft-sr">修改预览</span>
            </>
          ) : edit ? (
            '收起预览'
          ) : (
            '修改预览'
          )}
        </button>
      </div>
      {d.itemType === 'event' && resolved !== 'inbox' && !destinationError && (
        <small className="capture-hint">记录到日历/时间线 · 分组可选</small>
      )}
      {destination !== 'auto' && d.parentQuery && (
        <small className="capture-hint">
          本次按“{destination === 'inbox' ? '稍后整理' : '不分组'}”保存，覆盖 #归属；原文保留。修改
          #路径后恢复自动。
        </small>
      )}
      {(model.tokens.length > 0 || d.description) && (
        <div className="capture-clean-title">保存名称：{d.title || '尚未填写'}</div>
      )}
      {d.description && !edit && (
        <div className="capture-body-summary">
          <small>正文 · 已保留 {d.description.split('\n').length} 行原文</small>
          <button type="button" className="text-button" onClick={() => setEdit(true)}>
            编辑正文
          </button>
        </div>
      )}
      {edit && (
        <div className="capture-editor">
          <Field label="保存名称">
            <input
              value={d.title}
              maxLength={120}
              onChange={e => setField('title', e.target.value)}
            />
          </Field>
          <Field label="记录正文（不解析语法）">
            <textarea
              aria-label="记录正文"
              rows={3}
              maxLength={2000}
              value={d.description ?? ''}
              onChange={e => setField('description', e.target.value)}
            />
          </Field>
          <div className="form-grid">
            <Field label="记录类型">
              <select
                value={d.itemType}
                onChange={e => {
                  const type = e.target.value as ItemType;
                  setField('itemType', type);
                  if (type !== 'task') {
                    setField('plannedDate', null);
                    setField('dueAt', null);
                    setField('estimateMinutes', null);
                  }
                  if (type === 'note' || type === 'group') setField('remindAt', null);
                  if (type !== 'event') {
                    setField('eventAt', null);
                    setField('eventEnd', null);
                  } else setField('eventAt', localDate(data.now));
                }}
              >
                {captureTypes.map(id => (
                  <option value={id} key={id}>
                    {itemTypeLabels[id]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="分组路径（空白按保存去向）">
              <input
                value={d.parentQuery ?? ''}
                placeholder="#项目/子项"
                onChange={e => setField('parentQuery', e.target.value || null)}
              />
            </Field>
          </div>
          <Field label="自定义标签（用 % 分隔）">
            <input
              autoComplete="off"
              value={d.tagNames.join(' %')}
              onChange={e =>
                setField(
                  'tagNames',
                  e.target.value
                    .split('%')
                    .map(t => t.trim())
                    .filter(Boolean),
                )
              }
            />
          </Field>
          {d.itemType === 'task' && (
            <>
              <div className="form-grid">
                <Field label="计划开始">
                  <input
                    type="date"
                    value={d.plannedDate ?? ''}
                    onChange={e => setField('plannedDate', e.target.value || null)}
                  />
                </Field>
                <DeadlineFields
                  value={d.dueAt?.length === 10 ? d.dueAt : localDateTimeInput(d.dueAt)}
                  onChange={v =>
                    setField('dueAt', v ? (v.length === 10 ? v : new Date(v).toISOString()) : null)
                  }
                />
              </div>
              <Field label="估计（分钟）">
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={d.estimateMinutes ?? ''}
                  onChange={e =>
                    setField('estimateMinutes', e.target.value ? Number(e.target.value) : null)
                  }
                />
              </Field>
            </>
          )}
          {d.itemType === 'event' && (
            <>
              <Field label="事件日期或时刻">
                <input
                  type={d.eventAt?.length === 10 ? 'date' : 'datetime-local'}
                  value={d.eventAt?.length === 10 ? d.eventAt : localDateTimeInput(d.eventAt)}
                  onChange={e =>
                    setField(
                      'eventAt',
                      e.target.value
                        ? e.target.value.length === 10
                          ? e.target.value
                          : new Date(e.target.value).toISOString()
                        : null,
                    )
                  }
                />
              </Field>
              <Button
                type="button"
                subtle
                onClick={() => {
                  setField(
                    'eventAt',
                    d.eventAt?.length === 10
                      ? new Date(`${d.eventAt}T09:00`).toISOString()
                      : d.eventAt
                        ? localDate(d.eventAt)
                        : localDate(data.now),
                  );
                  setField('eventEnd', null);
                }}
              >
                {d.eventAt?.length === 10 ? '添加具体时刻' : '只记录日期'}
              </Button>
              {d.eventAt?.length !== 10 && (
                <Field label="事件结束（可选）">
                  <input
                    type="datetime-local"
                    value={localDateTimeInput(d.eventEnd)}
                    onChange={e =>
                      setField(
                        'eventEnd',
                        e.target.value ? new Date(e.target.value).toISOString() : null,
                      )
                    }
                  />
                </Field>
              )}
            </>
          )}
          {d.itemType !== 'note' && d.itemType !== 'group' && (
            <Field label="提醒时刻（可选）">
              <input
                type="datetime-local"
                value={localDateTimeInput(d.remindAt)}
                onChange={e =>
                  setField(
                    'remindAt',
                    e.target.value ? new Date(e.target.value).toISOString() : null,
                  )
                }
              />
            </Field>
          )}
          {model.tokens.length > 0 && (
            <div className="literal-tokens">
              <span>误识别？保留为正文：</span>
              {model.tokens.map(t => (
                <button type="button" key={t.key} onClick={() => model.literal(t.key)}>
                  {t.raw}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {problems.map(error => (
        <p className="capture-error" role="alert" key={error}>
          {error}
        </p>
      ))}
      {model.hints.map(h => (
        <small className="capture-hint" key={h}>
          {h}
        </small>
      ))}
    </fieldset>
  );
}
export function SemanticCapture({
  data,
  run,
  parentId,
  onSaved,
  onSavingChange,
  allowStart = false,
  initialReminder,
  storageKey,
  showDefaultDestination = false,
  autoFocus = false,
  compact = false,
}: {
  compact?: boolean;
  data: Snapshot;
  run: (c: Command) => Promise<Snapshot>;
  parentId?: string | null;
  onSaved?: (s: Snapshot) => void;
  onSavingChange?: (saving: boolean) => void;
  allowStart?: boolean;
  initialReminder?: string;
  storageKey?: string;
  showDefaultDestination?: boolean;
  autoFocus?: boolean;
}) {
  const [restored] = useState(() => {
    try {
      return decodeCaptureDraft(
        storageKey ? window.localStorage.getItem(storageKey) : null,
        data.now,
      );
    } catch {
      return decodeCaptureDraft(null, data.now);
    }
  });
  const [raw, setRaw] = useState(restored.raw),
    [validation, setValidation] = useState(''),
    ref = useRef<HTMLTextAreaElement>(null);
  const key = storageKey ?? JSON.stringify(['semantic', data.dataPath, parentId ?? null]);
  const { saving, error: saveError, locked, perform, clearError } = useCaptureWrite(key),
    error = validation || saveError;
  const model = useCaptureDraft(raw, data.now, 'task', restored),
    signature = useMemo(() => encodeCaptureDraft(model.persistent), [model.persistent]);
  const live = useRef({ signature, model, onSaved, onSavingChange });
  live.current = { signature, model, onSaved, onSavingChange };
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    const consume = (event: Event) => {
      const receipt = (event as CustomEvent<{ key: string; signature: string; result: Snapshot }>)
        .detail;
      if (receipt?.key !== key || live.current.signature !== receipt.signature) return;
      setRaw('');
      live.current.model.reset();
      setValidation('');
      live.current.onSaved?.(receipt.result);
    };
    window.addEventListener('journal:capture-committed', consume);
    return () => {
      mounted.current = false;
      window.removeEventListener('journal:capture-committed', consume);
    };
  }, [key]);
  const save = async (start = false) => {
    if (locked() || !raw.trim()) return;
    if (model.errors.length) {
      setValidation(model.errors.join(' '));
      return;
    }
    setValidation('');
    onSavingChange?.(true);
    const host = window;
    try {
      const refocus = () => {
        if (
          mounted.current &&
          live.current.signature === signature &&
          (document.activeElement === document.body ||
            ref.current?.closest('form')?.contains(document.activeElement))
        )
          ref.current?.focus();
      };
      const ok = await perform(async () => {
        const result = await run({
          type: 'capture.create',
          payload: {
            destination: model.destination,
            ...(parentId !== undefined ? { parentId } : {}),
            draft: {
              ...model.draft,
              ...(initialReminder && !model.draft.remindAt
                ? { remindAt: new Date(initialReminder).toISOString() }
                : {}),
            },
            start,
          },
        });
        if (storageKey)
          try {
            if (host.localStorage.getItem(storageKey) === signature)
              host.localStorage.removeItem(storageKey);
          } catch {
            /* A successful journal write does not need web storage. */
          }
        // Re-focus only the originating editor when the user is still in it or the document body.
        refocus();
        host.dispatchEvent(
          new CustomEvent('journal:capture-committed', { detail: { key, signature, result } }),
        );
      });
      if (!ok) refocus();
    } finally {
      if (mounted.current) live.current.onSavingChange?.(false);
    }
  };
  useEffect(() => {
    if (storageKey)
      try {
        if (raw) window.localStorage.setItem(storageKey, encodeCaptureDraft(model.persistent));
        else window.localStorage.removeItem(storageKey);
      } catch {
        /* A full or unavailable UI cache must not prevent saving the actual record. */
      }
  }, [model.persistent, raw, storageKey]);
  return (
    <form
      className="semantic-capture"
      aria-label="快速添加事项"
      aria-busy={saving}
      onSubmit={e => {
        e.preventDefault();
        void save();
      }}
    >
      <textarea
        ref={ref}
        rows={Math.max(2, Math.min(6, raw.split(/\r?\n/).length))}
        autoFocus={autoFocus}
        maxLength={2000}
        value={raw}
        readOnly={saving}
        autoComplete="off"
        aria-label="快速添加事项名称"
        placeholder={compact ? '添加事项…' : '写下一件事；- 笔记，o 事件…'}
        onChange={e => {
          if (!locked()) {
            setRaw(e.target.value);
            setValidation('');
            clearError();
          }
        }}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !isImeComposing(e)) {
            e.preventDefault();
            void save();
          }
        }}
      />
      <CapturePreview
        model={model}
        data={data}
        parentId={parentId}
        onDestinationChange={model.setDestination}
        show={!!raw.trim()}
        showDefaultDestination={showDefaultDestination}
        disabled={saving}
      />
      {initialReminder && !model.draft.remindAt && (
        <p className="info-line">提醒 · {initialReminder.replace('T', ' ')}</p>
      )}
      {error && (
        <p role="alert" className="capture-error">
          {error}
        </p>
      )}
      <div className="capture-toolbar">
        <small role="status">{saving ? '正在保存…' : 'Enter 保存 · Shift+Enter 记正文'}</small>
        <div className="actions">
          <Button type="submit" disabled={saving || !raw.trim()}>
            {saving ? '正在保存…' : '保存记录'}
          </Button>
          {allowStart && model.draft.itemType === 'task' && (
            <Button
              primary
              type="button"
              disabled={saving || !raw.trim()}
              onClick={() => void save(true)}
            >
              保存并开始
            </Button>
          )}
        </div>
      </div>
      <details className="capture-syntax">
        <summary>快速记录语法</summary>
        <p>. 事项　- 笔记　o 事件</p>
        <p>#项目/子项　%自定义标签</p>
        <p>明天开始　周五17:00截止　周五16:00提醒　估计50分钟</p>
        <p>o 明天14:00-15:00 团队交流</p>
        <p>
          首行识别名称与属性，换行后的正文原样保留。日期截止包含当天，在当天结束前有效；引号中的内容保持原文。
        </p>
      </details>
    </form>
  );
}
