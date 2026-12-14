import type { AiScope, AiPurpose, AiConversationTurn, AiSuggestion } from './ai-assistant-types';
import type { AiMessage } from './ai-types';
export interface AiConversation {
  id: string;
  scope: AiScope | null;
  purpose?: AiPurpose;
  turns: AiConversationTurn[];
}
export interface AiConversationArchive {
  version: 2;
  currentId: string;
  conversations: AiConversation[];
}
export interface AiConversationPersistence {
  load(): AiConversation | AiConversationArchive | null;
  save(value: AiConversationArchive): void;
}
export const sameAiScope = (a: AiScope | null, b: AiScope | null) =>
  !!a && !!b && a.kind === b.kind && (a.kind !== 'item' || a.itemId === b.itemId);
export function historicalSuggestions(items: AiSuggestion[]): AiSuggestion[] {
  return items.map(s => ({ ...s, state: s.state === 'pending' ? 'historical' : s.state }));
}
/** Supply only same-scope recent turns. Each model reply is labelled with confirmed outcomes. */
export function conversationMessages(
  turns: AiConversationTurn[],
  purpose: AiPurpose = 'general',
): AiMessage[] {
  const limit = purpose === 'priorities' ? 20 : 8,
    userLimit = 4000,
    replyLimit = purpose === 'priorities' ? 1000 : 6000;
  return turns.slice(-limit).flatMap(turn => {
    const statuses = turn.suggestions
      .map(
        s =>
          `${s.label}（${s.target.slice(0, 300)}，建议内容：${s.after.slice(0, 500)}）：${s.state === 'applied' ? '已由用户确认并应用' : s.state === 'pending' ? '未应用，待用户确认' : '未应用，建议已失效'}${s.error ? `，应用失败原因：${s.error.slice(0, 1000)}` : ''}`,
      )
      .join('；');
    return [
      { role: 'user' as const, content: turn.prompt.slice(0, userLimit) },
      {
        role: 'assistant' as const,
        content: `${turn.text.slice(0, replyLimit)}${turn.text.length > replyLimit ? '\n[本轮回复已截断]' : ''}\n[上一轮结果：${statuses || '无已应用建议'}]${turn.error ? `\n[上一轮生成失败：${turn.error.slice(0, 1000)}]` : ''}`,
      },
    ];
  });
}
/** Only bounded, validated visible conversation data is restored; executable plans are never persisted. */
export function parseConversation(value: unknown): AiConversation {
  if (!value || typeof value !== 'object') throw Error('invalid conversation');
  const v = value as AiConversation;
  if (
    typeof v.id !== 'string' ||
    v.id.length > 100 ||
    !Array.isArray(v.turns) ||
    v.turns.length > 100000
  )
    throw Error('invalid conversation');
  const purpose = v.purpose ?? 'general';
  if (!['general', 'priorities'].includes(purpose)) throw Error('invalid conversation purpose');
  const scope = (s: AiScope | null) =>
    s === null ||
    (!!s &&
      ['item', 'today', 'recent', 'all', 'unfinished'].includes(s.kind) &&
      (s.kind !== 'item' || (typeof s.itemId === 'string' && s.itemId.length <= 100)));
  const contextValid = (c: AiConversationTurn['context']) =>
    c === null ||
    (!!c &&
      typeof c.label === 'string' &&
      c.label.length <= 1000 &&
      Number.isInteger(c.itemCount) &&
      c.itemCount >= 0 &&
      c.itemCount <= 100 &&
      Number.isInteger(c.recordCount) &&
      c.recordCount >= 0 &&
      c.recordCount <= 100 &&
      typeof c.truncated === 'boolean' &&
      Array.isArray(c.items) &&
      c.items.length <= 100 &&
      c.items.every(
        i =>
          !!i &&
          ['id', 'title', 'path'].every(
            k =>
              typeof (i as unknown as Record<string, unknown>)[k] === 'string' &&
              String((i as unknown as Record<string, unknown>)[k]).length <= 10000,
          ),
      ));
  if (
    !scope(v.scope) ||
    v.turns.some(
      t =>
        !t ||
        !scope(t.scope) ||
        !['general', 'priorities'].includes(t.purpose ?? 'general') ||
        typeof t.id !== 'string' ||
        t.id.length > 100 ||
        typeof t.prompt !== 'string' ||
        t.prompt.length > 4000 ||
        typeof t.text !== 'string' ||
        t.text.length > 30000 ||
        !contextValid(t.context) ||
        !['idle', 'running', 'done', 'cancelled', 'error'].includes(t.phase) ||
        (t.error !== null && (typeof t.error !== 'string' || t.error.length > 1000)) ||
        !Array.isArray(t.suggestions) ||
        t.suggestions.length > 20 ||
        t.suggestions.some(
          s =>
            !s ||
            !['pending', 'applied', 'historical'].includes(s.state) ||
            (s.runId !== undefined && (typeof s.runId !== 'string' || s.runId.length > 100)) ||
            (s.targetId !== undefined &&
              (typeof s.targetId !== 'string' || s.targetId.length > 100)) ||
            (s.reason !== undefined && (typeof s.reason !== 'string' || s.reason.length > 1000)) ||
            (s.error !== undefined && (typeof s.error !== 'string' || s.error.length > 1000)) ||
            ['id', 'label', 'target', 'before', 'after'].some(
              k =>
                typeof (s as unknown as Record<string, unknown>)[k] !== 'string' ||
                String((s as unknown as Record<string, unknown>)[k]).length > 10000,
            ),
        ),
    )
  )
    throw Error('invalid conversation');
  const cleanScope = (s: AiScope): AiScope =>
    s.kind === 'item' ? { kind: 'item', itemId: s.itemId } : { kind: s.kind };
  const validRepair = (r: AiConversationTurn['repair']) =>
    r === undefined ||
    (!!r &&
      Number.isInteger(r.attempt) &&
      r.attempt >= 1 &&
      r.attempt <= 2 &&
      r.maxAttempts === 2 &&
      typeof r.message === 'string' &&
      r.message.length <= 200);
  if (v.turns.some(t => !validRepair(t.repair))) throw Error('invalid conversation repair');
  const turns = v.turns.map(t => ({
    id: t.id,
    scope: cleanScope(t.scope),
    purpose: t.purpose ?? purpose,
    prompt: t.prompt,
    ...(t.repair ? { repair: { ...t.repair } } : {}),
    text: t.text,
    phase: t.phase === 'running' ? ('cancelled' as const) : t.phase,
    error: t.phase === 'running' ? '上次生成中断，请继续或重新提问。' : t.error,
    context: t.context
      ? {
          label: t.context.label,
          itemCount: t.context.itemCount,
          recordCount: t.context.recordCount,
          truncated: t.context.truncated,
          items: t.context.items.map(i => ({ id: i.id, title: i.title, path: i.path })),
        }
      : null,
    suggestions: t.suggestions.map(s => ({
      id: s.id,
      label: s.label,
      target: s.target,
      before: s.before,
      after: s.after,
      state: s.state === 'pending' ? ('historical' as const) : s.state,
      ...(s.error ? { error: s.error } : {}),
      ...(s.reason ? { reason: s.reason } : {}),
      ...(s.runId ? { runId: s.runId } : {}),
      ...(s.targetId ? { targetId: s.targetId } : {}),
    })),
  }));
  return { id: v.id, scope: v.scope ? cleanScope(v.scope) : null, purpose, turns };
}
