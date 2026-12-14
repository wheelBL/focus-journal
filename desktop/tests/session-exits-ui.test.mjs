import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appDom } from './app-dom.mjs';

async function freeSession(h) {
  await h.mount();
  await h.click(h.button('先计时'));
  h.clock.advance(60000);
  await h.click(h.button('暂停'));
  h.clock.advance(120000);
  await h.click(h.button('恢复专注'));
  h.clock.advance(60000);
  await h.click(h.button('结束本次', h.query('.unassigned-timer')));
  await h.click(h.button('补充事项', h.label('刚结束的计时')));
  return h.service.snapshot().state.sessions.at(-1);
}
const escape = h =>
  h.action(() => h.query('dialog').dispatchEvent(new Event('cancel', { cancelable: true })));

test('discard is separate from defer; cancelling keeps the draft; restore returns original evidence to the queue', async () => {
  const h = await appDom();
  try {
    const record = await freeSession(h),
      tasks = h.service.snapshot().state.tasks.length;
    await h.input(h.label('这段时间做了什么'), '暂未关联的工作');
    await h.input(h.query('dialog textarea'), '完成问题定位');
    await h.click(h.button('放弃这段投入'));
    assert.equal(h.service.snapshot().state.deletedSessions.length, 0);
    await escape(h);
    assert.equal(h.label('这段时间做了什么').value, '暂未关联的工作');
    assert.equal(h.query('dialog textarea').value, '完成问题定位');
    await h.click(h.button('放弃这段投入'));
    await h.click(h.button('确认放弃投入'));
    let state = h.service.snapshot().state;
    assert.equal(state.sessions.length, 0);
    assert.equal(state.deletedSessions[0].summary, '完成问题定位');
    assert.equal(state.tasks.length, tasks);
    assert.equal(document.querySelector('.unassigned-queue'), null);
    assert.doesNotMatch(h.label('休息与下一次专注').textContent, /这一段已保存/);
    await h.click(h.button('已删除投入 (1)'));
    await h.click(h.button('恢复'));
    state = h.service.snapshot().state;
    assert.equal(state.sessions[0].id, record.id);
    assert.equal(state.sessions[0].taskId, null);
    assert.equal(state.sessions[0].durationMs, 120000);
    assert.deepEqual(state.sessions[0].segments, record.segments);
    await h.click(h.button('关闭'));
    await h.click(h.query('.unassigned-queue summary'));
    assert.match(h.query('.unassigned-queue').textContent, /完成问题定位/);
    assert.match(h.query('.today-progress-stats').textContent, /2 分钟/);
  } finally {
    await h.close();
  }
});

test('the pending queue can discard prior-day effort and cancellation does not mutate it', async () => {
  const h = await appDom();
  try {
    const record = await freeSession(h);
    await h.click(h.button('稍后补充'));
    await h.input(h.label('查看日期'), '2026-10-18');
    await h.click(h.query('.unassigned-queue summary'));
    await h.click(h.button('放弃投入'));
    await h.click(h.button('保留记录'));
    assert.equal(h.service.snapshot().state.sessions[0].id, record.id);
    await h.click(h.button('放弃投入'));
    await h.click(h.button('确认放弃投入'));
    assert.equal(h.service.snapshot().state.sessions.length, 0);
    assert.ok(h.button('已删除投入 (1)'));
  } finally {
    await h.close();
  }
});

test('defer and Escape save current progress without requiring a title or creating a task', async () => {
  const h = await appDom();
  try {
    const record = await freeSession(h),
      count = h.service.snapshot().state.tasks.length;
    await h.input(h.query('dialog textarea'), '尚未归类的进展');
    await h.click(h.button('保存进展，稍后补充'));
    assert.equal(h.service.snapshot().state.sessions[0].summary, '尚未归类的进展');
    await h.click(h.query('.unassigned-queue summary'));
    await h.click(h.button('补充事项', h.query('.unassigned-queue')));
    await h.input(h.query('dialog textarea'), '继续补全的最新进展');
    await escape(h);
    assert.equal(document.querySelector('dialog'), null);
    assert.equal(h.service.snapshot().state.sessions[0].summary, '继续补全的最新进展');
    assert.equal(h.service.snapshot().state.tasks.length, count);
    assert.equal(h.service.snapshot().state.sessions[0].id, record.id);
  } finally {
    await h.close();
  }
});

