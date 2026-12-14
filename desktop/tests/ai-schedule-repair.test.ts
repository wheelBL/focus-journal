import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AiAssistantService } from '../core/ai-assistant-service';
import { buildAiContext, buildAiPlan, planStillCurrent } from '../core/ai-assistant';
import { JournalService } from '../core/service';
import { emptyState, type JournalState, type Command } from '../core/types';
import type { AiCompletionRequest } from '../core/ai-types';
class Store {
  path = 'synthetic';
  state = emptyState();
  load() {
    return structuredClone(this.state);
  }
  save(s: JournalState) {
    this.state = structuredClone(s);
  }
  close() {}
}
const clock = { now: () => Date.parse('2026-11-03T00:00:00Z'), monotonic: () => 0 },
  connection = {
    baseUrl: 'https://synthetic.invalid/v1',
    model: 'mock',
    apiKey: 'synthetic-secret',
  };
const reply = (commands: Command[]) => ({
  text: '建议',
  finishReason: 'tool_calls',
  toolCalls: [
    {
      id: 'mock',
      name: 'propose_changes',
      arguments: JSON.stringify({
        summary: '',
        changes: commands.map(command => ({
          command,
          reason: '已确认个人计划失效，明天重新判断。',
        })),
      }),
    },
  ],
});
function fixture() {
  const journal = new JournalService(new Store(), clock);
  const root = journal
    .execute({ type: 'outline.create', payload: { kind: 'task', title: '范围', parentId: null } })
    .state.tasks.at(-1)!.id;
  const id = journal
    .execute({
      type: 'task.save',
      payload: { title: '排期', parentId: root, plannedDate: '2026-11-04', dueAt: '2026-11-06' },
    })
    .state.tasks.at(-1)!.id;
  return { journal, root, id };
}
const bad = (id: string): Command => ({
    type: 'outline.patch',
    payload: { id, field: 'plannedDate', value: '2026-11-10' },
  }),
  good = (id: string): Command => ({
    type: 'task.plan',
    payload: { id, date: '2026-11-10', dueAt: '2026-11-12' },
  });
