import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AiError } from '../core/ai-types';
import { AiSettings, type AiSettingsPersistence, type AiVault } from '../electron/ai-settings';
import { fetchAiModels } from '../electron/ai-models';
const secret = 'synthetic-secret';
const ok = (data: unknown) =>
  new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
const code = (c: string) => (e: unknown) =>
  e instanceof AiError && e.code === c && !String(e).includes(secret);
function setup() {
  let saved: unknown = null,
    decrypts = 0,
    saves = 0;
  const p: AiSettingsPersistence = {
      load: () => saved,
      save: v => {
        saved = structuredClone(v);
        saves++;
      },
    },
    vault: AiVault = {
      encrypt: async k => 'cipher:' + k,
      decrypt: async c => {
        decrypts++;
        return c.slice(7);
      },
    };
  return {
    settings: new AiSettings('unused', vault, p),
    saved: () => structuredClone(saved),
    decrypts: () => decrypts,
    saves: () => saves,
  };
}
test('models normalizes address, deduplicates, sorts and marks partial without following links', async () => {
  let count = 0;
  const result = await fetchAiModels(
    { baseUrl: 'https://provider.example/v1/chat/completions/', apiKey: secret },
    {
      fetch: async (url, init) => {
        count++;
        assert.equal(url, 'https://provider.example/v1/models');
        assert.equal(init.method, 'GET');
        assert.equal(init.redirect, 'error');
        assert.equal(new Headers(init.headers).get('Authorization'), `Bearer ${secret}`);
        return ok({
          data: [{ id: 'z' }, { id: 'a' }, { id: 'a' }],
          has_more: true,
          next: 'https://evil.example',
        });
      },
    },
  );
  assert.deepEqual(result, {
    baseUrl: 'https://provider.example/v1',
    models: ['a', 'z'],
    partial: true,
  });
  assert.equal(count, 1);
});
test('settings query uses unsaved same-origin key without changing persisted configuration', async () => {
  const h = setup();
  await h.settings.configure({
    baseUrl: 'https://provider.example/v1',
    model: 'old',
    apiKey: secret,
  });
  const before = h.saved(),
    saves = h.saves();
  const r = await h.settings.listModels(
    { baseUrl: 'https://provider.example/another/chat/completions' },
    {
      fetch: async (url, init) => {
        assert.equal(url, 'https://provider.example/another/models');
        assert.equal(new Headers(init.headers).get('Authorization'), `Bearer ${secret}`);
        return ok({ data: [{ id: 'new' }] });
      },
    },
  );
  assert.deepEqual(r.models, ['new']);
  assert.deepEqual(h.saved(), before);
  assert.equal(h.saves(), saves);
  assert.equal(h.decrypts(), 1);
  assert.equal(h.settings.status().model, 'old');
});
test('cross-origin cannot decrypt or request without a new key; explicit key and local no key work', async () => {
  const h = setup();
  await h.settings.configure({
    baseUrl: 'https://provider.example/v1',
    model: 'old',
    apiKey: secret,
  });
  let calls = 0;
  await assert.rejects(
    h.settings.listModels(
      { baseUrl: 'https://other.example/v1' },
      {
        fetch: async () => {
          calls++;
          return ok({ data: [] });
        },
      },
    ),
    code('credentials'),
  );
  assert.equal(h.decrypts(), 0);
  assert.equal(calls, 0);
  const result = await h.settings.listModels(
    { baseUrl: 'https://other.example/v1', apiKey: 'new-synthetic' },
    {
      fetch: async (_u, init) => {
        assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer new-synthetic');
        return ok({ data: [] });
      },
    },
  );
  assert.deepEqual(result.models, []);
  assert.equal(h.decrypts(), 0);
  const local = await fetchAiModels(
    { baseUrl: 'http://localhost:11434/v1', apiKey: '' },
    {
      fetch: async (_u, init) => {
        assert.equal(new Headers(init.headers).has('Authorization'), false);
        return ok({ data: [] });
      },
    },
  );
  assert.equal(local.partial, false);
});
test('malformed, sensitive, oversized and provider errors are sanitized', async () => {
  for (const response of [
    () => ok({ data: [{ id: 12 }] }),
    () => ok({ data: 'bad' }),
    () => new Response('not json', { headers: { 'Content-Type': 'application/json' } }),
  ])
    await assert.rejects(
      fetchAiModels(
        { baseUrl: 'https://provider.example', apiKey: secret },
        { fetch: async () => response() },
      ),
      code('protocol'),
    );
  await assert.rejects(
    fetchAiModels(
      { baseUrl: 'https://provider.example', apiKey: secret },
      { fetch: async () => new Response(secret, { status: 401 }) },
    ),
    code('authentication'),
  );
  await assert.rejects(
    fetchAiModels(
      { baseUrl: 'https://provider.example', apiKey: secret },
      {
        fetch: async () =>
          new Response('x', {
            headers: { 'Content-Type': 'application/json', 'Content-Length': '2000001' },
          }),
      },
    ),
    code('limit'),
  );
  const r = await fetchAiModels(
    { baseUrl: 'https://provider.example', apiKey: secret },
    { fetch: async () => ok({ data: [{ id: secret }, { id: 'safe' }] }) },
  );
  assert.deepEqual(r.models, ['safe']);
  assert.equal(r.partial, true);
});
test('model count cap marks partial', async () => {
  const result = await fetchAiModels(
    { baseUrl: 'https://provider.example', apiKey: secret },
    {
      fetch: async () =>
        ok({ data: Array.from({ length: 5001 }, (_, i) => ({ id: `model-${i}` })) }),
    },
  );
  assert.equal(result.models.length, 5000);
  assert.equal(result.partial, true);
});
test('timeout and explicit cancellation work even when fetch ignores the signal', async () => {
  const never = async () => new Promise<Response>(() => {});
  await assert.rejects(
    fetchAiModels({ baseUrl: 'http://localhost', apiKey: '' }, { fetch: never, timeoutMs: 5 }),
    code('timeout'),
  );
  const abort = new AbortController(),
    pending = fetchAiModels(
      { baseUrl: 'http://localhost', apiKey: '' },
      { fetch: never, signal: abort.signal },
    );
  abort.abort();
  await assert.rejects(pending, code('cancelled'));
});
test('cancel during decryption prevents late network request and permits another operation', async () => {
  let unlock: (v: string) => void = () => {},
    calls = 0;
  const persistence: AiSettingsPersistence = {
      load: () => ({ baseUrl: 'https://provider.example', model: 'old', encryptedKey: 'cipher' }),
      save: () => {},
    },
    settings = new AiSettings(
      'unused',
      {
        encrypt: async s => s,
        decrypt: () =>
          new Promise(resolve => {
            unlock = resolve;
          }),
      },
      persistence,
    ),
    abort = new AbortController();
  const pending = settings.listModels(
    { baseUrl: 'https://provider.example' },
    {
      signal: abort.signal,
      fetch: async () => {
        calls++;
        return ok({ data: [] });
      },
    },
  );
  abort.abort();
  await assert.rejects(pending, code('cancelled'));
  await settings.clearKey();
  unlock(secret);
  await new Promise(r => setTimeout(r, 0));
  assert.equal(calls, 0);
});

test('saved remote key is not decrypted or sent to a keyless local service', async () => {
  const h = setup();
  await h.settings.configure({ baseUrl: 'https://provider.example', model: 'old', apiKey: secret });
  const r = await h.settings.listModels(
    { baseUrl: 'http://localhost:4000/v1' },
    {
      fetch: async (_u, init) => {
        assert.equal(new Headers(init.headers).has('Authorization'), false);
        return ok({ data: [] });
      },
    },
  );
  assert.deepEqual(r.models, []);
  assert.equal(h.decrypts(), 0);
});
test('exact model limit signals a possibly incomplete page', async () => {
  const r = await fetchAiModels(
    { baseUrl: 'http://localhost', apiKey: '' },
    {
      fetch: async () => ok({ data: Array.from({ length: 5000 }, (_, i) => ({ id: String(i) })) }),
    },
  );
  assert.equal(r.partial, true);
});

test('model IDs with leading or trailing whitespace are rejected', async () => {
  for (const id of [' name', 'name '])
    await assert.rejects(
      fetchAiModels(
        { baseUrl: 'http://localhost', apiKey: '' },
        { fetch: async () => ok({ data: [{ id }] }) },
      ),
      code('protocol'),
    );
});