test('failed defer preserves the draft; pending writes block Esc, close and duplicate submissions', async () => {
  const h = await appDom();
  try {
    await freeSession(h);
    await h.input(h.query('dialog textarea'), '失败也保留');
    const real = window.journal.command;
    let reject,
      calls = 0;
    window.journal.command = c =>
      c.type === 'session.summary'
        ? (calls++,
          new Promise((_, r) => {
            reject = r;
          }))
        : real(c);
    await h.click(h.button('保存进展，稍后补充'));
    await escape(h);
    await h.click(h.label('关闭', h.query('dialog')));
    assert.equal(h.query('dialog textarea').value, '失败也保留');
    assert.equal(calls, 1);
    assert.equal(h.query('dialog').getAttribute('aria-busy'), 'true');
    await h.action(() => reject(Error('写入失败，请重试')));
    assert.match(h.query('dialog [role=alert]').textContent, /写入失败/);
    assert.equal(h.service.snapshot().state.sessions[0].summary, '');
    window.journal.command = real;
    await h.click(h.button('保存进展，稍后补充'));
    assert.equal(h.service.snapshot().state.sessions[0].summary, '失败也保留');
  } finally {
    await h.close();
  }
});

test('discard failure remains reviewable; restore failure remains visible and can be retried', async () => {
  const h = await appDom();
  try {
    const record = await freeSession(h);
    await h.click(h.button('放弃这段投入'));
    const real = window.journal.command;
    window.journal.command = async c => {
      if (c.type === 'session.delete') throw Error('无法写入回收站');
      return real(c);
    };
    await h.click(h.button('确认放弃投入'));
    assert.match(h.query('dialog [role=alert]').textContent, /无法写入/);
    assert.equal(h.service.snapshot().state.sessions[0].id, record.id);
    window.journal.command = real;
    await h.click(h.button('确认放弃投入'));
    await h.click(h.button('已删除投入 (1)'));
    window.journal.command = async c => {
      if (c.type === 'session.restore') throw Error('与现有记录重叠');
      return real(c);
    };
    await h.click(h.button('恢复'));
    assert.match(h.query('dialog [role=alert]').textContent, /重叠/);
    assert.equal(h.service.snapshot().state.deletedSessions.length, 1);
    window.journal.command = real;
    await h.click(h.button('恢复'));
    assert.equal(h.service.snapshot().state.deletedSessions.length, 0);
  } finally {
    await h.close();
  }
});

test('manual entry excludes hidden ancestors, preserves finished tasks, and cancellation writes nothing', async () => {
  const h = await appDom();
  try {
    const parent = h.add('已收起项目'),
      child = h.add('隐藏子项', parent),
      valid = h.add('已完成的正常事项');
    h.service.execute({
      type: 'outline.patch',
      payload: { id: parent, field: 'isProject', value: true },
    });
    h.service.execute({ type: 'task.status', payload: { id: child, status: 'done' } });
    h.service.execute({ type: 'project.archive', payload: { id: parent } });
    h.service.execute({ type: 'task.status', payload: { id: valid, status: 'done' } });
    await h.mount();
    await h.click(h.button('补记时间'));
    let picker = h.label('这段时间推进了哪个任务');
    assert.ok([...picker.options].some(o => o.value === valid));
    assert.ok(![...picker.options].some(o => o.value === child || o.value === parent));
    await h.input(h.label('这段时间的进展'), '不要保存的补记草稿');
    await h.click(h.button('取消'));
    assert.equal(h.service.snapshot().state.sessions.length, 0);
    await h.click(h.label('日历'));
    await h.key(h.query('.day-column'), 'Enter');
    await h.click(h.button('补记投入已经做过的事'));
    await h.click(h.button('关联已有事项'));
    picker = h.label('关联事项');
    assert.ok(![...picker.options].some(o => o.value === child));
    assert.ok([...picker.options].some(o => o.value === valid));
  } finally {
    await h.close();
  }
});

