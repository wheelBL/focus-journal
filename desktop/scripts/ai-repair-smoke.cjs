// Isolated packaged QA: no personal provider, credentials or journal are used.
const http = require('node:http'),
  fs = require('node:fs'),
  path = require('node:path');
module.exports = async ({ main, run, until, check, output }) => {
  const key = 'qa-repair-synthetic-key',
    sockets = new Set(),
    requests = [];
  let taskId,
    reviewDate,
    configured = false,
    replyRepair;
  const respond = (res, command) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
    const plan = {
      summary: '按已确认的安排调整日期，等待你确认。',
      changes: [
        {
          reason:
            requests.length > 2
              ? '用户已确认这是失效且可撤销的个人计划，没有外部承诺；下一步仍待判断，今天回顾避免遗漏。'
              : '同时调整计划与截止，保留原来的时间间隔。',
          command,
        },
      ],
    };
    for (const delta of [
      { content: '已核对日期安排。' },
      {
        tool_calls: [
          {
            index: 0,
            id: 'qa-repair-plan',
            type: 'function',
            function: { name: 'propose_changes', arguments: JSON.stringify(plan) },
          },
        ],
      },
    ])
      res.write(
        `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`,
      );
    res.end(
      `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] })}\n\ndata: [DONE]\n\n`,
    );
  };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', c => {
      raw += c;
      if (raw.length > 300000) req.destroy();
    });
    req.on('error', () => {});
    req.on('end', () => {
      try {
        if (req.method !== 'POST' || req.url !== '/v1/chat/completions') throw Error();
        requests.push({
          authorized: req.headers.authorization === `Bearer ${key}`,
          body: JSON.parse(raw),
        });
        if (requests.length === 1)
          respond(res, {
            type: 'outline.patch',
            payload: { id: taskId, field: 'plannedDate', value: '2026-11-06' },
          });
        else if (requests.length === 2)
          replyRepair = () =>
            respond(res, {
              type: 'task.plan',
              payload: { id: taskId, date: '2026-11-06', dueAt: '2026-11-07' },
            });
        else if (requests.length === 3)
          respond(res, {
            type: 'outline.patch',
            payload: { id: taskId, field: 'dueAt', value: null },
          });
        else if (requests.length === 4)
          respond(res, {
            type: 'task.plan',
            payload: {
              id: taskId,
              date: '2026-11-03',
              dueAt: null,
              review: { nextDate: reviewDate },
            },
          });
        else throw Error();
      } catch {
        res.writeHead(400);
        res.end();
      }
    });
  });
  server.on('connection', socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  const snapshot = () => run(main, 'window.journal.snapshot()');
  try {
    check((await snapshot()).demo === true, 'AI repair uses an isolated synthetic profile');
    // Chromium blocks several low service ports; choose a high test-only port.
    for (let attempt = 0; ; attempt++) {
      try {
        await new Promise((resolve, reject) => {
          const fail = e => reject(e);
          server.once('error', fail);
          server.listen(20000 + Math.floor(Math.random() * 40000), '127.0.0.1', () => {
            server.off('error', fail);
            resolve();
          });
        });
        break;
      } catch (error) {
        if (error.code !== 'EADDRINUSE' || attempt === 9) throw error;
      }
    }
    taskId = await run(
      main,
      `(async()=>{const s=await window.journal.command({type:'task.save',payload:{title:'修正验证：交付准备',parentId:null,plannedDate:'2026-11-03',dueAt:'2026-11-04'}});return s.state.tasks.at(-1).id;})()`,
    );
    // task.save's planned field is deliberately set through the shared schedule command.
    await run(
      main,
      `window.journal.command({type:'task.plan',payload:{id:${JSON.stringify(taskId)},date:'2026-11-03',dueAt:'2026-11-04'}})`,
    );
    const original = await snapshot(),
      effort = JSON.stringify(original.state.sessions),
      date = new Date(original.now);
    reviewDate = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    await run(
      main,
      `window.journalAI.configure({baseUrl:'http://127.0.0.1:${server.address().port}/v1',model:'synthetic',apiKey:${JSON.stringify(key)}})`,
    );
    configured = true;
    await run(main, 'window.journalAI.reset()');
    await run(main, `document.querySelector('.sidebar-bottom [aria-label="AI 助手"]').click()`);
    await until(
      () =>
        run(
          main,
          `!!document.querySelector('aside.ai-assistant-panel:not([hidden]) [aria-label="给 AI 的问题"]')`,
        ),
      'AI repair panel missing',
    );
    await run(main, `document.querySelector('[aria-label="查看参考范围"]').click()`);
    await run(
      main,
      `(()=>{const e=document.querySelector('[aria-label="AI 分析范围"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,'all');e.dispatchEvent(new Event('change',{bubbles:true}));const q=document.querySelector('[aria-label="给 AI 的问题"]');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(q,'将修正验证：交付准备的计划开始和截止都延后三天，不改变其他内容。');q.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    await run(main, `document.querySelector('[aria-label="关闭参考范围"]').click()`);
    await until(
      () =>
        run(
          main,
          `!![...document.querySelectorAll('aside.ai-assistant-panel:not([hidden]) button')].find(b=>b.textContent.trim()==='生成建议'&&!b.disabled)`,
        ),
      'AI repair composer not ready',
    );
    await run(
      main,
      `[...document.querySelectorAll('aside.ai-assistant-panel:not([hidden]) button')].find(b=>b.textContent.trim()==='生成建议').click()`,
    );
    await until(() => !!replyRepair, 'Provider did not receive correction request');
    await until(
      () => run(main, `window.journalAI.get().then(s=>s.phase==='running'&&s.repair?.attempt===1)`),
      'Repair progress not exposed',
    );
    check(
      await run(
        main,
        `document.querySelector('.ai-transcript').textContent.includes('正在调整建议')&&!document.querySelector('[aria-label^="确认应用"]')`,
      ),
      'Repair progress is visible without executable invalid proposals',
    );
    fs.writeFileSync(
      path.join(output, 'ai-repair-progress.png'),
      (await main.webContents.capturePage()).toPNG(),
    );
    const feedback = JSON.stringify(requests[1].body.messages);
    check(
      requests.every(r => r.authorized) &&
        feedback.includes(taskId) &&
        feedback.includes('2026-11-04') &&
        feedback.includes('2026-11-06'),
      'Correction receives target and conflicting dates with synthetic credentials',
    );
    check(
      JSON.stringify((await snapshot()).state.tasks) === JSON.stringify(original.state.tasks),
      'Automatic correction has not changed tasks',
    );
    replyRepair();
    await until(
      () => run(main, `window.journalAI.get().then(s=>s.phase==='done'&&s.suggestions.length===1)`),
      'Corrected schedule proposal missing',
    );
    const result = await run(main, 'window.journalAI.get()');
    check(
      result.suggestions[0].before.includes('2026-11-03') &&
        result.suggestions[0].after.includes('2026-11-06') &&
        result.suggestions[0].after.includes('2026-11-07'),
      'One proposal previews both corrected dates',
    );
    await run(main, `document.querySelector('#ai-proposals-tab').click()`);
    await until(
      () =>
        run(
          main,
          `!!document.querySelector('.ai-suggestion [aria-label^="确认应用"]:not(:disabled)')`,
        ),
      'Corrected proposal cannot be confirmed',
    );
    fs.writeFileSync(
      path.join(output, 'ai-repair-corrected.png'),
      (await main.webContents.capturePage()).toPNG(),
    );
    await run(
      main,
      `document.querySelector('.ai-suggestion [aria-label^="确认应用"]:not(:disabled)').click()`,
    );
    await until(async () => {
      const t = (await snapshot()).state.tasks.find(t => t.id === taskId);
      return t.plannedDate === '2026-11-06' && t.dueAt === '2026-11-07';
    }, 'Schedule dates were not applied together');
    check(
      (await run(main, 'window.journalAI.get()')).suggestions[0].state === 'applied',
      'Explicit confirmation applies the corrected schedule once',
    );
    await run(main, `window.journal.command({type:'history.undo',payload:{}})`);
    const restored = await snapshot(),
      task = restored.state.tasks.find(t => t.id === taskId);
    check(
      task.plannedDate === '2026-11-03' && task.dueAt === '2026-11-04',
      'One undo restores both schedule fields',
    );
    check(
      JSON.stringify(restored.state.sessions) === effort,
      'Correction and undo preserve real effort',
    );
    check(requests.length === 2, 'One invalid proposal uses one bounded correction request');
    await run(
      main,
      `(()=>{const q=document.querySelector('[aria-label="给 AI 的问题"]');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(q,${JSON.stringify('这是我自己的旧计划，已经失效，可以撤销，没有对外承诺。请安排在 ' + reviewDate + ' 重新判断下一步。')});q.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    await until(
      () =>
        run(
          main,
          `!![...document.querySelectorAll('aside.ai-assistant-panel:not([hidden]) button')].find(b=>b.textContent.trim()==='继续对话'&&!b.disabled)`,
        ),
      'Deadline follow-up not ready',
    );
    await run(
      main,
      `[...document.querySelectorAll('aside.ai-assistant-panel:not([hidden]) button')].find(b=>b.textContent.trim()==='继续对话').click()`,
    );
    await until(
      () =>
        run(
          main,
          `window.journalAI.get().then(s=>s.turns.length===2&&s.phase==='done'&&s.suggestions.length===1)`,
        ),
      'Deadline safeguard did not produce an atomic review',
    );
    const reviewResult = await run(main, 'window.journalAI.get()'),
      pending = (await snapshot()).state.tasks.find(t => t.id === taskId);
    check(
      requests.length === 4 && reviewResult.repair?.attempt === 1,
      'Unprotected deadline removal triggers correction',
    );
    check(
      pending.dueAt === '2026-11-04' && !pending.reviewSchedule?.enabled,
      'Rejected deadline clearing leaves the original due date visible',
    );
    check(
      reviewResult.suggestions[0].after.includes(reviewDate) &&
        reviewResult.suggestions[0].after.includes('审视'),
      'Clearing deadline previews the review fallback together',
    );
    await run(main, `document.querySelector('#ai-proposals-tab').click()`);
    fs.writeFileSync(
      path.join(output, 'ai-deadline-review.png'),
      (await main.webContents.capturePage()).toPNG(),
    );
    await run(
      main,
      `document.querySelector('.ai-suggestion [aria-label^="确认应用"]:not(:disabled)').click()`,
    );
    await until(async () => {
      const t = (await snapshot()).state.tasks.find(t => t.id === taskId);
      return (
        t.dueAt === null && t.reviewSchedule?.nextDate === reviewDate && t.reviewSchedule.enabled
      );
    }, 'Deadline and review did not apply atomically');
    check(true, 'One confirmation clears the deadline and enables dated review');
    await run(
      main,
      `document.querySelector('aside.ai-assistant-panel:not([hidden]) [aria-label="关闭 AI 助手"]').click()`,
    );
    await until(
      () => run(main, `!document.querySelector('aside.ai-assistant-panel:not([hidden])')`),
      'Repair panel did not close',
    );
    await run(
      main,
      `(()=>{window.sessionStorage.setItem('review-tab','effort');document.querySelector('.top-navigation [aria-label="今日"]').click();})()`,
    );
    await until(
      () => run(main, `!!document.querySelector('[aria-label="打开需要重新判断的事项"]')`),
      'Today review entry missing',
    );
    check(
      await run(
        main,
        `document.querySelector('[aria-label="待回顾事项"]').textContent.includes('需要重新判断')`,
      ),
      'Today surfaces reconsideration without an overdue label',
    );
    await run(main, `document.querySelector('[aria-label="打开需要重新判断的事项"]').click()`);
    await until(
      () =>
        run(
          main,
          `document.querySelector('[data-review-tab="items"]')?.getAttribute('aria-selected')==='true'&&!![...document.querySelectorAll('.review-queue>button')].find(b=>b.textContent.includes('修正验证：交付准备'))`,
        ),
      'Today did not open due item reviews directly',
    );
    await run(
      main,
      `[...document.querySelectorAll('.review-queue>button')].find(b=>b.textContent.includes('修正验证：交付准备')).click()`,
    );
    await until(
      () =>
        run(
          main,
          `document.querySelector('.review-current-top')?.textContent.includes('修正验证：交付准备')`,
        ),
      'Review selection missing',
    );
    check(
      await run(
        main,
        `document.querySelector('.review-current-top').textContent.includes('需要重新判断')&&!document.querySelector('[data-outline-id="${taskId}"]').classList.contains('row-overdue')`,
      ),
      'Review is due for reconsideration and task is not overdue',
    );
    fs.writeFileSync(
      path.join(output, 'ai-deadline-review-applied.png'),
      (await main.webContents.capturePage()).toPNG(),
    );
    check(
      JSON.stringify((await snapshot()).state.sessions) === effort,
      'Review navigation preserves effort',
    );
    await run(main, `window.journal.command({type:'history.undo',payload:{}})`);
    const undone = (await snapshot()).state.tasks.find(t => t.id === taskId);
    check(
      undone.dueAt === '2026-11-04' && !undone.reviewSchedule?.enabled,
      'One undo restores deadline and review together',
    );
  } finally {
    fs.writeFileSync(
      path.join(output, 'ai-repair-evidence.json'),
      JSON.stringify(
        {
          requests: requests.map(r => ({
            authorized: r.authorized,
            messages: r.body.messages?.length,
          })),
          port: server.address()?.port,
        },
        null,
        2,
      ),
    );
    if (configured)
      try {
        await run(main, 'window.journalAI.cancel().then(()=>window.journalAI.clearKey())');
      } catch {}
    for (const socket of sockets) socket.destroy();
    await new Promise(resolve => server.close(() => resolve()));
  }
};
