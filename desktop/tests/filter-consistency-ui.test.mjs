import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appDom } from './app-dom.mjs';
import { emptyFilter } from '../core/filters.ts';
import { condition, group, relative, withRules } from '../core/filter-rules.ts';

test('existing weekly unfinished view removes a handed-off row and undated ancestors in both layouts', async () => {
  const h = await appDom();
  try {
    const p = h.add('旧视图父项', null),
      a = h.add('将要交接', p, { dueAt: '2026-10-23' }),
      b = h.add('继续完成', null, { dueAt: '2026-10-24' });
    const filter = {
        ...emptyFilter(),
        rules: group([
          condition('status', 'is-not', 'done'),
          condition('status', 'is-not', 'cancelled'),
          condition('dueAt', 'before', relative('next-week')),
        ]),
      },
      backup = JSON.parse(h.service.exportJson());
    backup.state.views.push({ id: 'legacy-week', name: '本周待完成', filter });
    h.service.importJson(JSON.stringify(backup));
    await h.mount();
    await h.click(h.label('任务'));
    await h.input(h.label('常用视图'), 'legacy-week');
    const row = id => document.querySelector(`[data-outline-id="${id}"]`);
    assert.ok(row(a));
    assert.ok(row(p));
    await h.command({ type: 'item.handoff', payload: { id: a, assignee: '同事' } });
    assert.equal(row(a), null);
    assert.equal(row(p), null);
    assert.ok(row(b));
    assert.equal(document.querySelector('.view-dirty'), null);
    await h.click(h.button('平铺'));
    assert.equal(row(a), null);
    assert.equal(row(p), null);
    assert.ok(row(b));
  } finally {
    await h.close();
  }
});

test('date-only view explains finished matches, offers open-only, removes ancestor context and saves the choice', async () => {
  const h = await appDom();
  try {
    const parent = h.add('无截止父项', null),
      closed = h.add('已闭环子项', parent, { dueAt: '2026-10-23' }),
      other = h.add('本周还有工作', null, { dueAt: '2026-10-24' });
    h.service.execute({ type: 'task.status', payload: { id: closed, status: 'done' } });
    const f = withRules(
      emptyFilter(),
      group([condition('dueAt', 'before', relative('next-week'))]),
    );
    h.service.execute({ type: 'view.save', payload: { name: '本周需完成', filter: f } });
    await h.mount();
    await h.click(h.label('任务'));
    await h.input(h.label('常用视图'), h.service.snapshot().state.views[0].id);
    const row = id => document.querySelector(`[data-outline-id="${id}"]`);
    assert.match(row(parent).textContent, /父级路径/);
    assert.match(h.query('.closed-filter-hint').textContent, /1 个已结束/);
    await h.click(row(closed));
    assert.match(h.query('.inspector-title').textContent, /已闭环子项/);
    await h.click(h.button('只看未完成'));
    assert.equal(row(closed), null);
    assert.equal(row(parent), null);
    assert.ok(row(other));
    assert.equal(h.label('显示已完成').checked, false);
    assert.match(h.query('.inspector-title').textContent, /本周还有工作/);
    await h.click(h.button('更新当前视图'));
    await h.click(h.button('全部任务', h.query('[aria-label="事项视图"]')));
    await h.input(h.label('常用视图'), h.service.snapshot().state.views[0].id);
    assert.equal(row(parent), null);
    assert.equal(document.querySelector('.view-dirty'), null);
  } finally {
    await h.close();
  }
});

test('weekly deadlines: only genuine matches have row execution actions, including matching parents and retained edits', async () => {
  const h = await appDom();
  try {
    const path = h.add('仅用于定位', null),
      both = h.add('本周父任务', path, { dueAt: '2026-10-23' }),
      child = h.add('本周子任务', both, { dueAt: '2026-10-24' }),
      last = h.add('另一个本周事项', path, { dueAt: '2026-10-25' }),
      monday = h.add('下周一的精确零点', path, {
        dueAt: new Date('2026-10-26T00:00:00').toISOString(),
      });
    h.service.execute({
      type: 'view.save',
      payload: {
        name: '这周要做的',
        filter: withRules(
          emptyFilter(),
          group([
            condition('status', 'is', 'open'),
            group([condition('dueAt', 'before', relative('next-week'))]),
          ]),
        ),
      },
    });
    const row = id => document.querySelector(`[data-outline-id="${id}"]`),
      actions = id => row(id).querySelectorAll('input[type=checkbox],.row-start').length;
    await h.mount();
    await h.click(h.label('任务'));
    assert.equal(actions(path), 2);
    await h.input(h.label('常用视图'), h.service.snapshot().state.views[0].id);
    assert.equal(actions(path), 0);
    assert.equal(actions(both), 2);
    assert.equal(actions(child), 2);
    assert.ok(!row(monday), 'expected monday to leave the projection');
    assert.match(row(path).textContent, /父级路径/);
    assert.match(h.query('.tree-page-header h1').textContent, /3 个事项/);
    await h.click(row(path));
    assert.match(h.query('.inspector-title').textContent, /仅用于定位/);
    await h.key(row(path), ' ');
    await h.key(row(path), 'Enter', { ctrlKey: true });
    assert.equal(h.get(path).status, 'open');
    assert.equal(h.service.snapshot().timers.length, 0);
    assert.ok(!document.querySelector('.start-prompt'));
    await h.context(row(path));
    assert.doesNotMatch(h.query('[role=menu]').textContent, /开始计时|完成事项/);
    await h.key(h.query('[role=menu] button'), 'Escape');
    await h.click(h.label('折叠仅用于定位'));
    assert.ok(!row(child), 'expected child to leave the projection');
    await h.click(h.label('展开仅用于定位'));
    assert.ok(row(child));
    await h.click(h.button('平铺'));
    assert.ok(!row(path), 'expected path to leave the projection');
    assert.equal(actions(both), 2);
    await h.click(h.button('树形'));
    assert.equal(actions(path), 0);
    await h.click(
      h.query('.deadline-value,button[aria-label^="截止时间 另一个本周事项："]', row(last)),
    );
    const deadline = h.label('截止时间 另一个本周事项编辑');
    await h.click(h.button('清除', deadline));
    await h.click(h.button('保存截止', deadline));
    assert.match(row(last).textContent, /暂留/);
    assert.equal(actions(last), 0);
    await h.click(row(both));
    assert.ok(!row(last), 'expected last to leave the projection');
    await h.command({
      type: 'outline.patch',
      payload: { id: last, field: 'dueAt', value: '2026-10-25' },
    });
    assert.equal(actions(last), 2);
    await h.click(h.label('完成本周子任务'));
    assert.ok(!row(child), 'expected child to leave the projection');
    assert.equal(actions(both), 2);
    await h.click(h.label('完成本周父任务'));
    assert.ok(!row(both), 'expected both to leave the projection');
    assert.ok(row(last));
    await h.click(h.label('完成另一个本周事项'));
    assert.ok(!row(path), 'expected path to leave the projection');
    await h.click(h.button('全部任务', h.query('[aria-label="事项视图"]')));
    assert.equal(actions(path), 2);
  } finally {
    await h.close();
  }
});