test('invalid date is repaired using atomic plan, with indexed context and no writes before confirmation', async () => {
  const { journal, root, id } = fixture(),
    requests: AiCompletionRequest[] = [];
  let calls = 0;
  const a = new AiAssistantService(
    journal,
    async () => connection,
    async (_c, r) => {
      requests.push(structuredClone({ ...r, signal: undefined, onDelta: undefined }));
      return reply([++calls === 1 ? bad(id) : good(id)]);
    },
  );
  const before = journal.exportJson();
  const state = await a.generate({
    scope: { kind: 'item', itemId: root },
    purpose: 'priorities',
    prompt: '开始改为10日，截止改为12日',
  });
  assert.equal(state.phase, 'done');
  assert.equal(calls, 2);
  assert.equal(journal.exportJson(), before);
  assert.equal(state.repair?.attempt, 1);
  const feedback = requests[1].messages.at(-1)!.content;
  for (const part of ['第 1 条', '排期', '2026-11-04', '2026-11-06', '2026-11-10', 'task.plan'])
    assert.ok(feedback.includes(part), part);
  assert.ok(feedback.includes(id));
  assert.ok(!state.repair?.message.includes(id));
  assert.equal(state.suggestions.length, 1);
  assert.match(state.suggestions[0].after, /2026-11-10/);
  a.apply({ runId: state.id, suggestionId: '1' });
  const task = journal.snapshot().state.tasks.find(t => t.id === id)!;
  assert.equal(task.plannedDate, '2026-11-10');
  assert.equal(task.dueAt, '2026-11-12');
  journal.shutdown();
});
test('repeated invalid proposals stop after two corrections and failure is supplied to next turn', async () => {
  const { journal, root, id } = fixture(),
    requests: AiCompletionRequest[] = [];
  let calls = 0;
  const a = new AiAssistantService(
    journal,
    async () => connection,
    async (_c, r) => {
      requests.push(structuredClone({ ...r, signal: undefined, onDelta: undefined }));
      return ++calls <= 3
        ? reply([bad(id)])
        : { text: '我会先核对日期', finishReason: 'stop', toolCalls: [] };
    },
  );
  const before = journal.exportJson(),
    first = await a.generate({ scope: { kind: 'item', itemId: root }, prompt: '安排' });
  assert.equal(first.phase, 'error');
  assert.equal(calls, 3);
  assert.equal(first.repair?.attempt, 2);
  assert.match(first.error ?? '', /第 1 条.*2026-11-06/);
  assert.equal(journal.exportJson(), before);
  await a.generate({ scope: { kind: 'item', itemId: root }, prompt: '请解决' });
  assert.ok(
    requests[3].messages.some(
      m => m.content.includes('上一轮生成失败') && m.content.includes('2026-11-06'),
    ),
  );
  journal.shutdown();
});
test('atomic and individual date edits cannot duplicate; scope guard catches cascade and added edges', () => {
  const { journal, root, id } = fixture(),
    other = journal
      .execute({
        type: 'task.save',
        payload: { title: '范围外', parentId: null, dueAt: '2026-11-08' },
      })
      .state.tasks.at(-1)!.id;
  const s = journal.snapshot(),
    ctx = buildAiContext(s, { kind: 'item', itemId: root }),
    proposal = (commands: Command[]) => ({
      summary: '',
      changes: commands.map(command => ({ command, reason: '已确认个人计划失效，明天重新判断。' })),
    });
  assert.throws(
    () =>
      buildAiPlan(
        proposal([
          good(id),
          { type: 'outline.patch', payload: { id, field: 'dueAt', value: '2026-11-13' } },
        ]),
        ctx,
      ),
    /重复/,
  );
  journal.execute({ type: 'dependency.set', payload: { id: other, predecessorIds: [id] } });
  const fresh = buildAiContext(journal.snapshot(), { kind: 'item', itemId: root });
  assert.throws(() => buildAiPlan(proposal([good(id)]), fresh), /范围/);
  journal.shutdown();
});
test('cancel during correction stops without retry or modification', async () => {
  const { journal, root, id } = fixture();
  let notify: () => void = () => {},
    calls = 0;
  const started = new Promise<void>(r => {
    notify = r;
  });
  const a = new AiAssistantService(
    journal,
    async () => connection,
    async (_c, r) => {
      calls++;
      if (calls === 1) return reply([bad(id)]);
      notify();
      return new Promise(resolve => {
        r.signal!.addEventListener('abort', () => resolve(reply([good(id)])), { once: true });
      });
    },
  );
  const before = journal.exportJson(),
    pending = a.generate({ scope: { kind: 'item', itemId: root }, prompt: '安排' });
  await started;
  a.cancel();
  const result = await pending;
  assert.equal(result.phase, 'cancelled');
  assert.equal(calls, 2);
  assert.equal(journal.exportJson(), before);
  journal.shutdown();
});
test('repair feedback and persisted failure redact secret from scoped title', async () => {
  const { journal, root, id } = fixture();
  journal.execute({
    type: 'outline.patch',
    payload: { id, field: 'title', value: `测试 ${connection.apiKey}` },
  });
  const requests: AiCompletionRequest[] = [],
    saved: string[] = [];
  const a = new AiAssistantService(
    journal,
    async () => connection,
    async (_c, r) => {
      requests.push(r);
      return reply([bad(id)]);
    },
    () => {},
    undefined,
    { load: () => null, save: v => saved.push(JSON.stringify(v)) },
  );
  const result = await a.generate({ scope: { kind: 'item', itemId: root }, prompt: '安排' });
  assert.equal(result.phase, 'error');
  assert.ok(!String(result.error).includes(connection.apiKey));
  assert.ok(
    requests
      .slice(1)
      .every(r => !r.messages.slice(-2).some(m => m.content.includes(connection.apiKey))),
  );
  assert.ok(saved.every(v => !v.includes(connection.apiKey)));
  journal.shutdown();
});

