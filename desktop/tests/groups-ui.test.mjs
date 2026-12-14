import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appDom } from './app-dom.mjs';
test('context menu creates nested groups and converts tasks without execution controls', async () => {
  const h = await appDom(),
    { add, get, service, mount, click, key, input, label, query, button, context } = h;
  const id = add('原事项');
  try {
    await mount();
    await click(label('任务'));
    let row = () => query(`[data-outline-id="${id}"]`);
    await context(row());
    await click(button('转为分组…'));
    assert.equal(get(id).itemType, 'group');
    assert.equal(row().querySelector('input[type="checkbox"]'), null);
    assert.equal(row().querySelector('.row-start'), null);
    await click(row());
    assert.match(query('.task-inspector').textContent, /分组详情/);
    await context(row());
    await click(button('新增子分组'));
    await input(label('新事项名称'), '内部分组');
    await key(label('新事项名称'), 'Enter', { ctrlKey: true });
    const child = service.snapshot().state.tasks.at(-1);
    assert.equal(child.parentId, id);
    assert.equal(child.itemType, 'group');
    assert.equal(
      query(`[data-outline-id="${child.id}"]`).querySelector('input[type="checkbox"]'),
      null,
    );
    await context(row());
    await click(button('转为事项'));
    assert.equal(get(id).itemType, 'task');
  } finally {
    await h.close();
  }
});

test('default task projection shows group workload while filtered ancestors remain path context', async () => {
  const h = await appDom(),
    { add, service, mount, click, input, label, query } = h;
  const group = service
      .execute({
        type: 'outline.create',
        payload: { title: '分类分组', kind: 'group', parentId: null },
      })
      .state.tasks.at(-1).id,
    task = add('组内待办', group);
  service.execute({
    type: 'outline.create',
    payload: { title: '参考信息', kind: 'note', parentId: group },
  });
  try {
    await mount();
    await click(label('任务'));
    const row = query(`[data-outline-id="${group}"]`);
    assert.match(row.querySelector('.tree-status').textContent, /1 个待办/);
    assert.equal(row.querySelector('input[type="checkbox"]'), null);
    assert.equal(row.querySelector('.row-start'), null);
    await input(label('在事项树中搜索'), '组内待办');
    assert.match(query(`[data-outline-id="${group}"] .tree-status`).textContent, /父级路径/);
    assert.ok(query(`[data-outline-id="${task}"]`));
  } finally {
    await h.close();
  }
});

test('hiding empty groups follows task filters in the tree and sidebar without losing the chosen scope', async () => {
  const h = await appDom();
  const createGroup = (title, parentId = null) =>
    h.service
      .execute({ type: 'outline.create', payload: { title, kind: 'group', parentId } })
      .state.tasks.at(-1).id;
  const parent = createGroup('上级分组'),
    nested = createGroup('深层分组', parent),
    empty = createGroup('空的子分组', parent);
  const notes = createGroup('只有笔记'),
    finished = createGroup('已收尾分组'),
    other = createGroup('其他有任务的分组');
  const current = h.add('深层待办', nested),
    done = h.add('已收尾任务', finished);
  h.add('另一件待办', other);
  h.service.execute({
    type: 'outline.create',
    payload: { title: '参考笔记', kind: 'note', parentId: notes },
  });
  h.service.execute({ type: 'task.status', payload: { id: done, status: 'done' } });
  const row = id => document.querySelector(`[data-outline-id="${id}"]`);
  const group = id => document.querySelector(`[data-content-group="${id}"]`);
  const expectHidden = id => {
    assert.equal(row(id), null);
    assert.equal(group(id), null);
  };
  try {
    await h.mount();
    await h.click(h.label('任务'));
    await h.click(h.label('视图选项'));
    const setting = () => h.label('隐藏空分组');
    assert.equal(setting().checked, false);
    assert.ok(row(empty));
    assert.ok(group(notes));
    await h.click(setting());
    for (const id of [empty, notes, finished]) expectHidden(id);
    for (const id of [parent, nested, other]) {
      assert.ok(row(id));
      assert.ok(group(id));
    }
    assert.ok(row(current));

    await h.click(h.label('显示已完成'));
    assert.ok(row(done));
    assert.ok(group(finished));
    await h.click(h.label('显示已完成'));
    expectHidden(finished);
    await h.click(group(nested).querySelector('[aria-pressed]'));
    assert.ok(row(current));
    assert.ok(group(other));
    await h.command({ type: 'task.status', payload: { id: current, status: 'done' } });
    assert.equal(row(nested), null);
    assert.equal(
      group(nested).querySelector('[aria-pressed]').getAttribute('aria-pressed'),
      'true',
    );
    assert.ok(group(other));

    await h.click(h.button('全部分组', h.label('共享分组')));
    expectHidden(parent);
    await h.click(h.label('笔记'));
    assert.ok(group(notes));
    await h.click(h.label('任务'));
    assert.equal(setting().checked, true);
    expectHidden(notes);
    await h.click(h.label('视图选项'));
    await h.click(setting());
    assert.ok(row(empty));
    assert.ok(group(notes));
  } finally {
    await h.close();
  }
});
