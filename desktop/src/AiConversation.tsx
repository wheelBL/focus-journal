import { WeekdayPicker } from './WeekdayPicker';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown16Regular, Sparkle20Regular } from '@fluentui/react-icons';
import type { AiConversationTurn, AiScope, AiSuggestion } from '../core/ai-assistant-types';
import { Button, Field, deadlineInputValue, deadlinePayload, localDateTimeInput } from './ui';

type Values = Record<string, string | number | null>;
const sameScope = (first: AiScope, second: AiScope) =>
  first.kind === second.kind && (first.kind !== 'item' || first.itemId === second.itemId);
function inline(text: string): React.ReactNode[] {
  return text
    .split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g)
    .map((part, index) =>
      part.startsWith('**') && part.endsWith('**') ? (
        <strong key={index}>{part.slice(2, -2)}</strong>
      ) : part.startsWith('`') && part.endsWith('`') ? (
        <code key={index}>{part.slice(1, -1)}</code>
      ) : (
        part
      ),
    );
}
/** A small text-only Markdown renderer: HTML and URLs never become executable nodes. */
export function AiMarkdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, '\n').split('\n'),
    blocks: React.ReactNode[] = [];
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (/^\s*```/.test(line)) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]);
      if (i < lines.length) i++;
      blocks.push(
        <pre key={i}>
          <code>{code.join('\n')}</code>
        </pre>,
      );
      continue;
    }
    const ordered = /^\s*\d+[.)]\s+/.test(line),
      bullet = /^\s*[-*+]\s+/.test(line);
    if (ordered || bullet) {
      const items: React.ReactNode[] = [],
        pattern = ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*+]\s+/;
      while (i < lines.length && pattern.test(lines[i])) {
        items.push(<li key={i}>{inline(lines[i].replace(pattern, ''))}</li>);
        i++;
      }
      blocks.push(ordered ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>);
      continue;
    }
    if (/^#{1,4}\s+/.test(line)) {
      blocks.push(<h4 key={i}>{inline(line.replace(/^#{1,4}\s+/, ''))}</h4>);
      i++;
      continue;
    }
    const paragraph: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*(?:```|\d+[.)]\s|[-*+]\s|#{1,4}\s)/.test(lines[i])
    )
      paragraph.push(lines[i++]);
    blocks.push(<p key={i}>{inline(paragraph.join('\n'))}</p>);
  }
  return <div className="ai-response-text">{blocks}</div>;
}
export function AiConversation({
  turns,
  conversationId = '',
  visible = true,
  onOpenItem,
  scrollRequest = 0,
}: {
  turns: AiConversationTurn[];
  conversationId?: string;
  visible?: boolean;
  onOpenItem?: (id: string) => void;
  scrollRequest?: number;
}) {
  const scroll = useRef<HTMLDivElement>(null),
    positions = useRef(new Map<string, { top: number; follow: boolean }>()),
    active = useRef(conversationId),
    follow = useRef(true),
    [unread, setUnread] = useState(false);
  useLayoutEffect(() => {
    const pane = scroll.current;
    if (!pane) return;
    if (active.current !== conversationId) {
      positions.current.set(active.current, { top: pane.scrollTop, follow: follow.current });
      active.current = conversationId;
      const saved = positions.current.get(conversationId);
      follow.current = saved?.follow ?? true;
      pane.scrollTop = saved?.top ?? 0;
      setUnread(false);
    }
  }, [conversationId]);
  useLayoutEffect(() => {
    if (!visible) return;
    const pane = scroll.current;
    if (!pane) return;
    if (follow.current) {
      pane.scrollTop = pane.scrollHeight;
      setUnread(false);
    } else setUnread(true);
  }, [turns, visible]);
  const priorRequest = useRef(scrollRequest);
  useLayoutEffect(() => {
    if (priorRequest.current === scrollRequest) return;
    priorRequest.current = scrollRequest;
    follow.current = true;
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
    setUnread(false);
  }, [scrollRequest]);
  return (
    <>
      <div
        ref={scroll}
        className="ai-transcript"
        aria-label="AI 对话记录"
        tabIndex={0}
        onScroll={event => {
          const pane = event.currentTarget;
          follow.current = pane.scrollHeight - pane.clientHeight - pane.scrollTop <= 40;
          positions.current.set(conversationId, { top: pane.scrollTop, follow: follow.current });
          if (follow.current) setUnread(false);
        }}
      >
        {turns.map((turn, index) => (
          <section className="ai-turn" key={turn.id || index}>
            <div className="ai-user-message">
              <strong>你</strong>
              <div>{turn.prompt || '此前的请求'}</div>
            </div>
            <section className="ai-response" aria-label="AI 建议结果">
              <header>
                <h3>
                  <Sparkle20Regular />
                  {turn.phase === 'running'
                    ? turn.repair
                      ? `正在调整建议（${turn.repair.attempt}/${turn.repair.maxAttempts}）`
                      : '正在生成建议'
                    : 'AI 助手'}
                </h3>
                <span role="status">
                  {turn.phase === 'running'
                    ? turn.repair
                      ? '校验与修正中'
                      : '生成中…'
                    : turn.phase === 'cancelled'
                      ? '已停止'
                      : turn.phase === 'error'
                        ? turn.repair
                          ? '调整未完成'
                          : '生成未完成'
                        : ''}
                </span>
              </header>
              {turn.context && (
                <small className="ai-response-scope">
                  本轮参考：{turn.context.label} · {turn.context.itemCount} 个事项
                  {turn.context.truncated ? ' · 已截断，仅包含本轮列出的记录' : ''}
                </small>
              )}
              {turn.repair && (
                <p className="ai-repair-state" role="status">
                  {turn.phase === 'running'
                    ? turn.repair.message
                    : turn.phase === 'done'
                      ? turn.suggestions.length
                        ? '已调整建议，请核对修改后逐条确认。'
                        : '已重新分析，请查看下方说明。'
                      : turn.phase === 'cancelled'
                        ? '建议调整已停止，已收到的内容保留。'
                        : '已尝试调整建议；可补充目标或约束后继续对话。'}
                </p>
              )}
              {turn.text ? (
                <AiMarkdown text={turn.text} />
              ) : turn.phase === 'running' ? (
                <p className="muted">正在等待服务响应…</p>
              ) : null}
              {turn.error && turn.phase !== 'running' && (
                <p role="alert" className="ai-error">
                  {turn.error}
                </p>
              )}
              {onOpenItem && !!turn.context?.items.length && (
                <details className="ai-turn-references">
                  <summary>查看本轮参考事项</summary>
                  <div>
                    {turn.context.items.map(item => (
                      <Button subtle key={item.id} onClick={() => onOpenItem(item.id)}>
                        {item.title}
                      </Button>
                    ))}
                  </div>
                </details>
              )}
            </section>
          </section>
        ))}
      </div>
      {unread && visible && (
        <Button
          subtle
          className="ai-latest"
          onClick={() => {
            follow.current = true;
            if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
            setUnread(false);
          }}
        >
          回到最新 <ChevronDown16Regular />
        </Button>
      )}
    </>
  );
}
const fieldNames: Record<string, string> = {
  title: '名称',
  description: '说明',
  plannedDate: '计划开始',
  date: '日期',
  dueAt: '截止时间',
  estimateMinutes: '初始估计（分钟）',
  remainingMinutes: '剩余估计（分钟）',
  reason: '原因',
  value: '修改值',
  name: '标签',
  at: '提醒时间',
  remindAt: '提醒时间',
  eventAt: '开始时间',
  eventEnd: '结束时间',
  nextDate: '下次审视日期',
  outcome: '复盘结果',
  adjustment: '后续调整',
};
interface ProposalProps {
  turn: AiConversationTurn;
  suggestion: AiSuggestion;
  scope: AiScope;
  running: boolean;
  applying: string | null;
  applyError: { runId: string; id: string; text: string } | null;
  onApply: (runId: string, id: string) => void;
  onEdit: (runId: string, id: string, values: Values) => Promise<boolean>;
  onUndo?: (runId: string, id: string) => void;
  onOpenItem?: (id: string) => void;
}
function Proposal({
  turn,
  suggestion,
  scope,
  running,
  applying,
  applyError,
  onApply,
  onEdit,
  onUndo,
  onOpenItem,
}: ProposalProps) {
  const [expanded, setExpanded] = useState(suggestion.state !== 'applied'),
    [editing, setEditing] = useState(false),
    [values, setValues] = useState<Record<string, string>>({}),
    [precisions, setPrecisions] = useState<Record<string, 'date' | 'datetime-local'>>({});
  const runId = suggestion.runId ?? turn.id,
    applied = suggestion.state === 'applied',
    eligible = sameScope(turn.scope, scope) && turn.phase === 'done',
    busy = !!applying || running;
  useEffect(() => {
    if (applied) {
      setExpanded(false);
      setEditing(false);
    }
  }, [applied]);
  const fieldLabel = (key: string) => suggestion.editableLabels?.[key] ?? fieldNames[key] ?? key;
  const fieldKind = (key: string) =>
    key === 'dueAt' || fieldLabel(key) === '截止时间'
      ? 'deadline'
      : ['date', 'plannedDate', 'nextDate', 'review.nextDate', 'rule.until'].includes(key) ||
          fieldLabel(key) === '计划开始'
        ? 'date'
        : ['at', 'remindAt', 'eventAt', 'eventEnd'].includes(key)
          ? 'instant'
          : 'text';
  const startEdit = () => {
    const initial: Record<string, string> = {},
      precision: Record<string, 'date' | 'datetime-local'> = {};
    for (const [key, value] of Object.entries(suggestion.editable ?? {})) {
      const kind = fieldKind(key);
      initial[key] =
        value === null
          ? ''
          : kind === 'instant'
            ? localDateTimeInput(String(value))
            : kind === 'deadline'
              ? deadlineInputValue(String(value))
              : String(value);
      if (kind === 'deadline')
        precision[key] =
          typeof value === 'string' && value.includes('T') ? 'datetime-local' : 'date';
    }
    setValues(initial);
    setPrecisions(precision);
    setEditing(true);
  };
  const hiddenField = (key: string) =>
    (key.startsWith('rule.') && key !== 'rule.enabled' && values['rule.enabled'] === '否') ||
    (key === 'minutes' && values.selected === '否');
  const save = async () => {
    const next: Values = {};
    for (const [key, original] of Object.entries(suggestion.editable ?? {})) {
      if (hiddenField(key)) continue;
      const value = values[key] ?? '',
        kind = fieldKind(key);
      const initial =
        original === null
          ? ''
          : kind === 'instant'
            ? localDateTimeInput(String(original))
            : kind === 'deadline'
              ? deadlineInputValue(String(original))
              : String(original);
      if (value === initial) continue;
      next[key] =
        !value && (original === null || kind !== 'text' || typeof original === 'number')
          ? null
          : typeof original === 'number'
            ? Number(value)
            : kind === 'instant'
              ? new Date(value).toISOString()
              : kind === 'deadline'
                ? deadlinePayload(value)
                : value;
    }
    if (await onEdit(runId, suggestion.id, next)) setEditing(false);
  };
  const editorField = (key: string, original: string | number | null) => {
    if (hiddenField(key)) return null;
    if (key === 'rule.weekdays') {
      const days = (values[key] ?? '')
        .split(/[,，]/)
        .map(d => d.trim())
        .filter(Boolean)
        .map(Number);
      return (
        <WeekdayPicker
          key={key}
          days={days}
          label="建议的每周安排"
          disabled={busy}
          onChange={days => setValues(current => ({ ...current, [key]: days.join(',') }))}
        />
      );
    }
    const kind = fieldKind(key),
      type =
        key === 'rule.time'
          ? 'time'
          : key === 'minutes' || typeof original === 'number'
            ? 'number'
            : kind === 'date'
              ? 'date'
              : kind === 'instant'
                ? 'datetime-local'
                : kind === 'deadline'
                  ? (precisions[key] ?? 'date')
                  : 'text';
    return (
      <Field
        label={fieldLabel(key)}
        key={key}
        hint={
          kind === 'deadline' && type === 'date'
            ? '该日零点前；留空清除截止'
            : kind === 'instant'
              ? '使用本地时间'
              : undefined
        }
      >
        {key === 'selected' || key === 'rule.enabled' ? (
          <select
            aria-label={`编辑 ${suggestion.label} ${fieldLabel(key)}`}
            value={values[key] ?? ''}
            disabled={busy}
            onChange={event => setValues(current => ({ ...current, [key]: event.target.value }))}
          >
            <option value="是">是</option>
            <option value="否">否</option>
          </select>
        ) : (
          <>
            {kind === 'deadline' && (
              <select
                aria-label={`编辑 ${suggestion.label} ${fieldLabel(key)}精度`}
                value={type}
                disabled={busy}
                onChange={event => {
                  const precision = event.target.value as 'date' | 'datetime-local';
                  setPrecisions(current => ({ ...current, [key]: precision }));
                  setValues(current => ({
                    ...current,
                    [key]: current[key]
                      ? precision === 'date'
                        ? current[key].slice(0, 10)
                        : current[key].includes('T')
                          ? current[key]
                          : `${current[key]}T00:00`
                      : '',
                  }));
                }}
              >
                <option value="date">日期</option>
                <option value="datetime-local">精确时间</option>
              </select>
            )}
            <input
              aria-label={`编辑 ${suggestion.label} ${fieldLabel(key)}`}
              type={type}
              step={typeof original === 'number' ? 'any' : undefined}
              value={values[key] ?? ''}
              disabled={busy}
              onChange={event => setValues(current => ({ ...current, [key]: event.target.value }))}
            />
          </>
        )}
      </Field>
    );
  };
  const error =
    applyError?.runId === runId && applyError.id === suggestion.id
      ? applyError.text
      : suggestion.error;
  return (
    <article
      className={`ai-suggestion ${applied ? 'is-applied' : suggestion.state === 'historical' ? 'is-historical' : ''}`}
      data-suggestion-id={suggestion.id}
      onKeyDown={event => {
        if (
          event.key === 'Escape' &&
          editing &&
          !event.nativeEvent.isComposing &&
          event.keyCode !== 229
        ) {
          event.preventDefault();
          event.stopPropagation();
          setEditing(false);
        }
      }}
    >
      <header>
        <div>
          {suggestion.targetId && onOpenItem ? (
            <Button
              subtle
              className="ai-proposal-target"
              onClick={() => onOpenItem(suggestion.targetId!)}
            >
              {suggestion.target}
            </Button>
          ) : (
            <p>{suggestion.target}</p>
          )}
          <h4>{suggestion.label}</h4>
        </div>
        {applied ? (
          <span className="ai-applied" role="status">
            已应用
          </span>
        ) : suggestion.state === 'historical' ? (
          <span className="ai-historical">历史建议 · 仅供参考</span>
        ) : (
          <span className="ai-proposal-state">待确认</span>
        )}
      </header>
      {applied && !expanded ? (
        <div className="ai-applied-summary">
          <span>已更新 · {suggestion.label}</span>
          <Button subtle onClick={() => setExpanded(true)}>
            查看修改
          </Button>
          {suggestion.canUndo && onUndo && (
            <Button
              subtle
              disabled={busy}
              aria-label={`撤销 ${suggestion.label}`}
              onClick={() => onUndo(runId, suggestion.id)}
            >
              撤销
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="ai-change">
            <div>
              <span>修改前</span>
              <pre>{suggestion.before || '无'}</pre>
            </div>
            <div>
              <span>修改后</span>
              <pre>{suggestion.after || '无'}</pre>
            </div>
          </div>
          {editing && (
            <form
              className="ai-proposal-editor"
              onSubmit={event => {
                event.preventDefault();
                void save();
              }}
            >
              <p>保存后会重新校验并更新预览；仍需确认应用。</p>
              {Object.entries(suggestion.editable ?? {}).map(([key, original]) =>
                editorField(key, original),
              )}
              <div className="actions">
                <Button subtle type="button" disabled={busy} onClick={() => setEditing(false)}>
                  取消编辑
                </Button>
                <Button type="submit" disabled={busy}>
                  保存建议
                </Button>
              </div>
            </form>
          )}
          {suggestion.reason && (
            <details className="ai-suggestion-reason">
              <summary>为什么这样调整</summary>
              <p>{suggestion.reason}</p>
            </details>
          )}
          {!eligible && suggestion.state === 'pending' && (
            <p className="ai-historical ai-proposal-warning">
              当前参考范围不同，不能应用。请先切回本轮范围。
            </p>
          )}
          <div className="ai-proposal-actions">
            {applied ? (
              <>
                <Button subtle onClick={() => setExpanded(false)}>
                  收起
                </Button>
                {suggestion.canUndo && onUndo && (
                  <Button
                    disabled={busy}
                    aria-label={`撤销 ${suggestion.label}`}
                    onClick={() => onUndo(runId, suggestion.id)}
                  >
                    撤销修改
                  </Button>
                )}
              </>
            ) : suggestion.state === 'pending' ? (
              <>
                {suggestion.editable && (
                  <Button subtle disabled={busy || !eligible || editing} onClick={startEdit}>
                    编辑建议
                  </Button>
                )}
                <Button
                  primary
                  disabled={busy || !eligible || editing}
                  aria-label={`确认应用 ${suggestion.label}`}
                  onClick={() => onApply(runId, suggestion.id)}
                >
                  {applying === suggestion.id ? '正在处理…' : '应用修改'}
                </Button>
              </>
            ) : null}
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="ai-error">
          {error}
        </p>
      )}
    </article>
  );
}
export function AiProposals(
  props: Omit<ProposalProps, 'turn' | 'suggestion'> & { turns: AiConversationTurn[] },
) {
  const proposals = props.turns.flatMap(turn =>
    !turn.repair || turn.phase === 'done'
      ? turn.suggestions.map(suggestion => ({ turn, suggestion }))
      : [],
  );
  return (
    <div className="ai-proposals">
      <div className="ai-proposals-intro">
        <h2>检查后，再更新事项</h2>
        <p>方案跨轮保留。只有点击“应用修改”才会生效。</p>
      </div>
      {proposals.length ? (
        proposals.map(({ turn, suggestion }) => (
          <Proposal
            {...props}
            key={`${turn.id}:${suggestion.id}`}
            turn={turn}
            suggestion={suggestion}
          />
        ))
      ) : (
        <div className="ai-proposal-empty">
          <Sparkle20Regular />
          <h3>还没有待确认方案</h3>
          <p>先在对话里说明目标和约束，收到的修改建议会保留在这里。</p>
        </div>
      )}
    </div>
  );
}
