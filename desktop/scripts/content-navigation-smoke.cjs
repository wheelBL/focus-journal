// Native geometry and interaction coverage, bundled into isolated QA packages only.
const fs = require('node:fs'),
  path = require('node:path');
module.exports = async ({ main, run, until, check, wait, output, groupId, childId }) => {
  const nav = async name => {
    await run(main, `document.querySelector('.top-navigation [aria-label="${name}"]').click()`);
    await wait(80);
  };
  const button = async (name, scope = 'document') =>
    run(
      main,
      `(()=>{const b=[...${scope}.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(name)});if(!b)throw Error('Missing button '+${JSON.stringify(name)});b.click();})()`,
    );
  const input = async (label, value) =>
    run(
      main,
      `(()=>{const e=document.querySelector('[aria-label="${label}"]');if(!e)throw Error('Missing input ${label}');const p=e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:e.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(p,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`,
    );
  const snap = () => run(main, 'window.journal.snapshot()');
  const screenshot = async name => {
    await wait(80);
    fs.writeFileSync(
      path.join(output, name + '.png'),
      (await main.webContents.capturePage()).toPNG(),
    );
  };
  check(
    await run(
      main,
      `(()=>{const nav=document.querySelector('.top-navigation');return nav.parentElement.classList.contains('sidebar')&&[...nav.querySelectorAll('button')].map(b=>b.getAttribute('aria-label')).join(',')==='今日,收件箱,任务,笔记,提醒,日历,回顾';})()`,
    ),
    'One stable sidebar contains seven direct primary entries',
  );
  const note = await run(
    main,
    `window.journal.command({type:'outline.create',payload:{title:'发布验证：关联工作笔记',kind:'note',parentId:${JSON.stringify(childId)}}}).then(s=>s.state.tasks.at(-1).id)`,
  );
  await run(
    main,
    `window.journal.command({type:'outline.patch',payload:{id:${JSON.stringify(note)},field:'description',value:'原文保留，笔记不计为待办。'}})`,
  );
  await nav('任务');
  await until(
    () => run(main, `!!document.querySelector('[data-content-group="${groupId}"]')`),
    'Shared group picker missing',
  );
  await run(
    main,
    `document.querySelector('[data-content-group="${groupId}"]>button:last-child').click()`,
  );
  await until(
    () =>
      run(
        main,
        `document.querySelector('[data-content-group="${groupId}"]>button:last-child').getAttribute('aria-pressed')==='true'`,
      ),
    'Group not selected',
  );
  check(
    await run(main, `!document.querySelector('[data-outline-id="${note}"]')`),
    'Notes do not masquerade as tasks in task-only projection',
  );
  await run(
    main,
    `window.journal.command({type:'focus.start',payload:{taskId:${JSON.stringify(childId)},skipEstimate:true}})`,
  );
  const session = (await snap()).timers.find(t => t.taskId === childId).sessionId;
  await nav('笔记');
  await until(
    () => run(main, `!!document.querySelector('.notes-page .content-note-row')`),
    'Notes page missing',
  );
  check(
    await run(
      main,
      `document.querySelector('[data-content-group="${groupId}"]>button:last-child').getAttribute('aria-pressed')==='true'`,
    ),
    'Switching task to notes preserves explicit shared group',
  );
  await run(
    main,
    `[...document.querySelectorAll('.notes-page .content-note-row')].find(e=>e.querySelector('strong')?.textContent==='发布验证：关联工作笔记').click()`,
  );
  await input('笔记正文', '保留未保存的编辑内容，切换后继续写。');
  await run(
    main,
    `(()=>{const e=document.querySelector('[aria-label="笔记正文"]');e.focus();e.setSelectionRange(4,7);document.dispatchEvent(new Event('selectionchange',{bubbles:true}));})()`,
  );
  await wait(40);
  await nav('提醒');
  await until(
    () => run(main, `!!document.querySelector('.reminders-page')`),
    'Reminders page missing',
  );
  check(
    await run(
      main,
      `document.querySelector('[data-content-group="${groupId}"]>button:last-child').getAttribute('aria-pressed')==='true'`,
    ),
    'Reminders shares group without rewriting task relations',
  );
  await nav('笔记');
  await until(
    () =>
      run(
        main,
        `document.querySelector('[aria-label="笔记正文"]')?.value==='保留未保存的编辑内容，切换后继续写。'`,
      ),
    'Note draft lost on module round trip',
  );
  check(
    await run(
      main,
      `(()=>{const e=document.querySelector('[aria-label="笔记正文"]');return e.selectionStart===4&&e.selectionEnd===7;})()`,
    ),
    'Note selection restored across modules',
  );
  await button('保存笔记');
  await until(
    async () =>
      (await snap()).state.tasks.find(t => t.id === note).description ===
      '保留未保存的编辑内容，切换后继续写。',
    'Note save did not persist',
  );
  const beforeGenerateTop = await run(
    main,
    `document.querySelector('.content-detail-pane').scrollTop`,
  );
  await run(
    main,
    `[...document.querySelectorAll('.content-note-actions button')].find(b=>b.textContent.endsWith('生成任务')).click()`,
  );
  await input('生成任务名称', '发布验证：从资料提取任务');
  await button('生成任务', `document.querySelector('[aria-label="从笔记生成任务"]')`);
  await until(
    async () => (await snap()).state.tasks.some(t => t.title === '发布验证：从资料提取任务'),
    'Task generation missing',
  );
  const after = await snap(),
    generated = after.state.tasks.find(t => t.title === '发布验证：从资料提取任务');
  check(
    after.state.tasks.find(t => t.id === note).relatedTaskIds.includes(generated.id) &&
      generated.parentId === after.state.tasks.find(t => t.id === childId).parentId &&
      after.state.tasks.find(t => t.id === note).parentId === childId,
    'Generate task preserves original note identity, hierarchy, body and links nearest group',
  );
  await button('继续写笔记');
  await wait(80);
  check(
    await run(
      main,
      `document.activeElement===document.querySelector('[aria-label="笔记正文"]')&&Math.abs(document.querySelector('.content-detail-pane').scrollTop-${beforeGenerateTop})<2`,
    ),
    'Continue writing restores textarea focus and enclosing reading position',
  );
  await screenshot('content-notes-light');
  await nav('提醒');
  await until(
    () => run(main, `!!document.querySelector('.reminders-page')`),
    'Reminders reopen missing',
  );
  await button('新增提醒');
  await input('提醒名称', '发布验证：每天回顾资料');
  const future = await run(
    main,
    `(()=>{const d=new Date(Date.now()+86400000);d.setHours(9,0,0,0);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')+'T09:00';})()`,
  );
  await input('提醒时间', future);
  await run(main, `document.querySelector('[aria-label="重复提醒"]').click()`);
  await button('保存提醒');
  await until(
    async () => (await snap()).state.tasks.some(t => t.title === '发布验证：每天回顾资料'),
    'Direct reminder not persisted',
  );
  const reminder = (await snap()).state.tasks.find(t => t.title === '发布验证：每天回顾资料');
  check(
    reminder.itemType === 'reminder' &&
      reminder.recurrence.unit === 'day' &&
      reminder.parentId === groupId,
    'Independent reminder created directly with schedule, repeat and current group',
  );
  check(
    (await snap()).timers.find(t => t.taskId === childId)?.sessionId === session,
    'Cross-content editing and reminders preserve active session',
  );
  await run(main, `window.journalAppearance.set({theme:'dark',motion:'reduce'})`);
  await screenshot('content-reminders-dark');
  check(
    await run(
      main,
      `document.documentElement.scrollWidth<=innerWidth&&document.querySelector('.content-detail-pane').getBoundingClientRect().right<=innerWidth`,
    ),
    'New content columns fit native window',
  );
  await nav('收件箱');
  await until(
    () => run(main, `!!document.querySelector('[aria-label="整理当前内容"]')`),
    'Inbox editor missing',
  );
  await run(
    main,
    `[...document.querySelectorAll('.inbox-page .content-note-row')].find(e=>e.textContent.includes('发布验证：待整理笔记')).click()`,
  );
  await run(
    main,
    `(()=>{const body=document.querySelector('.inbox-body');if(!body.open)body.querySelector('summary').click();})()`,
  );
  await input('收件箱条目正文', '已明确归属，不需要跳到别的页面。');
  await input('归属分组', groupId);
  const remaining = await run(
    main,
    `document.querySelectorAll('.inbox-page .content-note-row').length`,
  );
  await button(remaining === 1 ? '保存并结束整理' : '保存并下一条');
  await until(
    async () =>
      (await snap()).state.tasks.some(
        t => t.title === '发布验证：待整理笔记' && t.parentId === groupId,
      ),
    'Inbox save and next did not organize',
  );
  check(
    await run(
      main,
      `!!document.querySelector('.inbox-page')&&!document.querySelector('[aria-label="共享分组"]')&&!document.querySelector('.inbox-page .content-list-pane').textContent.includes('发布验证：待整理笔记')`,
    ),
    'Inbox organizes atomically, advances in place, and ignores content scope',
  );
  await screenshot('content-inbox-dark');
  await nav('任务');
  await until(
    () => run(main, `!!document.querySelector('.outline-scroll')`),
    'Task tree missing after content round trip',
  );
  await input('搜索全部内容', '发布验证');
  await until(
    () => run(main, `!!document.querySelector('[data-search-item="${note}"]')`),
    'Global note search missing',
  );
  const searchTop = await run(
    main,
    `(()=>{const pane=document.querySelector('.main');pane.scrollTop=300;return pane.scrollTop;})()`,
  );
  check(searchTop > 0, 'Search contains a real scrollable result list');
  await run(main, `document.querySelector('[data-search-item="${note}"] button').click()`);
  await until(
    () =>
      run(
        main,
        `!!document.querySelector('.external-detail-drawer:not([hidden]) .task-inspector')`,
      ),
    'Search source did not open in-place preview',
  );
  check(
    await run(
      main,
      `(()=>{const r=document.querySelector('.external-detail-drawer:not([hidden])').getBoundingClientRect(),nav=document.querySelector('.sidebar').getBoundingClientRect();return r.top>=40&&r.left>=nav.right&&r.right<=innerWidth&&r.bottom<=innerHeight;})()`,
    ),
    'Search preview fits workspace and keeps navigation accessible',
  );
  await button('← 返回原内容', `document.querySelector('.external-detail-drawer:not([hidden])')`);
  check(
    await run(
      main,
      `document.querySelector('[aria-label="搜索全部内容"]').value==='发布验证'&&document.querySelector('.main').scrollTop===${searchTop}&&!document.querySelector('.external-detail-drawer:not([hidden])')`,
    ),
    'Preview back returns to original search without clearing query or scroll',
  );
  await run(main, `document.querySelector('[aria-label="关闭搜索"]').click()`);
  await run(
    main,
    `window.journal.command({type:'focus.stop',payload:{sessionId:${JSON.stringify(session)}}})`,
  );
};
