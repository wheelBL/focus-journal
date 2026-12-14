import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { JournalService } from '../core/service';
import { emptyState, type JournalState } from '../core/types';
import { startLocalApi } from '../electron/local-api-server';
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
test('API dependency chain is atomic, visible, cascades and permits early start', async () => {
  const store = new Store(),
    clock = { now: () => Date.parse('2026-11-05T00:00:00Z'), monotonic: () => 0 },
    service = new JournalService(store, clock),
    token = 'synthetic-token',
    server = await startLocalApi({
      service,
      port: 0,
      token: () => token,
      access: () => 'write',
      changed: () => {},
      version: 'test',
    }),
    base = `http://127.0.0.1:${server.port}/v1`;
  const get = async (path: string) => {
    const r = await fetch(base + path, { headers: { Authorization: `Bearer ${token}` } });
    return { status: r.status, body: (await r.json()) as any };
  };
  const command = async (type: string, payload: object, revision?: string, key = randomUUID()) => {
    const rev = revision ?? (await get('/status')).body.revision;
    const r = await fetch(base + '/commands', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'If-Match': rev,
        'Idempotency-Key': key,
      },
      body: JSON.stringify({ type, payload }),
    });
    return { status: r.status, body: (await r.json()) as any };
  };
  try {
    const a = (await command('item.create', { title: 'a', dueAt: '2026-11-10' })).body.data
        .createdItemIds[0],
      b = (await command('item.create', { title: 'b', dueAt: '2026-11-12' })).body.data
        .createdItemIds[0];
    const rev = (await get('/status')).body.revision,
      key = randomUUID();
    const chain = await command('dependency.chain', { ids: [a, b] }, rev, key);
    assert.equal(chain.status, 200);
    assert.equal(
      (await command('dependency.chain', { ids: [a, b] }, rev, key)).body.replayed,
      true,
    );
    assert.equal((await get(`/items/${b}`)).body.data.dependencyStatus.waiting, true);
    assert.equal(
      (await get('/items')).body.data.items.find((t: any) => t.id === b).dependencyStatus.waiting,
      true,
    );
    assert.equal((await command('focus.start', { taskId: b, skipEstimate: true })).status, 200);
    const changed = await command('outline.patch', { id: a, field: 'dueAt', value: '2026-11-11' });
    assert.ok(changed.body.data.changedItemIds.includes(b));
    assert.equal((await get(`/items/${b}`)).body.data.item.dueAt, '2026-11-13');
    const before = service.exportJson();
    assert.equal((await command('dependency.chain', { ids: [b, a] })).status, 422);
    assert.equal(service.exportJson(), before);
    assert.equal(
      (await command('dependency.set', { id: b, predecessorIds: [], offsets: [] })).status,
      400,
    );
    assert.equal((await command('dependency.set', { id: b, predecessorIds: [] })).status, 200);
    assert.equal((await get(`/items/${b}`)).body.data.dependencyStatus, null);
  } finally {
    server.close();
    service.shutdown();
  }
});
