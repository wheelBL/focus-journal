import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appDom } from './app-dom.mjs';

const row = (h, id) => h.query(`[data-outline-id="${id}"]`);
const focusNav = h =>
  [...h.query('[aria-label="事项视图"]').querySelectorAll('button')].find(
    b => b.querySelector('span')?.textContent === '星标',
  );

test('pinning via inspector immediately marks and promotes a branch; focused view retains paths and removal clears them', async () => {
  const h = await appDom();
  try {
    const urgent = h.add('逾期事项', null, { dueAt: '2026-10-18' }),
      parent = h.add('较晚创建的项目', null),
      id = h.add('重点子项', parent);
    await h.mount();
    await h.click(h.label('任务'));
    await h.click(row(h, id));
    await h.click(h.label('加星标 重点子项'));
    assert.ok(row(h, id).querySelector('.daily-focus-badge'));
    assert.match(row(h, id).getAttribute('aria-label'), /星标/);
    const roots = [...document.querySelectorAll('.outline-row[aria-level="1"]')].map(
      e => e.dataset.outlineId,
    );
    assert.ok(roots.indexOf(parent) < roots.indexOf(urgent));
    assert.equal(focusNav(h).querySelector('small').textContent, '1');
    await h.click(focusNav(h));
    assert.match(h.query('.tree-page-header h1').textContent, /星标/);
    assert.equal(focusNav(h).getAttribute('aria-pressed'), 'true');
    assert.match(row(h, parent).textContent, /父级路径/);
    assert.equal(document.querySelector(`[data-outline-id="${urgent}"]`), null);
    await h.click(row(h, id));
    await h.click(h.label('取消星标 重点子项'));
    assert.equal(document.querySelector(`[data-outline-id="${parent}"]`), null);
    assert.equal(focusNav(h).querySelector('small').textContent, '0');
    await h.click(h.button('全部任务', h.query('[aria-label="事项视图"]')));
    assert.ok(row(h, urgent));
    assert.ok(row(h, parent));
  } finally {
    await h.close();
  }
});

test('context focus keeps explicit manual order, and saved focus filters survive navigation and completion', async () => {
  const h = await appDom();
  try {
    const first = h.add('第一项', null),
      last = h.add('第二项', null);
    await h.mount();
    await h.click(h.label('任务'));
    await h.input(h.label('视图排序'), 'manual');
    await h.context(row(h, last));
    await h.click(h.button('加星标', h.query('[role="menu"]')));
    const order = [...document.querySelectorAll('[data-outline-id]')].map(e => e.dataset.outlineId);
    assert.ok(order.indexOf(first) < order.indexOf(last));
    assert.ok(row(h, last).querySelector('.daily-focus-badge'));
    await h.click(focusNav(h));
    await h.click(h.button('保存视图'));
    await h.input(h.label('常用视图名称'), '每天的重点');
    await h.click(h.button('保存', h.query('[aria-label="保存当前视图"]')));
    const saved = h.service.snapshot().state.views[0];
    assert.deepEqual(
      saved.filter.rules.children.find(c => c.field === 'focusActive'),
      { kind: 'condition', field: 'focusActive', op: 'is', value: true },
    );
    await h.click(h.label('今日'));
    await h.click(h.label('任务'));
    assert.equal(h.label('常用视图').value, saved.id);
    await h.click(h.label('完成第二项'));
    assert.equal(document.querySelector(`[data-outline-id="${last}"]`), null);
  } finally {
    await h.close();
  }
});

test('a marked task carries into suggestions, then the daily plan and timer share one item', async () => {
  const h = await appDom();
  try {
    const id = h.add('今天最重要的事', null),
      browsed = h.add('刚刚查看的任务', null);
    h.service.execute({ type: 'item.focus', payload: { id, date: '2026-10-19' } });
    h.service.execute({ type: 'task.select', payload: { id: browsed } });
    h.service.execute({
      type: 'session.manual',
      payload: { taskId: id, date: '2026-10-18', minutes: 8 },
    });
    await h.mount();
    assert.match(h.query('.today-next').textContent, /今天最重要的事/);
    assert.equal(document.querySelector('[aria-label="星标清单"]'), null);
    await h.click(h.label('任务'));
    await h.click(h.label('今天做 今天最重要的事'));
    await h.click(h.label('今日'));
    const panel = () => h.label('今天做');
    await h.click(h.button('开始', panel()));
    assert.equal(h.service.snapshot().timers[0].taskId, id);
    assert.equal(document.querySelector('[aria-label="今天做"]'), null);
    assert.match(h.query('.today-timer').textContent, /今天最重要的事/);
    await h.command({ type: 'focus.pause', payload: { taskId: id } });
    assert.equal(document.querySelector('.today-next'), null);
    assert.match(h.query('.today-timer').textContent, /专注已暂停/);
    await h.click(h.button('恢复专注', h.query('.today-timer')));
    assert.equal(h.service.snapshot().timers[0].paused, false);
    await h.command({ type: 'focus.stop', payload: { taskId: id, complete: true } });
    assert.equal(h.label('完成 今天最重要的事', panel()).checked, true);
    assert.notEqual(h.get(id).focusActive, true);
  } finally {
    await h.close();
  }
});

test('paused focus remains visible with disabled timing, while clock-only midnight keeps the current focus', async () => {
  const h = await appDom();
  try {
    const id = h.add('暂停的重点', null);
    h.service.execute({ type: 'item.focus', payload: { id, date: '2026-10-19' } });
    h.service.execute({ type: 'item.change', payload: { id, action: 'pause' } });
    window.journal.clock = async () => h.service.clockSnapshot();
    await h.mount();
    assert.ok(!document.querySelector('.today-next'));
    await h.click(h.label('任务'));
    await h.click(focusNav(h));
    assert.ok(row(h, id));
    h.clock.advance(10 * 60 * 60 * 1000);
    await h.action(() => new Promise(resolve => setTimeout(resolve, 1150)));
    assert.ok(document.querySelector(`[data-outline-id="${id}"]`));
    assert.equal(focusNav(h).querySelector('small').textContent, '1');
    assert.equal(h.get(id).focusDate, '2026-10-19');
    assert.equal(h.service.snapshot().timers.length, 0);
  } finally {
    await h.close();
  }
});
test('removed or completed stars retain their date and past review does not offer current work', async () => {
  const h = await appDom();
  try {
    const id = h.add('持续推进但可移除', null);
    h.service.execute({ type: 'item.focus', payload: { id, date: '2026-10-19' } });
    await h.mount();
    await h.click(h.label('任务'));
    await h.click(row(h, id));
    await h.click(h.label('取消星标 持续推进但可移除'));
    assert.equal(h.get(id).focusDate, '2026-10-19');
    assert.equal(focusNav(h), undefined);
    await h.click(h.label('今日'));
    await h.command({ type: 'item.focus', payload: { id, date: '2026-10-19' } });
    await h.input(h.label('查看日期'), '2026-10-18');
    assert.equal(document.querySelector('.today-execution'), null);
    assert.ok(h.query('.today-history'));
    await h.input(h.label('查看日期'), '2026-10-19');
    await h.command({ type: 'task.status', payload: { id, status: 'done' } });
    await h.command({ type: 'task.status', payload: { id, status: 'open' } });
    assert.notEqual(h.get(id).focusActive, true);
    assert.equal(h.get(id).focusDate, '2026-10-19');
  } finally {
    await h.close();
  }
});
