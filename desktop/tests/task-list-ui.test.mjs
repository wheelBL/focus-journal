import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appDom } from './app-dom.mjs';

const row = (h, id) => h.query('[data-outline-id="' + id + '"]');
const group = (h, title, parentId = null) =>
  h.service
    .execute({ type: 'outline.create', payload: { title, parentId, kind: 'group' } })
    .state.tasks.at(-1).id;

test('only the nearest folded branch summarizes hidden matching deadlines', async () => {
  const h = await appDom();
  try {
    const root = group(h, '研究'),
      sub = group(h, '采访', root),
      parent = h.add('阶段一', sub);
    const a = h.add('核对录音', parent, { dueAt: '2026-10-18' }),
      b = h.add('核对文本', parent, { dueAt: '2026-10-19' });
    h.service.execute({ type: 'tag.attach', payload: { id: a, name: '音频' } });
    await h.mount();
    await h.click(h.label('任务'));
    const count = () =>
      [...document.querySelectorAll('.outline-row .child-overdue')].map(el => el.textContent);
    assert.equal(document.querySelector('.tree-columns'), null);
    assert.equal(document.querySelector('.row-overdue'), null);
    assert.deepEqual(count(), []);
    assert.ok(row(h, a).querySelector('.tree-deadline.overdue [data-symbol="deadline"]'));
    assert.ok(row(h, b).querySelector('.tree-deadline.overdue'));
    await h.click(h.label('折叠阶段一'));
    assert.deepEqual(count(), ['子项逾期 2']);
    await h.click(h.label('展开阶段一，查看 2 项逾期任务'));
    assert.deepEqual(count(), []);
    assert.ok(row(h, a));
    assert.ok(row(h, b));
    await h.click(h.label('折叠阶段一'));
    await h.click(h.label('折叠采访'));
    assert.deepEqual(count(), ['子项逾期 2']);
    await h.click(h.label('展开采访'));
    await h.click(h.label('展开阶段一'));
    await h.click(h.query('.row-tag', row(h, a)));
    assert.ok(!document.querySelector('[data-outline-id="' + b + '"]'));
    await h.click(h.label('折叠研究'));
    assert.deepEqual(count(), ['子项逾期 1']);
    await h.click(h.label('平铺视图'));
    assert.deepEqual(count(), []);
  } finally {
    await h.close();
  }
});

test('compact deadlines distinguish other years and timed commitments', async () => {
  const h = await appDom();
  try {
    const same = h.add('同年', null, { dueAt: '2026-10-30' }),
      other = h.add('次年', null, { dueAt: '2027-10-30' });
    const timed = h.add('当日联络', null, { dueAt: new Date(2026, 9, 30, 16, 45).toISOString() });
    await h.mount();
    await h.click(h.label('任务'));
    const deadline = id => h.query('.tree-deadline button', row(h, id));
    assert.equal(deadline(same).textContent, '10-30 前');
    assert.equal(deadline(other).textContent, '2027-10-30 前');
    assert.match(deadline(timed).textContent, /10-30 16:45/);
    assert.match(deadline(same).getAttribute('aria-label'), /2026-10-30 前/);
  } finally {
    await h.close();
  }
});

test('same content uses the same symbol in group scope and in the list', async () => {
  const h = await appDom();
  try {
    const root = group(h, '工作分组'),
      project = h.service
        .execute({
          type: 'outline.create',
          payload: { title: '季度项目', kind: 'project', parentId: root },
        })
        .state.tasks.at(-1).id,
      leaf = h.add('可执行项', project);
    await h.mount();
    await h.click(h.label('任务'));
    for (const [id, role] of [
      [root, 'group'],
      [project, 'project'],
    ]) {
      const symbol = '[data-symbol="' + role + '"]';
      assert.ok(row(h, id).querySelector(symbol));
      assert.ok(h.query('[data-content-group="' + id + '"]').querySelector(symbol));
    }
    assert.ok(!row(h, leaf).querySelector('[data-symbol="group"]'));
    assert.ok(!row(h, project).querySelector('[data-symbol="group"]'));
    assert.equal(row(h, leaf).querySelector('.tree-status').dataset.quiet, 'true');
    assert.equal(row(h, project).querySelector('.tree-title .branch-icon'), null);
    assert.ok(row(h, leaf).querySelector('.today-choice [data-symbol="today"]'));
  } finally {
    await h.close();
  }
});

test('optional time facts preserve selection, the draft and layout', async () => {
  const h = await appDom();
  try {
    const task = h.add('复习', null, { estimateMinutes: 60, plannedDate: '2026-10-19' });
    await h.mount();
    await h.click(h.label('任务'));
    const page = () => h.query('.tree-page');
    assert.equal(page().dataset.timeDetails, undefined);
    await h.click(h.query('.add-child', row(h, task)));
    await h.input(h.label('新事项名称'), '子项草稿');
    await h.click(h.label('视图选项'));
    await h.click(h.label('显示时间明细'));
    assert.equal(page().dataset.timeDetails, 'true');
    assert.equal(h.label('新事项名称').value, '子项草稿');
    assert.equal(row(h, task).getAttribute('aria-selected'), 'true');
    assert.match(h.query('.tree-date', row(h, task)).textContent, /2026-10-19/);
    await h.click(h.label('今日'));
    await h.click(h.label('任务'));
    assert.equal(page().dataset.timeDetails, 'true');
    assert.equal(h.label('新事项名称').value, '子项草稿');
  } finally {
    await h.close();
  }
});
