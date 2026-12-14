import { primaryModifier, shortcutLabel } from './platform';
import React, { useEffect, useRef, useState } from 'react';
import {
  Add20Regular,
  ArrowExpand20Regular,
  ArrowMinimize20Regular,
  ChevronDown16Regular,
  Dismiss20Regular,
  History20Regular,
  Settings20Regular,
  Sparkle20Regular,
} from '@fluentui/react-icons';
import type {
  AiAssistantState,
  AiContextPreview,
  AiScope,
  AiPurpose,
} from '../core/ai-assistant-types';
import type { AiSettingsStatus } from '../core/ai-types';
import { aiErrorText } from './ai-api';
import { AiConversation, AiProposals } from './AiConversation';
import { Button, Field, useWorkspaceJournal } from './ui';
import './ai.css';

const idle: AiAssistantState = {
  id: '',
  phase: 'idle',
  text: '',
  error: null,
  context: null,
  suggestions: [],
  conversationId: '',
  scope: null,
  turns: [],
  purpose: 'general',
};
const prompts = [
  [
    '理清优先级',
    '请先询问我当前最重要的目标、时间限制和还不清楚的取舍，再结合任务的重要性、紧迫性、耗时及依赖帮我比较优先级。信息不足时继续问我，提出调整时等我逐条确认。',
  ],
  ['整理事项', '梳理这些事项的层级、重复和含糊之处，提出少量具体的整理建议，保留已有内容。'],
  [
    '拆解下一步',
    '把范围内适合开始的事项拆成清晰的小步骤，优先给出现在能做的第一步，避免过度拆分。',
  ],
  [
    '安排审视',
    '检查需要重新判断安排的原有事项。先问清截止是个人计划、外部承诺还是来源不明。对于外部或来源不明的截止，先询问来源、是否已撤销或重新协商、延期有什么后果，不能擅自移除。经我确认已失效且可撤销后，再把移除旧截止与设置回顾日作为一次完整调整供我确认。回顾日是重新判断安排的日期，不是完成期限。保留任务与已有投入，不要删除任务、不要另建回顾任务；信息不足时先询问我。',
  ],
  ['复盘投入', '根据已记录的投入与进展，总结实际推进了什么、估计与实践的差异，并建议下一步调整。'],
] as const;
type QuestionDraft = { prompt: string; scope: AiScope };
const draftStorageKey = 'journal.ai-question-drafts.v1',
  questionDrafts = new WeakMap<object, Map<string, QuestionDraft>>();
const validScope = (value: unknown): value is AiScope =>
  !!value &&
  typeof value === 'object' &&
  ['today', 'recent', 'all', 'unfinished', 'item'].includes((value as AiScope).kind) &&
  ((value as AiScope).kind !== 'item' || typeof (value as AiScope).itemId === 'string');
function draftStore(bridge: object | undefined) {
  if (!bridge) return null;
  let store = questionDrafts.get(bridge);
  if (!store) {
    store = new Map();
    try {
      const saved = JSON.parse(window.localStorage.getItem(draftStorageKey) ?? '[]');
      if (Array.isArray(saved))
        for (const entry of saved.slice(-48))
          if (
            Array.isArray(entry) &&
            typeof entry[0] === 'string' &&
            typeof entry[1]?.prompt === 'string' &&
            entry[1].prompt.length <= 4000 &&
            validScope(entry[1].scope)
          )
            store.set(entry[0], entry[1]);
    } catch {}
    questionDrafts.set(bridge, store);
  }
  return store;
}
const sameScope = (first: AiScope | null, second: AiScope) =>
  !!first &&
  first.kind === second.kind &&
  (first.kind !== 'item' || first.itemId === second.itemId);