test('completed visibility toggles both directions, retains information and keeps quick filters editable', async () => {
  const h = await appDom();
  try {
    const p = h.add('父项', null),
      closed = h.add('做完的', p),
      note = h.add('- 信息', null);
    h.service.execute({ type: 'task.status', payload: { id: closed, status: 'done' } });
    await h.mount();
    await h.click(h.label('任务'));
    assert.equal(h.label('显示已完成').checked, false);
    assert.equal(document.querySelector(`[data-outline-id="${closed}"]`), null);
    assert.equal(document.querySelector(`[data-outline-id="${note}"]`), null);
    await h.click(h.button('筛选'));
    assert.equal(h.query('.quick-fields').disabled, false);
    assert.equal(h.label('筛选状态').value, 'unfinished');
    await h.click(h.label('显示已完成'));
    assert.equal(h.label('显示已完成').checked, true);
    assert.ok(document.querySelector(`[data-outline-id="${closed}"]`));
    assert.equal(h.label('筛选状态').value, 'any');
  } finally {
    await h.close();
  }
});

test('completion, reopening and cancellation cannot pin nonmatching rows or their parents', async () => {
  const h = await appDom();
  try {
    const p = h.add('父项', null),
      a = h.add('当前事项', p, { dueAt: '2026-10-23' }),
      b = h.add('保留待办', null, { dueAt: '2026-10-23' });
    h.service.execute({
      type: 'view.save',
      payload: {
        name: '未完成本周',
        filter: withRules(
          emptyFilter(),
          group([
            condition('status', 'is', 'open'),
            condition('dueAt', 'before', relative('next-week')),
          ]),
        ),
      },
    });
    await h.mount();
    await h.click(h.label('任务'));
    await h.input(h.label('常用视图'), h.service.snapshot().state.views[0].id);
    const row = id => document.querySelector(`[data-outline-id="${id}"]`);
    await h.click(h.label('完成当前事项'));
    assert.equal(row(a), null);
    assert.equal(row(p), null);
    assert.ok(row(b));
    assert.equal(document.querySelector('.retained-notice'), null);
    await h.click(h.label('撤销上一步'));
    assert.ok(row(a));
    await h.key(row(a), ' ');
    assert.equal(row(a), null);
    await h.command({ type: 'task.status', payload: { id: a, status: 'open' } });
    await h.click(row(a));
    await h.command({ type: 'task.status', payload: { id: a, status: 'cancelled' } });
    assert.equal(row(a), null);
    assert.equal(row(p), null);
    await h.click(h.label('今日'));
    await h.click(h.label('任务'));
    assert.equal(row(a), null);
    assert.equal(row(p), null);
  } finally {
    await h.close();
  }
});

test('an edited row remains temporarily but expires after leaving Items; nested status rules cannot be flattened by a checkbox', async () => {
  const h = await appDom();
  try {
    const a = h.add('原有名称', null);
    await h.mount();
    await h.click(h.label('任务'));
    await h.input(h.label('在事项树中搜索'), '原有');
    await h.click(h.query(`[data-outline-id="${a}"]`));
    await h.key(h.query(`[data-outline-id="${a}"]`), 'F2');
    await h.input(h.label('名称 原有名称'), '编辑后名称');
    await h.key(h.label('名称 原有名称'), 'Enter');
    assert.match(h.query(`[data-outline-id="${a}"]`).textContent, /暂留/);
    assert.ok(h.query('.retained-notice'));
    await h.click(h.label('今日'));
    await h.click(h.label('任务'));
    assert.equal(document.querySelector(`[data-outline-id="${a}"]`), null);
    const rules = group([
      group([condition('status', 'is', 'open'), condition('title', 'contains', '编辑')], 'any'),
    ]);
    await h.command({
      type: 'view.save',
      payload: { name: '复杂条件', filter: withRules(emptyFilter(), rules) },
    });
    await h.input(h.label('常用视图'), h.service.snapshot().state.views[0].id);
    assert.equal(h.label('显示已完成').disabled, true);
    assert.deepEqual(h.service.snapshot().state.views[0].filter.rules, rules);
  } finally {
    await h.close();
  }
});