test('atomic plan preserves recorded effort and previews linked schedule shifts', async () => {
  const { journal, root, id } = fixture();
  const successor = journal
    .execute({
      type: 'task.save',
      payload: { title: '后续', parentId: root, plannedDate: '2026-11-06', dueAt: '2026-11-08' },
    })
    .state.tasks.at(-1)!.id;
  journal.execute({ type: 'dependency.set', payload: { id: successor, predecessorIds: [id] } });
  journal.execute({
    type: 'session.manual',
    payload: { taskId: id, date: '2026-11-02', minutes: 25, summary: '已有记录' },
  });
  const original = structuredClone(journal.snapshot().state.sessions),
    a = new AiAssistantService(
      journal,
      async () => connection,
      async () => reply([good(id)]),
    );
  const result = await a.generate({
    scope: { kind: 'item', itemId: root },
    prompt: '同时调整日期',
  });
  assert.match(result.suggestions[0].after, /后续.*计划/);
  a.apply({ runId: result.id, suggestionId: '1' });
  const s = journal.snapshot().state;
  assert.deepEqual(s.sessions, original);
  assert.equal(s.tasks.find(t => t.id === successor)?.dueAt, '2026-11-14');
  assert.equal(s.tasks.find(t => t.id === successor)?.plannedDate, '2026-11-12');
  journal.shutdown();
});
test('atomic plan detects newly added external dependency and prior predecessor conflicts', () => {
  const { journal, root, id } = fixture(),
    outside = journal
      .execute({
        type: 'task.save',
        payload: { title: '外部', parentId: null, dueAt: '2026-11-08' },
      })
      .state.tasks.at(-1)!.id,
    context = buildAiContext(journal.snapshot(), { kind: 'item', itemId: root }),
    entry = buildAiPlan({ summary: '', changes: [{ command: good(id) }] }, context).entries[0];
  journal.execute({ type: 'dependency.set', payload: { id: outside, predecessorIds: [id] } });
  assert.equal(planStillCurrent(entry, journal.snapshot()), false);
  journal.execute({ type: 'dependency.set', payload: { id: outside, predecessorIds: [] } });
  journal.execute({ type: 'dependency.set', payload: { id, predecessorIds: [outside] } });
  const fresh = buildAiContext(journal.snapshot(), { kind: 'item', itemId: root });
  assert.throws(() =>
    buildAiPlan(
      {
        summary: '',
        changes: [
          {
            command: {
              type: 'task.plan',
              payload: { id, date: '2026-11-05', dueAt: '2026-11-07' },
            },
          },
        ],
      },
      fresh,
    ),
  );
  journal.shutdown();
});