for (const flow of ['manual', 'calendar'])
  test(`${flow} saves keep the form open on errors and prevent closing during the write`, async () => {
    const h = await appDom();
    try {
      h.add('已有事项');
      await h.mount();
      if (flow === 'manual') await h.click(h.button('补记时间'));
      else {
        await h.click(h.label('日历'));
        await h.key(h.query('.day-column'), 'Enter');
        await h.click(h.button('补记投入已经做过的事'));
        await h.input(h.label('事项名称'), '保留日历草稿');
      }
      const real = window.journal.command;
      let reject;
      window.journal.command = c =>
        ['session.manual', 'calendar.save'].includes(c.type)
          ? new Promise((_, r) => {
              reject = r;
            })
          : real(c);
      await h.click(h.button(flow === 'manual' ? '保存记录' : '保存投入', h.query('dialog')));
      assert.equal(h.query('dialog').getAttribute('aria-busy'), 'true');
      assert.equal(typeof reject, 'function');
      await escape(h);
      await h.click(h.button('取消', h.query('dialog')));
      assert.ok(h.query('dialog'));
      await h.action(() => reject(Error('保存失败')));
      assert.match(h.query('dialog [role=alert]').textContent, /保存失败/);
      assert.equal(h.service.snapshot().state.sessions.length, 0);
      await h.click(h.button('取消'));
      assert.equal(document.querySelector('dialog'), null);
    } finally {
      await h.close();
    }
  });

test('named session summary retains edits on defer and survives external session deletion', async () => {
  const h = await appDom();
  try {
    const taskId = h.add('已关联事项');
    await h.mount();
    await h.command({ type: 'focus.start', payload: { taskId } });
    h.clock.advance(60000);
    await h.click(h.button('结束本次', h.query('.task-card')));
    await h.click(h.button('查看小结', h.label('刚结束的计时')));
    await h.input(h.label('本次推进了什么'), '已完成验证');
    await escape(h);
    assert.equal(h.service.snapshot().state.sessions[0].summary, '已完成验证');
    await h.command({ type: 'focus.start', payload: { taskId } });
    h.clock.advance(60000);
    await h.click(h.button('结束本次', h.query('.task-card')));
    await h.click(h.button('查看小结', h.label('刚结束的计时')));
    const id = h.service.snapshot().state.sessions.at(-1).id;
    await h.command({ type: 'session.delete', payload: { id } });
    assert.match(h.query('dialog').textContent, /已更新/);
    await h.click(h.button('返回'));
  } finally {
    await h.close();
  }
});

test('deferring a conflicting next step keeps both the journal value and the editable draft', async () => {
  const h = await appDom();
  try {
    const taskId = h.add('准备设计稿');
    await h.mount();
    await h.command({ type: 'focus.start', payload: { taskId } });
    h.clock.advance(60000);
    await h.click(h.button('结束本次', h.query('.task-card')));
    const id = h.service.snapshot().state.sessions[0].id;
    await h.input(h.label('顺手记一句下次从哪开始'), '核对标题');
    await h.click(h.button('查看小结', h.label('刚结束的计时')));
    await h.input(h.label('本次推进了什么'), '已完成草图');
    await h.command({
      type: 'session.next-action',
      payload: { id, expected: '', nextAction: '先确认范围' },
    });
    assert.match(h.query('dialog').textContent, /先确认范围/);
    await escape(h);
    assert.equal(
      document.querySelector('dialog') === null,
      true,
      'Esc should save the summary without forcing a next-step overwrite',
    );
    assert.equal(h.service.snapshot().state.sessions[0].summary, '已完成草图');
    assert.equal(h.get(taskId).nextAction, '先确认范围');
    assert.equal(h.label('顺手记一句下次从哪开始').value, '核对标题');
    await h.click(h.button('查看小结', h.label('刚结束的计时')));
    await h.click(h.button('继续使用草稿', h.query('dialog')));
    await h.click(h.button('保存小结'));
    assert.equal(h.get(taskId).nextAction, '核对标题');
    assert.equal(h.label('顺手记一句下次从哪开始').value, '');
  } finally {
    await h.close();
  }
});

