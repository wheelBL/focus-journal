import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAiContext } from '../core/ai-assistant';
import { AiAssistantService } from '../core/ai-assistant-service';
import { parseConversation } from '../core/ai-conversation';
import { JournalService } from '../core/service';
import { emptyState, type Task, type JournalState } from '../core/types';
import type { AiCompletionRequest } from '../core/ai-types';
const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id,
  title: id,
  parentId: null,
  projectId: null,
  order: 0,
  itemType: 'task',
  description: '',
  outcome: '',
  nextAction: '',
  estimateMinutes: null,
  plannedDate: null,
  dueAt: null,
  status: 'open',
  createdAt: '2026-10-01T00:00:00Z',
  startedAt: null,
  completedAt: null,
  ...extra,
});
class Store {
  path = 'isolated';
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
  connection = { baseUrl: 'https://synthetic.invalid/v1', model: 'synthetic', apiKey: 'synthetic' };
test('priorities includes open tasks before limiting and reports true coverage and scoped path', () => {
  const store = new Store();
  store.state.tasks = [
    task('group', { itemType: 'group' }),
    ...Array.from({ length: 110 }, (_, i) => task('done' + i, { status: 'done' })),
    ...Array.from({ length: 103 }, (_, i) => task('open' + i, { parentId: 'group' })),
  ];
  const s = new JournalService(store, clock);
  const c = buildAiContext(s.snapshot(), { kind: 'all' }, { purpose: 'priorities' }),
    data = JSON.parse(c.content);
  assert.deepEqual(data.coverage, { eligibleTasks: 104, includedTasks: 100 });
  assert.equal(data.truncated, true);
  assert.ok(data.items.every((t: any) => t.status === 'open' && t.type === 'task'));
  assert.deepEqual(data.items.find((t: any) => t.id === 'open0').parentPath, ['group']);
  const narrow = buildAiContext(
    s.snapshot(),
    { kind: 'item', itemId: 'open0' },
    { purpose: 'priorities' },
  );
  assert.deepEqual(JSON.parse(narrow.content).items[0].parentPath, []);
  s.shutdown();
});
test('purpose persists, legacy history defaults to general, and purpose switches preserve turns', async () => {
  const store = new Store(),
    journal = new JournalService(store, clock),
    id = journal
      .execute({ type: 'outline.create', payload: { title: '原任务', parentId: null } })
      .state.tasks.at(-1)!.id,
    requests: AiCompletionRequest[] = [];
  let saved: any = null;
  const history = {
      load: () => saved,
      save: (v: any) => {
        saved = structuredClone(v);
      },
    },
    complete = async (_c: any, r: AiCompletionRequest) => {
      requests.push(r);
      return {
        text: '请问延期后有什么后果？',
        finishReason: 'stop',
        toolCalls:
          requests.length === 1
            ? [
                {
                  id: 'a',
                  name: 'propose_changes',
                  arguments: JSON.stringify({
                    summary: '',
                    changes: [
                      {
                        command: {
                          type: 'outline.patch',
                          payload: { id, field: 'title', value: '确认后的任务' },
                        },
                      },
                    ],
                  }),
                },
              ]
            : [],
      };
    };
  const a = new AiAssistantService(
    journal,
    async () => connection,
    complete,
    () => {},
    undefined,
    history,
  );
  const first = await a.generate({
    scope: { kind: 'all' },
    purpose: 'priorities',
    prompt: '帮我理清',
  });
  assert.equal(first.purpose, 'priorities');
  assert.match(requests[0].messages[0].content, /延期后果/);
  a.apply({ runId: first.id, suggestionId: '1' });
  await a.generate({ scope: { kind: 'all' }, purpose: 'priorities', prompt: '继续' });
  assert.match(requests[1].messages.at(-1)!.content, /确认后的任务/);
  assert.match(requests[1].messages[2].content, /已由用户确认并应用/);
  const restored = new AiAssistantService(
    journal,
    async () => connection,
    complete,
    () => {},
    undefined,
    history,
  );
  assert.equal(restored.get().purpose, 'priorities');
  assert.equal(restored.get().turns.length, 2);
  await restored.generate({ scope: { kind: 'all' }, purpose: 'general', prompt: '切换' });
  assert.equal(requests[2].messages.length, 6);
  assert.equal(restored.get().turns.length, 3);
  assert.equal(restored.get().purpose, 'general');
  const legacy = parseConversation({
    id: 'old',
    scope: { kind: 'all' },
    turns: [
      {
        id: 't',
        scope: { kind: 'all' },
        prompt: '旧',
        phase: 'done',
        text: '旧',
        error: null,
        context: null,
        suggestions: [],
      },
    ],
  });
  assert.equal(legacy.purpose, 'general');
  assert.equal(legacy.turns[0].purpose, 'general');
  journal.shutdown();
});

test('priorities exposes completed predecessor context only within selected scope', () => {
  const store = new Store();
  store.state.tasks = [
    task('root'),
    task('done', { parentId: 'root', title: '已完成前置', status: 'done' }),
    task('open', {
      parentId: 'root',
      dependencyPlan: { mode: 'fixed', predecessors: [{ id: 'done', offset: null }] },
    }),
    task('outside', { title: '范围外秘密' }),
  ];
  const s = new JournalService(store, clock);
  const all = JSON.parse(
      buildAiContext(s.snapshot(), { kind: 'item', itemId: 'root' }, { purpose: 'priorities' })
        .content,
    ),
    entry = all.items.find((t: any) => t.id === 'open');
  assert.deepEqual(entry.dependency.contextPredecessors, [{ title: '已完成前置', status: 'done' }]);
  assert.equal(JSON.stringify(all).includes('范围外秘密'), false);
  assert.equal(
    all.items.some((t: any) => t.id === 'done'),
    false,
  );
  s.shutdown();
});

test('priority history retains the end of a long user answer', async () => {
  const store = new Store(),
    journal = new JournalService(store, clock),
    requests: AiCompletionRequest[] = [],
    a = new AiAssistantService(
      journal,
      async () => connection,
      async (_c, r) => {
        requests.push(r);
        return { text: '追问', finishReason: 'stop', toolCalls: [] };
      },
    );
  const answer = '信息'.repeat(700) + '关键限制在结尾';
  await a.generate({ scope: { kind: 'all' }, purpose: 'priorities', prompt: answer });
  await a.generate({ scope: { kind: 'all' }, purpose: 'priorities', prompt: '继续' });
  assert.ok(requests[1].messages.some(m => m.content.includes('关键限制在结尾')));
  journal.shutdown();
});

test('priorities exposes persistent current focus and previews adding or removing it', async () => {
  const store = new Store(),
    journal = new JournalService(store, clock),
    id = journal
      .execute({ type: 'outline.create', payload: { title: '重点', parentId: null } })
      .state.tasks.at(-1)!.id;
  journal.execute({ type: 'item.focus', payload: { id, date: '2026-11-01' } });
  const { buildAiPlan } = await import('../core/ai-assistant');
  const c = buildAiContext(journal.snapshot(), { kind: 'all' }, { purpose: 'priorities' }),
    item = JSON.parse(c.content).items.find((t: any) => t.id === id);
  assert.equal(item.currentFocus, true);
  const entry = buildAiPlan(
    { summary: '', changes: [{ command: { type: 'item.focus', payload: { id, date: null } } }] },
    c,
  ).entries[0];
  assert.equal(entry.view.before, '星标');
  assert.equal(entry.view.after, '取消星标');
  journal.shutdown();
});

test('unfinished scope explicitly retains open task coverage while all scope retains notes and completed work', () => {
  const store = new Store();
  store.state.tasks = [
    task('done', { status: 'done' }),
    task('note', { itemType: 'note' }),
    ...Array.from({ length: 105 }, (_, i) => task('open' + i)),
  ];
  const s = new JournalService(store, clock);
  const unfinished = buildAiContext(s.snapshot(), { kind: 'unfinished' }),
    data = JSON.parse(unfinished.content);
  assert.equal(unfinished.preview.label, '全部未完成任务');
  assert.equal(data.coverage.eligibleTasks, 106);
  assert.equal(data.coverage.includedTasks, 100);
  assert.ok(data.items.every((x: any) => x.status === 'open' && x.type === 'task'));
  assert.equal(unfinished.preview.truncated, true);
  const all = JSON.parse(buildAiContext(s.snapshot(), { kind: 'all' }).content);
  assert.ok(all.items.some((x: any) => x.id === 'done'));
  assert.ok(all.items.some((x: any) => x.id === 'note'));
  s.shutdown();
});