test('repair usage is summed across provider calls and specific progress is bounded', async () => {
  const { journal, root, id } = fixture(),
    events: any[] = [],
    usage: any[] = [];
  let calls = 0;
  const a = new AiAssistantService(
    journal,
    async () => connection,
    async () => ({
      ...reply([++calls === 1 ? bad(id) : good(id)]),
      usage: { promptTokens: calls * 10, completionTokens: calls, totalTokens: calls * 11 },
    }),
    () => {},
    r => usage.push(r),
  );
  a.subscribe(s => events.push(s));
  const result = await a.generate({ scope: { kind: 'item', itemId: root }, prompt: '安排' });
  assert.deepEqual(usage.at(-1).usage, { promptTokens: 30, completionTokens: 3, totalTokens: 33 });
  const progress = events.find(v => v.phase === 'running' && v.repair);
  assert.match(progress.repair.message, /排期.*2026-11-06/);
  assert.ok(progress.repair.message.length <= 200);
  assert.equal(result.phase, 'done');
  journal.shutdown();
});
test('subsequent turn contains an application failure reason', async () => {
  const { journal, root, id } = fixture(),
    requests: AiCompletionRequest[] = [];
  let calls = 0;
  const a = new AiAssistantService(
    journal,
    async () => connection,
    async (_c, r) => {
      requests.push(r);
      return ++calls === 1
        ? reply([good(id)])
        : { text: '重新检查', finishReason: 'stop', toolCalls: [] };
    },
  );
  const first = await a.generate({ scope: { kind: 'item', itemId: root }, prompt: '安排' });
  journal.execute({ type: 'outline.patch', payload: { id, field: 'title', value: '已手动修改' } });
  const rejected = a.apply({ runId: first.id, suggestionId: '1' });
  assert.match(rejected.suggestions[0].error ?? '', /已经变化/);
  await a.generate({ scope: { kind: 'item', itemId: root }, prompt: '再检查' });
  assert.ok(
    requests[1].messages.some(
      m => m.content.includes('应用失败原因') && m.content.includes('已经变化'),
    ),
  );
  journal.shutdown();
});
test('late callbacks and results from cancelled repair cannot affect a new generation', async () => {
  const { journal, root, id } = fixture();
  let calls = 0,
    finish: (v: any) => void = () => {},
    oldRequest: AiCompletionRequest | undefined,
    ready: () => void = () => {};
  const started = new Promise<void>(r => {
    ready = r;
  });
  const a = new AiAssistantService(
    journal,
    async () => connection,
    async (_c, r) => {
      calls++;
      if (calls === 1) return reply([bad(id)]);
      if (calls === 2) {
        oldRequest = r;
        ready();
        return new Promise(resolve => {
          finish = resolve;
        });
      }
      return { text: '新一轮', finishReason: 'stop', toolCalls: [] };
    },
  );
  const old = a.generate({ scope: { kind: 'item', itemId: root }, prompt: '旧请求' });
  await started;
  a.cancel();
  const newer = await a.generate({ scope: { kind: 'item', itemId: root }, prompt: '新请求' });
  oldRequest!.onDelta?.({ text: '旧响应' });
  finish(reply([good(id)]));
  await old;
  const after = a.get();
  assert.equal(after.id, newer.id);
  assert.equal(after.text, '新一轮');
  assert.equal(after.repair, undefined);
  assert.equal(after.suggestions.length, 0);
  journal.shutdown();
});