test('an untouched summary follows external edits and does not revert them on close', async () => {
  const h = await appDom();
  try {
    const taskId = h.add('整理反馈');
    await h.mount();
    await h.command({ type: 'focus.start', payload: { taskId } });
    h.clock.advance(60000);
    await h.click(h.button('结束本次', h.query('.task-card')));
    await h.click(h.button('查看小结', h.label('刚结束的计时')));
    const id = h.service.snapshot().state.sessions[0].id;
    await h.command({ type: 'session.summary', payload: { id, summary: '外部补入的进展' } });
    assert.equal(h.label('本次推进了什么').value, '外部补入的进展');
    await escape(h);
    assert.equal(h.service.snapshot().state.sessions[0].summary, '外部补入的进展');
  } finally {
    await h.close();
  }
});

test('a saved next step is visible the next day and one click continues the right task', async () => {
  const h = await appDom();
  try {
    const quote = h.add('核对供应商报价'),
      mail = h.add('回邮件');
    h.service.execute({ type: 'item.focus', payload: { id: quote } });
    await h.mount();
    await h.click(h.button('开始 25 分钟', h.query('.today-next')));
    h.clock.advance(120000);
    await h.click(h.button('结束本次', h.query('.today-timer')));
    await h.click(h.button('查看小结', h.label('刚结束的计时')));
    await h.input(h.label('本次推进了什么'), '前两条报价已核对');
    await h.input(h.label('下次从哪开始'), '先核对第 3 条报价');
    await h.click(h.button('保存进展，稍后填写'));
    const lastQuote = h.service.snapshot().state.sessions.at(-1);
    await h.command({ type: 'focus.start', payload: { taskId: mail, skipEstimate: true } });
    h.clock.advance(60000);
    await h.click(h.button('结束本次', h.query('.today-timer')));
    await h.click(h.button('查看小结', h.label('刚结束的计时')));
    await h.input(h.label('本次推进了什么'), '邮件已发');
    await h.click(h.button('保存并休息 5 分钟'));
    assert.equal(h.label('休息剩余时间').textContent, '05:00');
    h.clock.advance(24 * 60 * 60000);
    await h.command({ type: 'task.select', payload: { id: mail } });
    assert.equal(h.label('查看日期').value, '2026-10-20');
    const card = h.query('.today-next');
    assert.equal(h.query('.task-title', card).textContent, '核对供应商报价');
    assert.equal(h.query('.resume-summary', card).textContent, '前两条报价已核对');
    assert.equal(h.query('.resume-next-action', card).textContent, '先核对第 3 条报价');
    assert.doesNotMatch(card.textContent, /邮件已发/);
    await h.click(h.button('继续 25 分钟', card));
    const [timer] = h.service.snapshot().timers;
    assert.equal(timer.taskId, quote);
    assert.notEqual(timer.sessionId, lastQuote.id);
    assert.equal(document.querySelector('dialog'), null);
  } finally {
    await h.close();
  }
});

