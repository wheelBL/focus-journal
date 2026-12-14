import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appDom } from './app-dom.mjs';

const row = (h, id) => h.query(`[data-outline-id="${id}"]`);
const switchToSettings = (h, el) => h.key(el, ',', { ctrlKey: true, code: 'Comma' });
const diskKey = 'journal.inline-drafts.full app scenario tests';
function gate() {
  let release;
  const promise = new Promise(r => {
    release = r;
  });
  return { promise, release };
}
test('F2 and inspector drafts return on the right item and field, without committing or stealing focus', async () => {
  const h = await appDom(),
    a = h.add('甲'),
    b = h.add('乙');
  try {
    await h.mount();
    await h.click(h.label('任务'));
    await h.click(row(h, a));
    await h.key(row(h, a), 'F2');
    await h.input(h.label('名称 甲'), '甲的草稿');
    await switchToSettings(h, h.label('名称 甲'));
    assert.equal(h.get(a).title, '甲');
    assert.equal(document.querySelector('.inline-editor>input'), null);
    const tasks = h.label('任务');
    await h.action(() => tasks.focus());
    await h.click(tasks);
    assert.equal(h.label('名称 甲').value, '甲的草稿');
    assert.notEqual(document.activeElement, h.label('名称 甲'));
    await h.click(h.label('详情名称：甲'));
    assert.equal(h.label('详情名称').value, '甲的草稿');
    assert.ok(h.label('名称 甲：甲'));
    await h.key(h.label('详情名称'), 'Escape');
    assert.equal(h.get(a).title, '甲');
    await h.click(h.label('事项说明：未填写'));
    await h.input(h.label('事项说明'), '甲的说明草稿');
    await switchToSettings(h, h.label('事项说明'));
    await h.click(h.label('任务'));
    assert.equal(h.label('事项说明').value, '甲的说明草稿');
    await h.click(row(h, b));
    assert.ok(h.label('事项说明：未填写'));
    assert.equal(h.get(b).description ?? '', '');
    await h.click(row(h, a));
    assert.equal(h.label('事项说明').value, '甲的说明草稿');
    await h.key(h.label('事项说明'), 'Enter', { ctrlKey: true });
    assert.equal(h.get(a).description, '甲的说明草稿');
    assert.equal(window.localStorage.getItem(diskKey), null);
  } finally {
    await h.close();
  }
});
test('a delayed line save survives navigation, preserves a different new edit and reports failed saves on return', async () => {
  const h = await appDom(),
    a = h.add('甲'),
    b = h.add('乙'),
    command = window.journal.command;
  let g = gate(),
    fail = false,
    writes = 0;
  window.journal.command = async c => {
    if (c.type === 'outline.patch') {
      writes++;
      await g.promise;
      if (fail) throw Error('模拟写入失败');
    }
    return command(c);
  };
  try {
    await h.mount();
    await h.click(h.label('任务'));
    await h.click(row(h, a));
    await h.key(row(h, a), 'F2');
    await h.input(h.label('名称 甲'), '第一稿');
    await h.key(h.label('名称 甲'), 'Enter');
    assert.equal(h.label('名称 甲').readOnly, true);
    await switchToSettings(h, h.label('名称 甲'));
    await h.click(h.label('任务'));
    assert.equal(h.label('名称 甲').readOnly, true);
    assert.equal(writes, 1);
    await h.key(row(h, b), 'F2');
    await h.input(h.label('名称 乙'), '乙自己的草稿');
    const other = h.label('名称 乙');
    assert.equal(document.activeElement, other);
    await h.action(() => g.release());
    assert.equal(h.get(a).title, '第一稿');
    assert.equal(h.get(b).title, '乙');
    assert.equal(other.value, '乙自己的草稿');
    assert.equal(document.activeElement, other);
    assert.equal(writes, 1);
    g = gate();
    fail = true;
    await h.key(other, 'Enter');
    await switchToSettings(h, other);
    await h.action(() => g.release());
    await h.click(h.label('任务'));
    assert.equal(h.label('名称 乙').value, '乙自己的草稿');
    assert.equal(h.label('名称 乙').readOnly, false);
    assert.match(h.query('.inline-editor [role="alert"]').textContent, /写入失败/);
    assert.equal(h.get(b).title, '乙');
    await h.input(h.label('名称 乙'), '乙修订后');
    fail = false;
    await h.key(h.label('名称 乙'), 'Enter');
    assert.equal(h.get(b).title, '乙修订后');
    assert.equal(writes, 3);
  } finally {
    g.release();
    await h.close();
  }
});
test('a restored draft never overwrites an externally changed fact through blur; Esc keeps the latest journal value', async () => {
  const h = await appDom(),
    a = h.add('甲');
  try {
    // Simulate a new renderer reading dirty fields written by a previous renderer. Another workspace stays isolated.
    const f = JSON.stringify([a, 'title']);
    window.localStorage.setItem(
      diskKey,
      JSON.stringify([[f, { base: '甲', text: '之前的草稿', surface: 'tree' }]]),
    );
    window.localStorage.setItem(
      'journal.inline-drafts.other',
      JSON.stringify([[f, { base: '甲', text: '别的工作区', surface: 'tree' }]]),
    );
    await h.mount();
    await h.click(h.label('任务'));
    const el = h.label('名称 甲');
    assert.equal(el.value, '之前的草稿');
    await h.command({
      type: 'outline.patch',
      payload: { id: a, field: 'title', value: '外部已改名' },
    });
    const updated = h.label('名称 外部已改名');
    assert.match(updated.closest('.inline-editor').textContent, /原值已在别处更新/);
    await h.action(() => updated.focus());
    await h.action(() => h.label('在事项树中搜索').focus());
    assert.equal(h.get(a).title, '外部已改名');
    assert.equal(updated.value, '之前的草稿');
    await h.key(updated, 'Escape');
    assert.equal(h.get(a).title, '外部已改名');
    assert.equal(window.localStorage.getItem(diskKey), null);
    assert.ok(window.localStorage.getItem('journal.inline-drafts.other'));
  } finally {
    await h.close();
  }
});