test('deadline removal requires active current review or one atomic review', () => {
  const { journal, root, id } = fixture(),
    ctx = () => buildAiContext(journal.snapshot(), { kind: 'item', itemId: root }),
    plan = (commands: Command[]) =>
      buildAiPlan(
        {
          summary: '',
          changes: commands.map(command => ({
            command,
            reason: '已确认个人计划失效，明天重新判断。',
          })),
        },
        ctx(),
      ),
    clear: Command = { type: 'outline.patch', payload: { id, field: 'dueAt', value: null } },
    atomic: Command = {
      type: 'task.plan',
      payload: { id, date: '2026-11-04', dueAt: null, review: { nextDate: '2026-11-05' } },
    };
  assert.throws(() => plan([clear]), /缺少有效审视/);
  const entry = plan([atomic]).entries[0];
  assert.match(entry.view.after, /审视 2026-11-05/);
  assert.throws(
    () =>
      plan([
        {
          type: 'task.plan',
          payload: { id, date: '2026-11-04', dueAt: null, review: { nextDate: '2026-11-01' } },
        },
      ]),
    /今天或之后/,
  );
  journal.execute({
    type: 'item-review.configure',
    payload: { id, enabled: true, nextDate: '2026-11-05', interval: { unit: 'once', count: 1 } },
  });
  assert.equal(plan([clear]).entries.length, 1);
  journal.shutdown();
});
test('same-batch deadline clearance and independent review edits are rejected in either order', () => {
  const { journal, root, id } = fixture(),
    ctx = buildAiContext(journal.snapshot(), { kind: 'item', itemId: root }),
    clear: Command = {
      type: 'task.plan',
      payload: { id, date: '2026-11-04', dueAt: null, review: { nextDate: '2026-11-05' } },
    },
    disable: Command = { type: 'item-review.configure', payload: { id, enabled: false } };
  for (const commands of [
    [clear, disable],
    [disable, clear],
  ])
    assert.throws(
      () =>
        buildAiPlan(
          {
            summary: '',
            changes: commands.map(command => ({
              command,
              reason: '已确认个人计划失效，明天重新判断。',
            })),
          },
          ctx,
        ),
      /冲突/,
    );
  journal.shutdown();
});
test('AI rechecks review safeguard when confirmation occurs after review date', async () => {
  const { journal, root, id } = fixture();
  journal.execute({
    type: 'item-review.configure',
    payload: { id, enabled: true, nextDate: '2026-11-03', interval: { unit: 'once', count: 1 } },
  });
  const snap = journal.snapshot();
  let date = snap.now;
  const facade = {
    snapshot: () => ({ ...journal.snapshot(), now: date }),
    execute: (c: Command) => journal.execute(c),
  };
  const clear: Command = { type: 'outline.patch', payload: { id, field: 'dueAt', value: null } },
    a = new AiAssistantService(
      facade,
      async () => connection,
      async () => reply([clear]),
    );
  const result = await a.generate({ scope: { kind: 'item', itemId: root }, prompt: '移除截止' });
  date = '2026-11-05T00:00:00Z';
  const rejected = a.apply({ runId: result.id, suggestionId: '1' });
  assert.match(rejected.suggestions[0].error ?? '', /审视/);
  assert.equal(journal.snapshot().state.tasks.find(t => t.id === id)?.dueAt, '2026-11-06');
  journal.shutdown();
});
test('atomic removal and review confirmation saves both together preserving effort', async () => {
  const { journal, root, id } = fixture();
  journal.execute({
    type: 'session.manual',
    payload: { taskId: id, date: '2026-11-02', minutes: 20, summary: '历史' },
  });
  const sessions = structuredClone(journal.snapshot().state.sessions),
    command: Command = {
      type: 'task.plan',
      payload: { id, date: '2026-11-04', dueAt: null, review: { nextDate: '2026-11-05' } },
    },
    a = new AiAssistantService(
      journal,
      async () => connection,
      async () => reply([command]),
    );
  const state = await a.generate({
    scope: { kind: 'item', itemId: root },
    prompt: '取消截止，明天审视',
  });
  assert.equal(state.phase, 'done');
  assert.equal(journal.snapshot().state.tasks.find(t => t.id === id)?.dueAt, '2026-11-06');
  a.apply({ runId: state.id, suggestionId: '1' });
  const result = journal.snapshot().state,
    task = result.tasks.find(t => t.id === id)!;
  assert.equal(task.dueAt, null);
  assert.equal(task.reviewSchedule?.nextDate, '2026-11-05');
  assert.deepEqual(result.sessions, sessions);
  journal.shutdown();
});

test('atomic review preserves cadence unless requested and rejects fixed weekdays', () => {
  const { journal, root, id } = fixture();
  journal.execute({
    type: 'item-review.configure',
    payload: { id, enabled: true, nextDate: '2026-11-05', interval: { unit: 'weeks', count: 3 } },
  });
  const command: Command = {
      type: 'task.plan',
      payload: {
        id,
        date: '2026-11-04',
        dueAt: null,
        review: { nextDate: '2026-11-06', interval: { unit: 'days', count: 1 } },
      },
    },
    raw = { summary: '', changes: [{ command, reason: '个人计划已失效，安排回顾。' }] };
  const entry = buildAiPlan(raw, buildAiContext(journal.snapshot(), { kind: 'item', itemId: root }))
    .entries[0];
  assert.deepEqual((entry.command.payload as any).review.interval, { unit: 'weeks', count: 3 });
  assert.throws(
    () =>
      buildAiPlan(
        raw,
        buildAiContext(
          journal.snapshot(),
          { kind: 'item', itemId: root },
          { fixedReviewWeekday: true },
        ),
      ),
    /不支持固定星期几/,
  );
  journal.shutdown();
});