test('next step survives blank or historical summaries and remains usable without a summary', async () => {
  const h = await appDom();
  try {
    const taskId = h.add('报价复核', 'inbox', { nextAction: '已有下一步' });
    for (const date of ['2026-10-18', '2026-10-19'])
      h.service.execute({ type: 'session.manual', payload: { taskId, date, minutes: 12 } });
    await h.mount();
    const nextCard = () => h.query('.today-next');
    assert.equal(nextCard().querySelector('.resume-summary'), null);
    assert.equal(h.query('.resume-next-action', nextCard()).textContent, '已有下一步');
    await h.click(h.button('补充本次推进了什么', h.query('.today-history')));
    assert.equal(h.label('下次从哪开始').value, '已有下一步');
    await h.input(h.label('下次从哪开始'), '   ');
    await h.input(h.label('本次推进了什么'), '看完第二份');
    await h.click(h.button('保存小结'));
    assert.equal(h.get(taskId).nextAction, '已有下一步');
    await h.input(h.label('查看日期'), '2026-10-18');
    await h.click(h.button('补充本次推进了什么', h.query('.today-history')));
    assert.equal(document.querySelector('[aria-label="下次从哪开始"]'), null);
    await h.input(h.label('本次推进了什么'), '较早的复核');
    await escape(h);
    await h.click(h.button('今天'));
    assert.equal(h.query('.resume-next-action', nextCard()).textContent, '已有下一步');
    await h.click(h.button('看完第二份', nextCard()));
    const record = h.label('本次记录');
    assert.match(record.textContent, /2026-10-19/);
    assert.match(record.textContent, /看完第二份/);
  } finally {
    await h.close();
  }
});

test('ordinary stop defaults to saving, then the receipt opens that exact session from another day or page', async () => {
  const h = await appDom();
  try {
    const task = h.add('审阅文稿');
    await h.mount();
    assert.equal(document.querySelector('[aria-label="今日完成归属"]'), null);
    const start = () =>
      h.command({ type: 'focus.start', payload: { taskId: task, skipEstimate: true } });
    await start();
    h.clock.advance(120000);
    await h.click(h.button('结束本次', h.query('.today-timer')));
    await h.click(h.button('查看小结', h.label('刚结束的计时')));
    const write = h.label('本次推进了什么');
    assert.equal(document.activeElement, write);
    await h.input(write, '保留第一段审阅意见');
    const primary = h.query('dialog .primary');
    assert.equal(primary.textContent, '保存小结');
    assert.equal(primary.type, 'submit');
    const original = window.journal.command;
    window.journal.command = async c => {
      if (c.type === 'session.summary') throw Error('写入失败');
      return original(c);
    };
    await h.click(primary);
    assert.equal(h.label('本次推进了什么').value, '保留第一段审阅意见');
    assert.equal(h.query('.toast').textContent.includes('查看本次记录'), false);
    window.journal.command = original;
    await h.action(() => h.query('dialog form').requestSubmit());
    assert.match(h.query('.toast').textContent, /小结已保存/);
    assert.equal(h.service.snapshot().state.settings.breakUntil, null);
    const first = h.service.snapshot().state.sessions.at(-1);
    assert.equal(first.summary, '保留第一段审阅意见');
    await start();
    h.clock.advance(60000);
    await h.click(h.button('结束并休息 5 分钟', h.query('.today-timer')));
    const later = h.service.snapshot().state.sessions.at(-1);
    assert.notEqual(later.id, first.id);
    assert.equal(h.label('休息剩余时间').textContent, '05:00');
    await h.input(h.label('查看日期'), '2026-10-18');
    await h.click(h.label('日历'));
    await h.click(h.button('查看本次记录'));
    const record = h.label('本次记录');
    assert.match(record.textContent, /审阅文稿/);
    assert.match(record.textContent, /2026-10-19/);
    assert.match(record.textContent, /2 分钟/);
    assert.match(record.textContent, /保留第一段审阅意见/);
    await h.click(h.button('关闭', record));
    await h.click(h.label('今日'));
    await h.input(h.label('查看日期'), first.date);
    await h.command({ type: 'task.status', payload: { id: task, status: 'done' } });
    assert.match(h.label('今日完成归属').textContent, /1 件/);
  } finally {
    await h.close();
  }
});
