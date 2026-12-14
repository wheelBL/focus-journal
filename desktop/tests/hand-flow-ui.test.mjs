import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appDom } from './app-dom.mjs';

const localKey = 'journal.now-doing.full app scenario tests';
const named = 'Synthetic independent hand work';
async function seed(h) {
  window.localStorage.setItem(
    localKey,
    JSON.stringify({
      entries: [
        { id: 'hand-a', text: named },
        { id: 'hand-b', text: 'Another synthetic hand record' },
      ],
      firstId: null,
    }),
  );
  h.service.execute({ type: 'hand.start', payload: { handEntryId: 'hand-a' } });
  h.clock.advance(120000);
  h.service.execute({ type: 'focus.stop' });
  h.service.execute({ type: 'hand.start', payload: { handEntryId: 'hand-a' } });
  h.clock.advance(180000);
  h.service.execute({ type: 'focus.stop' });
}
test('named local hand work stays independent through progress, review, calendar, removal, resume and conversion', async () => {
  const h = await appDom();
  try {
    await seed(h);
    await h.mount();
    const progress = h.query('[data-progress-id="hand:hand-a"]');
    assert.match(progress.textContent, new RegExp(named));
    assert.match(progress.textContent, /5 分钟/);
    assert.equal(document.querySelector('.unassigned-queue'), null);
    assert.equal(document.querySelectorAll('.session-entry').length, 2);
    assert.ok(
      [...document.querySelectorAll('.session-entry')].every(
        row => row.textContent.includes(named) && !row.textContent.includes('待补充事项'),
      ),
    );
    await h.click(h.button('补充进展', progress));
    await h.input(h.label('本次推进了什么'), 'Synthetic result');
    await h.click(h.button('保存小结', h.query('dialog')));
    assert.equal(h.service.snapshot().state.sessions.at(-1).summary, 'Synthetic result');
    await h.click(h.label('日历'));
    const block = h.query('[data-session-id]');
    assert.match(block.getAttribute('aria-label'), new RegExp(named));
    assert.ok(block.style.getPropertyValue('--calendar-color'));
    assert.equal(block.classList.contains('unassigned'), false);
    await h.action(() => block.focus());
    assert.match(h.query('[role=tooltip]').textContent, new RegExp(named));
    await h.action(() => block.blur());
    assert.equal(document.querySelector('[role=tooltip]'), null);
    await h.click(h.label('回顾'));
    await h.click(h.button('投入复盘'));
    assert.match(h.label('手头记录投入').textContent, new RegExp(named));
    assert.match(h.query('.review-summary').textContent, /5 分钟/);
    assert.equal(document.querySelector('.unassigned-queue'), null);
    await h.click(h.label('今日'));
    await h.click(h.label(`移出 ${named}`));
    const saved = JSON.parse(window.localStorage.getItem(localKey));
    assert.equal(saved.formerTitles[0].text, named);
    assert.match(h.query('[data-progress-id="hand:hand-a"]').textContent, new RegExp(named));
    await h.click(h.button('继续做', h.query('[data-progress-id="hand:hand-a"]')));
    assert.equal(h.service.snapshot().timers.length, 1);
    assert.equal(h.service.snapshot().state.sessions.at(-1).handEntryId, 'hand-a');
    await h.click(h.label('日历'));
    assert.match(h.query('.timer-dock').textContent, new RegExp(named));
    await h.click(h.label(`调整开始时间 ${named}`));
    assert.match(h.query('dialog').textContent, new RegExp(named));
    await h.click(h.label('关闭', h.query('dialog')));
    await h.click(h.label('今日'));
    const active = h.query('.today-timer');
    await h.click(h.button('结束本次', active));
    await h.click(h.button('转成任务', h.query('[data-progress-id="hand:hand-a"]')));
    const state = h.service.snapshot().state,
      converted = state.tasks.find(task => task.handEntryId === 'hand-a');
    assert.ok(converted);
    assert.equal(converted.parentId, 'inbox');
    assert.equal(
      state.sessions.filter(
        record => record.handEntryId === 'hand-a' && record.taskId !== converted.id,
      ).length,
      0,
    );
    assert.equal(document.querySelector('[data-progress-id="hand:hand-a"]'), null);
    assert.match(h.query(`[data-progress-id="${converted.id}"]`).textContent, /5 分钟/);
  } finally {
    await h.close();
  }
});
test('local titles load on calendar before Today is visited and unnamed records remain pending', async () => {
  const h = await appDom();
  try {
    await seed(h);
    h.service.execute({ type: 'focus.start-unassigned' });
    h.clock.advance(60000);
    h.service.execute({ type: 'focus.stop' });
    window.localStorage.setItem(
      'journal.location',
      JSON.stringify({ view: 'calendar', date: '2026-10-19', followToday: true }),
    );
    await h.mount();
    assert.match(h.query('[data-session-id]').getAttribute('aria-label'), new RegExp(named));
    await h.click(h.label('今日'));
    await h.click(h.query('.unassigned-queue summary'));
    assert.equal(h.query('.unassigned-queue').textContent.includes(named), false);
    assert.equal(h.query('.unassigned-queue').querySelectorAll('.unassigned-record').length, 1);
  } finally {
    await h.close();
  }
});