test('deadline removal preview explicitly shows retained review and recurrence', () => {
  const { journal, root, id } = fixture();
  journal.execute({
    type: 'item-review.configure',
    payload: { id, enabled: true, nextDate: '2026-11-05', interval: { unit: 'weeks', count: 2 } },
  });
  const ctx = buildAiContext(journal.snapshot(), { kind: 'item', itemId: root });
  for (const command of [
    { type: 'outline.patch', payload: { id, field: 'dueAt', value: null } },
    { type: 'task.plan', payload: { id, date: '2026-11-04', dueAt: null } },
  ]) {
    const entry = buildAiPlan(
      { summary: '', changes: [{ command, reason: '已确认个人计划失效，明天重新判断。' }] },
      ctx,
    ).entries[0];
    assert.match(entry.view.after, /保留审视.*2026-11-05.*每 2 周/);
  }
  journal.shutdown();
});

test('clearance requires nonempty explanation without adding that requirement to other edits', () => {
  const { journal, root, id } = fixture(),
    ctx = buildAiContext(journal.snapshot(), { kind: 'item', itemId: root }),
    clear = {
      type: 'task.plan',
      payload: { id, date: '2026-11-04', dueAt: null, review: { nextDate: '2026-11-05' } },
    };
  for (const reason of [undefined, '   '])
    assert.throws(
      () =>
        buildAiPlan(
          {
            summary: '',
            changes: [{ command: clear, ...(reason !== undefined ? { reason } : {}) }],
          },
          ctx,
        ),
      /需说明理由/,
    );
  assert.equal(
    buildAiPlan({ summary: '', changes: [{ command: good(id) }] }, ctx).entries.length,
    1,
  );
  journal.shutdown();
});
test('confirmed obsolete personal deadline can be proposed atomically without literal removal request', async () => {
  const { journal, root, id } = fixture(),
    requests: AiCompletionRequest[] = [];
  let calls = 0;
  const a = new AiAssistantService(
    journal,
    async () => connection,
    async (_c, r) => {
      requests.push(r);
      if (++calls === 1)
        return { text: '原截止来自个人计划，还是外部承诺？', finishReason: 'stop', toolCalls: [] };
      return reply([
        {
          type: 'task.plan',
          payload: { id, date: '2026-11-04', dueAt: null, review: { nextDate: '2026-11-06' } },
        },
      ]);
    },
  );
  await a.generate({
    scope: { kind: 'item', itemId: root },
    purpose: 'priorities',
    prompt: '原定时间过了，帮我判断',
  });
  const result = await a.generate({
    scope: { kind: 'item', itemId: root },
    purpose: 'priorities',
    prompt: '只是我自己的旧计划，已经失去意义，下周再判断是否值得做。',
  });
  assert.equal(result.phase, 'done');
  assert.equal(result.suggestions[0].state, 'pending');
  assert.ok(requests[1].messages.some(m => m.content.includes('自己的旧计划')));
  assert.match(requests[1].messages[0].content, /外部承诺或来源不明时询问/);
  assert.equal(journal.snapshot().state.tasks.find(t => t.id === id)?.dueAt, '2026-11-06');
  journal.shutdown();
});

