import test from 'node:test';
import assert from 'node:assert/strict';
import { appDom } from './app-dom.mjs';
import { workPlanFor, workRows } from '../core/work-plan.ts';

const rule = { weekdays: [1, 3, 5], minutes: 45, time: '19:00', until: null };
const today = '2026-10-19',
  next = '2026-10-21';
test('quiet days only offer other work when a distinct task can actually be shown', async () => {
  const h = await appDom();
  try {
    await h.mount();
    await h.input(h.label('现在正在做什么'), '临时阅读');
    await h.click(h.button('添加', h.query('.now-doing')));
    const hasOptions = () =>
      [...h.query('.today-execution').querySelectorAll('button')].some(
        button => button.textContent === '看看其他可继续的任务',
      );
    assert.equal(hasOptions(), false);
    await h.click(h.label('转成任务 临时阅读'));
    assert.match(h.query('.now-doing').textContent, /临时阅读/);
    assert.equal(hasOptions(), false);
    await h.command({ type: 'task.save', payload: { title: '别的任务', parentId: null } });
    await h.click(h.button('看看其他可继续的任务'));
    assert.match(h.query('.today-next').textContent, /别的任务/);
    assert.doesNotMatch(h.query('.today-next').textContent, /临时阅读/);
    await h.click(h.button('收起其他任务'));
    assert.equal(document.querySelector('.today-next'), null);
  } finally {
    await h.close();
  }
});
test('yesterday distinguishes deliberately wrapped plans from progress and unrecorded work without losing manual logging', async () => {
  const h = await appDom();
  try {
    const id = h.add('备考', null),
      other = h.add('读书', null);
    for (const taskId of [id, other])
      h.service.execute({ type: 'work-rhythm.set', payload: { id: taskId, rule } });
    await h.mount();
    await h.click(h.label('今天到这里 备考'));
    h.clock.advance(86400000);
    await h.command({ type: 'task.select', payload: { id } });
    const toggle = h.query('.yesterday-panel>button');
    assert.match(toggle.textContent, /1 项已收尾 · 1 项暂无记录/);
    assert.doesNotMatch(toggle.textContent, /推进/);
    await h.click(toggle);
    const row = h.button('备考', h.query('.yesterday-content')).closest('li');
    assert.match(row.textContent, /已收尾/);
    assert.ok(h.button('补记', row));
    await h.command({ type: 'session.manual', payload: { taskId: id, date: today, minutes: 20 } });
    assert.match(toggle.textContent, /推进 1 项 · 1 项暂无记录/);
    assert.doesNotMatch(toggle.textContent, /已收尾/);
    assert.match(row.textContent, /20 分钟/);
    assert.equal(workPlanFor(h.get(id), today).closed, true);
    assert.equal(workPlanFor(h.get(id), next).minutes, 45);
  } finally {
    await h.close();
  }
});
test('Today closes one occurrence without closing the task, whole completion has explicit scope and undo', async () => {
  const h = await appDom();
  try {
    const id = h.add('备考', null);
    h.service.execute({ type: 'work-day.choose', payload: { id, selected: true } });
    h.service.execute({ type: 'work-rhythm.set', payload: { id, rule } });
    h.service.execute({
      type: 'session.manual',
      payload: { taskId: id, minutes: 20, date: today },
    });
    await h.mount();
    assert.match(h.label('今天做').textContent, /20 分钟 \/ 45 分钟/);
    assert.equal(h.label('今天做').querySelector('input[type=checkbox]'), null);
    await h.click(h.label('今天到这里 备考'));
    assert.equal(h.get(id).status, 'open');
    assert.equal(workPlanFor(h.get(id), today).closed, true);
    assert.equal(workPlanFor(h.get(id), next).minutes, 45);
    await h.click(h.button('撤销', h.query('.toast')));
    await h.click(h.label('调整当天安排 备考'));
    await h.click(h.button('今天跳过'));
    assert.equal(workPlanFor(h.get(id), today), null);
    assert.equal(h.get(id).status, 'open');
    await h.click(h.button('撤销', h.query('.toast')));
    await h.click(h.label('调整当天安排 备考'));
    await h.click(h.query('dialog .finish-whole summary'));
    await h.click(h.button('完成整个任务'));
    assert.equal(h.get(id).status, 'done');
    assert.equal(workRows(h.service.snapshot().state, next).length, 0);
    assert.match(h.query('.toast').textContent, /整项已完成/);
    await h.click(h.button('撤销', h.query('.toast')));
    assert.equal(workRows(h.service.snapshot().state, next).length, 1);
    assert.equal(h.service.snapshot().state.sessions.length, 1);
  } finally {
    await h.close();
  }
});
test('calendar layer filters and edits only the selected plan, independently of reminder duration', async () => {
  const h = await appDom();
  try {
    const id = h.add('记单词', null);
    h.service.execute({ type: 'work-rhythm.set', payload: { id, rule } });
    await h.mount();
    await h.click(h.label('日历'));
    const plan = '[data-calendar-kind="plan"][data-item-id="' + id + '"]';
    await h.click(h.button('只看实际'));
    assert.equal(document.querySelector(plan), null);
    await h.click(h.button('显示全部'));
    await h.click(h.query(plan));
    assert.equal(h.label('本次时长（分钟）').value, '45');
    await h.input(h.label('本次时长（分钟）'), '20');
    await h.input(h.label('本次开始时刻'), '18:30');
    await h.click(h.button('仅保存这一次'));
    assert.equal(workPlanFor(h.get(id), today).minutes, 20);
    assert.equal(workPlanFor(h.get(id), next).minutes, 45);
    assert.match(h.query(plan).getAttribute('aria-label'), /18:30–18:50/);
    await h.click(h.label('今日'));
    await h.click(h.label('开始 记单词'));
    assert.equal(h.service.snapshot().timer.targetMinutes, 25);
  } finally {
    await h.close();
  }
});
test('switching and immediately pausing keeps the latest hand work in the main controls', async () => {
  const h = await appDom();
  try {
    const id = h.add('写讲稿', null);
    h.service.execute({ type: 'work-day.choose', payload: { id, selected: true } });
    await h.mount();
    await h.input(h.label('现在正在做什么'), '核对报名材料');
    await h.click(h.button('添加', h.query('.now-doing')));
    await h.click(h.label('开始 写讲稿'));
    await h.click(h.label('切换到 核对报名材料'));
    assert.equal(h.service.snapshot().timers.filter(t => !t.paused).length, 1);
    await h.click(h.button('暂停', h.query('.today-timer')));
    assert.match(h.query('.today-timer').textContent, /核对报名材料/);
    await h.click(h.button('恢复专注', h.query('.today-timer')));
    assert.ok(h.service.snapshot().timers.find(t => t.taskId === id).paused);
    await h.click(h.label('并行恢复 写讲稿'));
    assert.equal(h.service.snapshot().timers.filter(t => !t.paused).length, 2);
    assert.equal(document.querySelectorAll('.parallel-hint').length, 1);
    assert.equal(document.querySelector('.toast'), null);
    await h.click(h.button('结束本次', h.query('.today-timer')));
    assert.ok(h.label('刚结束的计时'));
    await h.click(h.label('任务'));
    assert.equal(document.querySelector('.focus-finish-floating'), null);
    await h.click(h.label('今日'));
    assert.ok(h.label('刚结束的计时'));
  } finally {
    await h.close();
  }
});