export interface AiAssistantProps {
  itemId?: string;
  requestSequence?: number;
  initialPurpose?: AiPurpose;
  open?: boolean;
  expanded?: boolean;
  onClose: () => void;
  onSettings: () => void;
  onOpenItem?: (id: string) => void;
  onExpandChange?: (expanded: boolean) => void;
  onBusyChange?: (running: boolean) => void;
}
export function AiAssistant({
  itemId,
  requestSequence,
  initialPurpose,
  open = true,
  expanded = false,
  onClose,
  onSettings,
  onOpenItem,
  onExpandChange,
  onBusyChange,
}: AiAssistantProps) {
  const bridge = window.journalAI,
    journal = useWorkspaceJournal(),
    drafts = draftStore(bridge),
    profile = journal?.data.dataPath ?? '';
  const keyFor = (id: string) => JSON.stringify([profile, 'conversation', id]),
    legacyKey = JSON.stringify([
      profile,
      itemId ?? '',
      ...(initialPurpose === 'priorities' ? ['priorities'] : []),
    ]);
  const [draftKey, setDraftKey] = useState(legacyKey),
    [initialDraft] = useState(() => drafts?.get(legacyKey));
  const [status, setStatus] = useState<AiSettingsStatus | null>(null),
    [state, setState] = useState<AiAssistantState>(idle),
    [scope, setScope] = useState<AiScope>(
      initialDraft?.scope ?? {
        kind: itemId ? 'item' : initialPurpose === 'priorities' ? 'unfinished' : 'today',
        ...(itemId ? { itemId } : {}),
      },
    );
  const [context, setContext] = useState<AiContextPreview | null>(null),
    [contextLoading, setContextLoading] = useState(!!bridge),
    [contextError, setContextError] = useState(''),
    [contextAttempt, setContextAttempt] = useState(0);
  const [prompt, setPrompt] = useState(initialDraft?.prompt ?? ''),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [draftError, setDraftError] = useState(''),
    [loading, setLoading] = useState(!!bridge),
    [cancelling, setCancelling] = useState(false),
    [resetting, setResetting] = useState(false),
    [applying, setApplying] = useState<string | null>(null),
    [applyError, setApplyError] = useState<{ runId: string; id: string; text: string } | null>(
      null,
    );
  const [view, setView] = useState<'chat' | 'proposals'>('chat'),
    [menu, setMenu] = useState<'scope' | 'history' | null>(null),
    [scrollRequest, setScrollRequest] = useState(0);
  const stateRef = useRef(state),
    scopeRef = useRef(scope),
    submitted = useRef(''),
    authored = useRef(false),
    generatePending = useRef(false),
    cancelPending = useRef(false),
    resetPending = useRef(false),
    applyPending = useRef(false),
    alive = useRef(true),
    updates = useRef(0),
    request = useRef(0),
    composing = useRef(false);
  stateRef.current = state;
  scopeRef.current = scope;
  const saveDraft = (key: string, text: string, range: AiScope) => {
    if (!drafts) return;
    drafts.delete(key);
    drafts.set(key, { prompt: text, scope: range });
    if (drafts.size > 48) drafts.delete(drafts.keys().next().value!);
    try {
      window.localStorage.setItem(draftStorageKey, JSON.stringify([...drafts]));
      setDraftError('');
    } catch {
      setDraftError('草稿暂时只能在本次打开期间保留，无法保存到本机。');
    }
  };
  useEffect(() => {
    saveDraft(draftKey, prompt, scope);
  }, [drafts, draftKey, prompt, scope]);
  const accept = (next: AiAssistantState) => {
    if (!alive.current) return;
    const previous = stateRef.current,
      last = previous.turns.at(-1),
      turns = Array.isArray(next.turns)
        ? next.turns
        : next.phase !== 'idle' || next.text || next.suggestions.length
          ? [
              {
                id: next.id || last?.id || 'legacy',
                purpose: next.purpose ?? 'general',
                scope: next.scope ?? scopeRef.current,
                prompt: submitted.current || last?.prompt || '',
                phase: next.phase,
                text: next.text,
                error: next.error,
                repair: next.repair,
                context: next.context,
                suggestions: next.suggestions,
              },
            ]
          : [];
    const normalized = {
      ...idle,
      ...next,
      scope: next.scope ?? (turns.length ? scopeRef.current : null),
      turns,
    };
    stateRef.current = normalized;
    setState(normalized);
    if (next.conversationId) setDraftKey(keyFor(next.conversationId));
  };
  useEffect(() => {
    alive.current = true;
    if (!bridge)
      return () => {
        alive.current = false;
      };
    let valid = true;
    const before = updates.current;
    const off = bridge.onChanged(next => {
      updates.current++;
      if (!resetPending.current) accept(next);
    });
    void Promise.all([bridge.status(), bridge.get()])
      .then(([connection, result]) => {
        if (!valid) return;
        setStatus(connection);
        if (updates.current === before) {
          accept(result);
          if (!authored.current) {
            const saved = drafts?.get(keyFor(result.conversationId)) ?? initialDraft;
            if (saved) {
              setScope(saved.scope);
              setPrompt(saved.prompt);
            } else if (!itemId && validScope(result.scope)) setScope(result.scope);
          }
        }
      })
      .catch(e => {
        if (valid) setError(aiErrorText(e));
      })
      .finally(() => {
        if (valid) setLoading(false);
      });
    return () => {
      valid = false;
      alive.current = false;
      request.current++;
      off();
    };
  }, [bridge]);
  useEffect(() => {
    if (!bridge || !open) return;
    let valid = true;
    void bridge
      .status()
      .then(next => {
        if (valid) setStatus(next);
      })
      .catch(e => {
        if (valid) setError(aiErrorText(e));
      });
    return () => {
      valid = false;
    };
  }, [bridge, open]);
  const lastRequest = useRef(requestSequence);
  useEffect(() => {
    if (lastRequest.current === requestSequence) return;
    lastRequest.current = requestSequence;
    if (itemId) {
      authored.current = true;
      setScope({ kind: 'item', itemId });
      setMenu(null);
      setContextAttempt(value => value + 1);
    } else if (initialPurpose === 'priorities') {
      authored.current = true;
      setScope({ kind: 'unfinished' });
      setMenu(null);
    }
  }, [requestSequence, itemId, initialPurpose]);
  useEffect(() => {
    if (!bridge) return;
    let valid = true;
    setContextLoading(true);
    setContextError('');
    setContext(null);
    void bridge
      .context(scope)
      .then(preview => {
        if (valid) setContext(preview);
      })
      .catch(e => {
        if (valid) setContextError(aiErrorText(e));
      })
      .finally(() => {
        if (valid) setContextLoading(false);
      });
    return () => {
      valid = false;
    };
  }, [bridge, scope, contextAttempt]);
  const running = state.phase === 'running',
    scopeChanged = !!state.scope && state.turns.length > 0 && !sameScope(state.scope, scope),
    blocked = !!applying || resetting;
  useEffect(() => {
    onBusyChange?.(running);
  }, [running, onBusyChange]);
  const addPrompt = (text: string) => {
    authored.current = true;
    const next = prompt.trim() ? `${prompt}\n\n${text}` : text;
    if (next.length > 4000) {
      setError('问题最多 4000 字，请先精简后再添加建议；已有内容已保留。');
      return;
    }
    setError('');
    setPrompt(next);
    setView('chat');
  };
  const generate = async () => {
    if (
      !bridge ||
      !status?.configured ||
      !context ||
      !prompt.trim() ||
      generatePending.current ||
      running ||
      applyPending.current ||
      resetPending.current
    )
      return;
    const token = ++request.current,
      before = updates.current,
      text = prompt.trim(),
      old = stateRef.current;
    submitted.current = text;
    setScrollRequest(value => value + 1);
    setView('chat');
    generatePending.current = true;
    setPrompt('');
    setError('');
    setApplyError(null);
    setNotice(scopeChanged ? '本轮使用新范围；不会发送其他范围的对话内容。' : '');
    accept({
      ...old,
      id: `pending-${token}`,
      phase: 'running',
      text: '',
      error: null,
      repair: undefined,
      context,
      suggestions: [],
      scope,
      purpose: 'general',
      turns: [
        ...old.turns,
        {
          id: `pending-${token}`,
          scope,
          purpose: 'general',
          prompt: text,
          phase: 'running',
          text: '',
          error: null,
          context,
          suggestions: [],
        },
      ],
    });
    try {
      const result = await bridge.generate({ scope, prompt: text });
      if (alive.current && token === request.current) {
        if (updates.current === before) accept(result);
        if (result.phase === 'error' || result.phase === 'cancelled')
          setPrompt(current => current || text);
      }
    } catch (e) {
      if (alive.current && token === request.current) {
        const message = aiErrorText(e);
        setPrompt(current => current || text);
        setError(message);
        accept({
          ...stateRef.current,
          phase: 'error',
          error: null,
          turns: stateRef.current.turns.map((turn, index, list) =>
            index === list.length - 1 ? { ...turn, phase: 'error', error: message } : turn,
          ),
        });
      }
    } finally {
      if (token === request.current) generatePending.current = false;
    }
  };
  const cancel = async () => {
    if (!bridge || cancelPending.current) return;
    const token = ++request.current,
      before = updates.current;
    cancelPending.current = true;
    setCancelling(true);
    setError('');
    try {
      const result = await bridge.cancel();
      setPrompt(current => current || submitted.current);
      if (token === request.current && updates.current === before) accept(result);
    } catch (e) {
      if (alive.current) setError(aiErrorText(e));
    } finally {
      cancelPending.current = false;
      if (token === request.current) generatePending.current = false;
      if (alive.current) setCancelling(false);
    }
  };
  const changeConversation = async (id?: string) => {
    if (!bridge || running || generatePending.current || blocked || resetPending.current) return;
    saveDraft(draftKey, prompt, scope);
    const token = ++request.current;
    resetPending.current = true;
    setResetting(true);
    setError('');
    try {
      const result = await (id ? bridge.selectConversation(id) : bridge.reset());
      if (alive.current && token === request.current) {
        accept(result);
        const saved = drafts?.get(keyFor(result.conversationId));
        setPrompt(saved?.prompt ?? '');
        setScope(saved?.scope ?? result.scope ?? scopeRef.current);
        setView('chat');
        setMenu(null);
        setApplyError(null);
        submitted.current = '';
        setNotice(id ? '已打开本机保存的对话。' : '已开始新对话，原有对话保留在历史中。');
      }
    } catch (e) {
      if (alive.current) setError(aiErrorText(e));
    } finally {
      resetPending.current = false;
      if (alive.current) setResetting(false);
    }
  };
  const mutate = async (
    runId: string,
    suggestionId: string,
    values?: Record<string, string | number | null>,
  ) => {
    const current = stateRef.current,
      turn = current.turns.find(t => t.id === runId),
      suggestion = turn?.suggestions.find(s => s.id === suggestionId);
    if (
      !bridge ||
      applyPending.current ||
      running ||
      resetPending.current ||
      !turn ||
      !sameScope(turn.scope, scope) ||
      turn.phase !== 'done' ||
      suggestion?.state !== 'pending'
    )
      return false;
    const before = updates.current;
    applyPending.current = true;
    setApplying(suggestionId);
    setApplyError(null);
    try {
      const result = await (values
        ? bridge.editSuggestion({ runId, suggestionId, values, scope })
        : bridge.apply({ runId, suggestionId, scope }));
      if (updates.current === before) accept(result);
      if (alive.current) setContextAttempt(value => value + 1);
      return true;
    } catch (e) {
      if (alive.current) setApplyError({ runId, id: suggestionId, text: aiErrorText(e) });
      return false;
    } finally {
      applyPending.current = false;
      if (alive.current) setApplying(null);
    }
  };
  const undo = async (runId: string, suggestionId: string) => {
    if (!bridge?.undoSuggestion || applyPending.current || running) return;
    applyPending.current = true;
    setApplying(suggestionId);
    setApplyError(null);
    try {
      accept(await bridge.undoSuggestion({ runId, suggestionId }));
      setContextAttempt(value => value + 1);
    } catch (e) {
      setApplyError({ runId, id: suggestionId, text: aiErrorText(e) });
    } finally {
      applyPending.current = false;
      setApplying(null);
    }
  };
  const openItem = onOpenItem
    ? (id: string) => {
        setMenu(null);
        onOpenItem(id);
      }
    : undefined;
  const close = () => {
    setMenu(null);
    onClose();
  };
  const followup = state.turns.length > 0,
    retry = state.phase === 'error' || state.phase === 'cancelled',
    pending = state.turns.reduce(
      (count, turn) =>
        count +
        (!turn.repair || turn.phase === 'done'
          ? turn.suggestions.filter(s => s.state === 'pending').length
          : 0),
      0,
    );
  const proposalsProps = {
    turns: state.turns,
    scope,
    running,
    applying,
    applyError,
    onApply: (runId: string, id: string) => void mutate(runId, id),
    onEdit: (runId: string, id: string, values: Record<string, string | number | null>) =>
      mutate(runId, id, values),
    onOpenItem: openItem,
    onUndo: (runId: string, id: string) => void undo(runId, id),
  };
  return (
    <aside
      hidden={!open}
      className="ai-assistant-panel"
      data-ai-workspace="true"
      aria-label="AI 助手"
      aria-busy={blocked}
      onKeyDown={event => {
        event.stopPropagation();
        if (
          event.key !== 'Escape' ||
          event.nativeEvent.isComposing ||
          composing.current ||
          event.keyCode === 229
        )
          return;
        event.preventDefault();
        if (menu) setMenu(null);
        else if (view === 'proposals') setView('chat');
        else close();
      }}
    >
      <header className="ai-panel-header">
        <div className="ai-panel-title">
          <Sparkle20Regular />
          <strong>AI 助手</strong>
          {running && <small role="status">{state.repair ? '调整建议中' : '生成中'}</small>}
        </div>
        <div className="ai-panel-tools">
          <Button
            subtle
            aria-label="新对话"
            title="新对话"
            disabled={loading || running || blocked || !bridge?.reset}
            onClick={() => void changeConversation()}
          >
            <Add20Regular />
          </Button>
          <Button
            subtle
            aria-label="历史对话"
            title="历史对话"
            aria-expanded={menu === 'history'}
            onClick={() => setMenu(menu === 'history' ? null : 'history')}
          >
            <History20Regular />
          </Button>
          <Button subtle aria-label="AI 设置" title="AI 设置" onClick={onSettings}>
            <Settings20Regular />
          </Button>
          <Button
            subtle
            aria-label={expanded ? '收起展开布局' : '展开助手'}
            title={expanded ? '收起展开布局' : '展开助手'}
            onClick={() => onExpandChange?.(!expanded)}
          >
            {expanded ? <ArrowMinimize20Regular /> : <ArrowExpand20Regular />}
          </Button>
          <Button subtle aria-label="关闭 AI 助手" title="收起助手，生成会继续" onClick={close}>
            <Dismiss20Regular />
          </Button>
        </div>
      </header>
      {menu === 'history' && (
        <section className="ai-popover ai-history" aria-label="历史对话">
          <header>
            <strong>本机对话</strong>
            <Button subtle aria-label="关闭历史对话" onClick={() => setMenu(null)}>
              <Dismiss20Regular />
            </Button>
          </header>
          {state.conversations?.length ? (
            state.conversations.map(conversation => (
              <Button
                subtle
                key={conversation.id}
                data-conversation-id={conversation.id}
                disabled={running || blocked}
                aria-current={conversation.id === state.conversationId ? 'true' : undefined}
                onClick={() => void changeConversation(conversation.id)}
              >
                <strong>{conversation.title || '新对话'}</strong>
                <small>
                  {conversation.updatedAt
                    ? new Date(conversation.updatedAt).toLocaleDateString('zh-CN')
                    : ''}
                  {drafts?.get(keyFor(conversation.id))?.prompt ? ' · 有草稿' : ''}
                </small>
              </Button>
            ))
          ) : (
            <p className="muted">还没有保存的对话。</p>
          )}
          <small>生成中请先停止，再切换对话。</small>
        </section>
      )}
      {!bridge ? (
        <div className="ai-assistant">
          <p className="ai-unavailable">AI 助手仅在正式桌面版中可用。</p>
        </div>
      ) : (
        <div className="ai-assistant">
          {loading && <p role="status">正在读取 AI 助手…</p>}
          {!loading && !status?.configured && (
            <div className="ai-setup">
              <strong>先连接你的 AI 服务</strong>
              <p>支持兼容 OpenAI 的服务，包括 DeepSeek。</p>
              <Button primary onClick={onSettings}>
                打开 AI 设置
              </Button>
            </div>
          )}
          <div className="ai-scope-wrap">
            <Button
              subtle
              className="ai-scope-toggle"
              aria-label="查看参考范围"
              aria-expanded={menu === 'scope'}
              onClick={() => setMenu(menu === 'scope' ? null : 'scope')}
            >
              <span>参考范围</span>
              <strong>{contextLoading ? '正在读取…' : (context?.label ?? '读取失败')}</strong>
              <small>
                {context ? `${context.itemCount} 项${context.truncated ? ' · 已限量' : ''}` : ''}
              </small>
              <ChevronDown16Regular />
            </Button>
            {menu === 'scope' && (
              <section className="ai-popover ai-context" aria-label="参考范围详情">
                <header>
                  <strong>发送前确认参考范围</strong>
                  <Button subtle aria-label="关闭参考范围" onClick={() => setMenu(null)}>
                    <Dismiss20Regular />
                  </Button>
                </header>
                <Field label="使用哪些记录">
                  <select
                    aria-label="AI 分析范围"
                    disabled={running || blocked}
                    value={scope.kind}
                    onChange={e => {
                      authored.current = true;
                      setNotice('');
                      setScope({
                        kind: e.target.value as AiScope['kind'],
                        ...(e.target.value === 'item'
                          ? { itemId: scope.kind === 'item' ? scope.itemId : itemId }
                          : {}),
                      });
                    }}
                  >
                    {(itemId || scope.kind === 'item') && (
                      <option value="item">指定事项及子项</option>
                    )}
                    <option value="today">今日</option>
                    <option value="recent">最近 7 天</option>
                    <option value="unfinished">全部未完成任务</option>
                    <option value="all">全部事项</option>
                  </select>
                </Field>
                <p>
                  你的问题、此范围内的事项内容和投入记录将发送给已配置的 AI
                  服务。查看任务不会改变范围。
                </p>
                {context && (
                  <>
                    <strong>
                      {context.label} · {context.itemCount} 个事项 · {context.recordCount}{' '}
                      条投入记录
                    </strong>
                    <ul>
                      {context.items.map(item => (
                        <li key={item.id}>
                          {onOpenItem ? (
                            <Button subtle onClick={() => openItem?.(item.id)}>
                              {item.title}
                            </Button>
                          ) : (
                            <strong>{item.title}</strong>
                          )}
                          <small>{item.path}</small>
                        </li>
                      ))}
                    </ul>
                    {context.truncated && (
                      <p className="ai-limit">
                        记录较多，本轮只发送上方限量事项与相关记录。可缩小范围查看更完整的细节。
                      </p>
                    )}
                  </>
                )}
              </section>
            )}
          </div>
          {scopeChanged && (
            <p className="ai-scope-change" role="status">
              下一轮使用新范围，仅发送同范围对话；其他范围的方案仅供参考。
            </p>
          )}
          {contextError && (
            <p className="ai-error" role="alert">
              {contextError}{' '}
              <Button subtle onClick={() => setContextAttempt(value => value + 1)}>
                重新读取范围
              </Button>
            </p>
          )}
          <div className="ai-view-tabs" role="tablist" aria-label="助手视图">
            <Button
              subtle
              role="tab"
              id="ai-chat-tab"
              aria-controls="ai-chat-panel"
              aria-selected={view === 'chat'}
              onClick={() => setView('chat')}
            >
              对话
            </Button>
            <Button
              subtle
              role="tab"
              id="ai-proposals-tab"
              aria-controls="ai-proposals-panel"
              aria-selected={view === 'proposals'}
              onClick={() => setView('proposals')}
            >
              待确认 <span>{pending}</span>
            </Button>
          </div>
          {notice && (
            <p role="status" className="ai-conversation-notice">
              {notice}
            </p>
          )}
          {draftError && (
            <p role="alert" className="ai-error">
              {draftError}
            </p>
          )}
          {state.historyError && (
            <p role="alert" className="ai-error">
              {state.historyError}
            </p>
          )}
          <div
            className="ai-chat-panel"
            id="ai-chat-panel"
            role="tabpanel"
            aria-labelledby="ai-chat-tab"
            hidden={view !== 'chat'}
          >
            <AiConversation
              turns={state.turns}
              conversationId={state.conversationId}
              visible={open && view === 'chat'}
              scrollRequest={scrollRequest}
              onOpenItem={openItem}
            />
            {!state.turns.length && (
              <div className="ai-welcome">
                <Sparkle20Regular />
                <h2>从现在想理清的事开始</h2>
                <p>说说目标、时间和顾虑。可以继续追问，具体修改由你确认后应用。</p>
              </div>
            )}
          </div>
          <div
            className="ai-proposals-panel"
            id="ai-proposals-panel"
            role="tabpanel"
            aria-labelledby="ai-proposals-tab"
            hidden={view !== 'proposals'}
          >
            <AiProposals {...proposalsProps} />
          </div>
          {pending > 0 && view === 'chat' && (
            <Button subtle className="ai-pending-banner" onClick={() => setView('proposals')}>
              <Sparkle20Regular />
              <span>
                <strong>{pending} 组修改待确认</strong>
                <small>检查或编辑后，再应用到事项</small>
              </span>
              <ChevronDown16Regular />
            </Button>
          )}
          <div className="ai-compose">
            <details className="ai-quick-prompts">
              <summary>快捷建议</summary>
              <div className="ai-prompts" aria-label="AI 快捷建议">
                {prompts.map(([label, text]) => (
                  <Button
                    key={label}
                    subtle
                    title="添加到问题末尾，保留已写内容"
                    onClick={() => addPrompt(text)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </details>
            <Field label={followup ? '继续追问' : '希望 AI 帮你做什么'}>
              <textarea
                aria-label="给 AI 的问题"
                rows={2}
                maxLength={4000}
                placeholder={
                  followup ? '继续补充想法或追问…' : '例如：今天只有两小时，帮我理清安排。'
                }
                value={prompt}
                onChange={e => {
                  authored.current = true;
                  setPrompt(e.target.value);
                }}
                onCompositionStart={() => {
                  composing.current = true;
                }}
                onCompositionEnd={() => {
                  composing.current = false;
                }}
                onKeyDown={event => {
                  if (
                    event.key === 'Enter' &&
                    primaryModifier(event) &&
                    !composing.current &&
                    !event.nativeEvent.isComposing &&
                    event.keyCode !== 229
                  ) {
                    event.preventDefault();
                    void generate();
                  }
                }}
              />
            </Field>
            <div className="ai-compose-actions">
              <small>
                {running ? '可继续写下一句 · 收起后继续生成' : shortcutLabel('Ctrl+Enter 发送')}
                {!running && ' · 对话保存在本机'}
              </small>
              {running ? (
                <Button disabled={cancelling} onClick={() => void cancel()}>
                  {cancelling ? '正在停止…' : '停止生成'}
                </Button>
              ) : (
                <Button
                  primary
                  disabled={
                    loading ||
                    !status?.configured ||
                    contextLoading ||
                    !context ||
                    !prompt.trim() ||
                    blocked
                  }
                  onClick={() => void generate()}
                >
                  {retry
                    ? state.repair && followup
                      ? '继续对话'
                      : '重试生成'
                    : followup
                      ? '继续对话'
                      : '生成建议'}
                </Button>
              )}
            </div>
          </div>
          {error && (
            <p role="alert" className="ai-error">
              {error}
            </p>
          )}
        </div>
      )}
    </aside>
  );
}