test('changing selected scope does not transmit prior deadline assumptions', async () => {
  const { journal, root, id } = fixture(),
    requests: AiCompletionRequest[] = [];
  const a = new AiAssistantService(
    journal,
    async () => connection,
    async (_c, r) => {
      requests.push(r);
      return { text: '先厘清截止来源', finishReason: 'stop', toolCalls: [] };
    },
  );
  await a.generate({
    scope: { kind: 'item', itemId: root },
    purpose: 'priorities',
    prompt: '我确认旧计划只是个人安排且已经失效',
  });
  await a.generate({
    scope: { kind: 'item', itemId: id },
    purpose: 'priorities',
    prompt: '帮我判断这个事项',
  });
  assert.equal(requests[1].messages.length, 2);
  assert.ok(
    !requests[1].messages.some(m => m.content.includes('我确认旧计划只是个人安排且已经失效')),
  );
  journal.shutdown();
});

test('deadline clearance reason is not required for another suggestion on the same task', () => {
  const { journal, root, id } = fixture(),
    ctx = buildAiContext(journal.snapshot(), { kind: 'item', itemId: root }),
    plan = buildAiPlan(
      {
        summary: '',
        changes: [
          {
            command: {
              type: 'task.plan',
              payload: { id, date: '2026-11-04', dueAt: null, review: { nextDate: '2026-11-05' } },
            },
            reason: '已确认个人截止失效，明天回顾。',
          },
          {
            command: {
              type: 'outline.patch',
              payload: { id, field: 'description', value: '下一步' },
            },
          },
        ],
      },
      ctx,
    );
  assert.equal(plan.entries.length, 2);
  journal.shutdown();
});

test('atomic deadline and review suggestion permits editing review date while preserving safeguards', async () => {
  const { journal, root, id } = fixture(),
    command: Command = {
      type: 'task.plan',
      payload: { id, date: '2026-11-04', dueAt: null, review: { nextDate: '2026-11-05' } },
    },
    a = new AiAssistantService(
      journal,
      async () => connection,
      async () => reply([command]),
    );
  const state = await a.generate({
    scope: { kind: 'item', itemId: root },
    prompt: '取消截止并安排审视',
  });
  assert.equal(state.suggestions[0].editable?.['review.nextDate'], '2026-11-05');
  assert.equal(state.suggestions[0].editableLabels?.['review.nextDate'], '下次审视日期');
  assert.throws(
    () =>
      a.editSuggestion({
        runId: state.id,
        suggestionId: '1',
        values: { 'review.nextDate': '2026-11-01' },
      }),
    /今天或之后/,
  );
  const edited = a.editSuggestion({
    runId: state.id,
    suggestionId: '1',
    values: { 'review.nextDate': '2026-11-07' },
  });
  assert.match(edited.suggestions[0].after, /2026-11-07/);
  a.apply({ runId: state.id, suggestionId: '1' });
  const task = journal.snapshot().state.tasks.find(t => t.id === id)!;
  assert.equal(task.dueAt, null);
  assert.equal(task.reviewSchedule?.nextDate, '2026-11-07');
  journal.shutdown();
});

test('editing a planned date repeatedly preserves its field label', async () => {
  const { journal, root, id } = fixture(),
    command: Command = {
      type: 'outline.patch',
      payload: { id, field: 'plannedDate', value: '2026-11-05' },
    },
    a = new AiAssistantService(
      journal,
      async () => connection,
      async () => reply([command]),
    );
  const state = await a.generate({ scope: { kind: 'item', itemId: root }, prompt: '调整计划开始' });
  assert.equal(state.suggestions[0].editableLabels?.value, '计划开始');
  const first = a.editSuggestion({
    runId: state.id,
    suggestionId: '1',
    values: { value: '2026-11-03' },
  });
  assert.equal(first.suggestions[0].editableLabels?.value, '计划开始');
  const second = a.editSuggestion({
    runId: state.id,
    suggestionId: '1',
    values: { value: '2026-11-04' },
  });
  assert.equal(second.suggestions[0].editableLabels?.value, '计划开始');
  assert.equal(second.suggestions[0].editable?.value, '2026-11-04');
  journal.shutdown();
});
