import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appDom } from './app-dom.mjs';

test('Today and review tick live totals without reparsing historical effort; stopping moves effort once', async () => {
  const h = await appDom();
  try {
    const id = h.add('实时推进'),
      past = h.add('历史投入');
    h.service.execute({
      type: 'calendar.save',
      payload: { mode: 'effort', taskId: past, start: '2026-10-19T09:00', end: '2026-10-19T09:30' },
    });
    const session = h.service.execute({ type: 'focus.start', payload: { taskId: id } }).timer
      .sessionId;
    h.clock.advance(60000);
    window.journal.clock = async () => h.service.clockSnapshot();
    await h.mount();
    assert.match(h.query('.today-progress-stats').textContent, /31 分钟/);
    const historicalStart = h.service.snapshot().state.sessions.find(s => s.taskId === past)
        .segments[0].start,
      parse = Date.parse;
    const tickWithoutHistory = async () => {
      let count = 0;
      Date.parse = value => {
        if (value === historicalStart) count++;
        return parse(value);
      };
      try {
        h.clock.advance(120000);
        await h.action(() => new Promise(r => setTimeout(r, 1200)));
      } finally {
        Date.parse = parse;
      }
      assert.equal(count, 0, 'a clock-only refresh must not parse immutable historical segments');
    };
    await tickWithoutHistory();
    assert.match(h.query('.today-progress-stats').textContent, /33 分钟/);
    await h.click(h.label('回顾'));
    await h.click(h.button('投入复盘'));
    assert.match(h.query('.review-summary').textContent, /33 分钟/);
    await tickWithoutHistory();
    assert.match(h.query('.review-summary').textContent, /35 分钟/);
    await h.command({ type: 'focus.stop', payload: { sessionId: session } });
    assert.match(h.query('.review-summary').textContent, /35 分钟/);
    await h.click(h.label('今日'));
    assert.match(h.query('.today-progress-stats').textContent, /35 分钟/);
  } finally {
    await h.close();
  }
});

test('empty due queue links to real work this week, focuses results, and separates last week’s outcomes', async () => {
  const h = await appDom();
  try {
    const id = h.add('交付提纲'),
      log = (date, summary) =>
        h.command({ type: 'session.manual', payload: { taskId: id, date, minutes: 10, summary } });
    await h.mount();
    await h.click(h.label('回顾'));
    await h.click(h.button('事项审视'));
    const link = () =>
      [...h.query('.review-empty').querySelectorAll('button')].find(
        b => b.textContent === '查看本周推进',
      );
    assert.equal(link(), undefined);
    await log('2026-10-16', '上周确认了交付范围');
    assert.equal(link(), undefined);
    await log('2026-10-19', '本周写完提纲');
    await h.command({
      type: 'review.save',
      payload: { taskId: id, outcome: '本周交付提纲已确认' },
    });
    await h.click(link());
    assert.equal(document.activeElement, h.query('.review-page h1'));
    assert.equal(h.service.snapshot().state.itemReviews.length, 0);
    assert.equal(h.query('.review-outcome').textContent, '本周交付提纲已确认');
    assert.match(h.query('.review-summary').textContent, /10 分钟.*未指定时段/);
    await h.click(h.button('上周'));
    assert.equal(h.query('.review-outcome').textContent, '上周确认了交付范围');
    assert.equal(h.query('.review-results').textContent.includes('本周交付提纲已确认'), false);
    await h.click(h.query('.review-filter-details>summary'));
    await h.input(h.label('回顾事项名称'), '没有此标题');
    assert.equal(document.querySelector('.review-row'), null);
    await h.click(h.button('清除筛选'));
    assert.equal(h.query('.review-outcome').textContent, '上周确认了交付范围');
    await h.click(h.query('.review-accounting>summary'));
    assert.match(h.query('.review-accounting').textContent, /补记未指定时间/);
    assert.ok(h.label('期间完成归属'));
  } finally {
    await h.close();
  }
});

test('unassigned sessions at midnight and across the period boundary show only the time actually in that week', async () => {
  const h = await appDom();
  try {
    async function free(start, minutes) {
      h.clock.time = Date.parse(start);
      const id = h.service.execute({ type: 'focus.start-unassigned', payload: {} }).timer.sessionId;
      h.clock.advance(minutes * 60000);
      h.service.execute({ type: 'focus.stop', payload: { sessionId: id } });
      return id;
    }
    await free('2026-10-18T23:30', 30);
    await free('2026-10-18T23:50', 30);
    h.clock.time = Date.parse('2026-10-19T12:00');
    await h.mount();
    await h.click(h.label('回顾'));
    assert.equal(h.query('[aria-selected=true][role=tab]').textContent, '投入复盘');
    assert.match(h.query('.unassigned-queue summary').textContent, /1 条.*20 分钟/);
    assert.equal(document.querySelector('.unassigned-record'), null);
    await h.click(h.query('.unassigned-queue summary'));
    assert.match(h.query('.unassigned-record').textContent, /本期 20 分钟 \/ 全段 30 分钟/);
    assert.match(h.query('.review-summary').textContent, /20 分钟/);
    await h.click(h.button('上周'));
    assert.match(h.query('.unassigned-queue summary').textContent, /2 条.*40 分钟/);
    assert.equal(document.querySelectorAll('.unassigned-record').length, 2);
  } finally {
    await h.close();
  }
});

test('review bounds rows, retains expanded batch across ticks, resets filters and lazily mounts project content', async () => {
  const h = await appDom();
  try {
    for (let i = 0; i < 65; i++) h.add(`回顾分页 ${i}`);
    window.journal.clock = async () => h.service.clockSnapshot();
    await h.mount();
    await h.click(h.label('回顾'));
    await h.click(h.button('投入复盘'));
    await h.click(h.button('未记录投入'));
    assert.equal(document.querySelectorAll('.review-results .review-row').length, 60);
    const count = h.query('.review-result-count').textContent,
      total = Number(count.match(/\/ (\d+)/)[1]);
    assert.ok(total >= 65);
    assert.match(count, /统计包含全部结果/);
    assert.equal(
      document.querySelectorAll('.project-review-items').length,
      0,
      'collapsed projects do not mount their descendants',
    );
    assert.equal(document.querySelector('.project-review-summary [data-project-review-id]'), null);
    await h.click(h.query('.project-review-summary>summary'));
    const project = h.query('.project-review-summary details[data-project-review-id]');
    await h.click(h.query('summary', project));
    assert.ok(h.query('.project-review-items', project));
    const unrecorded = h.query('.project-review-items > details', project);
    assert.equal(unrecorded.querySelector('button'), null);
    await h.click(h.query('summary', unrecorded));
    assert.ok(unrecorded.querySelector('button'));
    await h.click(h.query('summary', project));
    assert.equal(project.querySelector('.project-review-items'), null);
    await h.click(h.button(`显示更多（还有 ${total - 60} 件）`));
    assert.equal(document.querySelectorAll('.review-results .review-row').length, total);
    h.clock.advance(60000);
    await h.action(() => new Promise(r => setTimeout(r, 1200)));
    assert.equal(document.querySelectorAll('.review-results .review-row').length, total);
    await h.click(h.query('.review-filter-details>summary'));
    await h.input(h.label('回顾事项名称'), '回顾分页 1');
    assert.equal(document.querySelectorAll('.review-results .review-row').length, 11);
    await h.input(h.label('回顾事项名称'), '');
    assert.equal(document.querySelectorAll('.review-results .review-row').length, 60);
  } finally {
    await h.close();
  }
});
