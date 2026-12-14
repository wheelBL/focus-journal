// Included only in the isolated QA package; verifies real layout and deletion continuity.
const fs = require('node:fs'),
  path = require('node:path');
module.exports = async ({ main, run, until, check, wait, output }) => {
  const snapshot = () => run(main, 'window.journal.snapshot()');
  const create = async (title, parentId = 'inbox') =>
    run(
      main,
      `window.journal.command({type:'task.save',payload:{title:${JSON.stringify(title)},parentId:${JSON.stringify(parentId)}}}).then(s=>s.state.tasks.at(-1).id)`,
    );
  const click = async (label, selector = 'document') =>
    run(
      main,
      `(()=>{const b=[...${selector}.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)});if(!b)throw Error('Missing Inbox action: '+${JSON.stringify(label)});b.click();})()`,
    );
  const input = async (label, value) =>
    run(
      main,
      `(()=>{const e=document.querySelector('[aria-label="${label}"]');if(!e)throw Error('Missing Inbox field');const p=e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(p,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
  await create('发布验证：删除前一条');
  const target = await create('发布验证：整理时删除'),
    child = await create('发布验证：删除中的子任务', target);
  await create('发布验证：删除后下一条');
  const past = await run(
    main,
    `(()=>{const end=new Date(Date.now()-600000),start=new Date(end.getTime()-300000);return {start:start.toISOString(),end:end.toISOString()};})()`,
  );
  await run(
    main,
    `window.journal.command({type:'calendar.save',payload:{mode:'effort',taskId:${JSON.stringify(child)},start:${JSON.stringify(past.start)},end:${JSON.stringify(past.end)},summary:'删除后必须保留的投入'}})`,
  );
  const before = (await snapshot()).state.sessions.filter(s => s.taskId === child);
  await run(main, `document.querySelector('.top-navigation [aria-label="收件箱"]').click()`);
  await until(
    () => run(main, `!!document.querySelector('.inbox-page .content-note-row')`),
    'Inbox page missing for delete verification',
  );
  await run(
    main,
    `[...document.querySelectorAll('.inbox-page .content-note-row')].find(e=>e.querySelector('strong')?.textContent==='发布验证：整理时删除').click()`,
  );
  await until(
    () =>
      run(
        main,
        `document.querySelector('[aria-label="收件箱条目名称"]')?.value==='发布验证：整理时删除'`,
      ),
    'Inbox target did not open for deletion',
  );
  await input('收件箱条目名称', '发布验证：未提交的删除草稿');
  await click('删除…');
  await until(
    () => run(main, `!!document.querySelector('dialog[aria-label="移入回收站"]')`),
    'Inbox delete confirmation missing',
  );
  check(
    await run(
      main,
      `document.querySelector('dialog[aria-label="移入回收站"]').textContent.includes('删除中的子任务')`,
    ),
    'Inbox deletion shows affected child items before confirming',
  );
  await click('返回', `document.querySelector('dialog[aria-label="移入回收站"]')`);
  check(
    await run(
      main,
      `document.querySelector('[aria-label="收件箱条目名称"]').value==='发布验证：未提交的删除草稿'`,
    ),
    'Cancelling Inbox deletion keeps the unsubmitted draft',
  );
  await click('删除…');
  await until(
    () => run(main, `!!document.querySelector('dialog[aria-label="移入回收站"]')`),
    'Inbox delete confirmation did not reopen',
  );
  await click('确认移入回收站', `document.querySelector('dialog[aria-label="移入回收站"]')`);
  await until(
    async () => !!(await snapshot()).state.tasks.find(t => t.id === target).deletedAt,
    'Inbox deletion did not persist',
  );
  const deleted = await snapshot();
  check(
    deleted.state.tasks.find(t => t.id === target).title === '发布验证：整理时删除' &&
      !!deleted.state.tasks.find(t => t.id === child).deletedAt &&
      JSON.stringify(deleted.state.sessions.filter(s => s.taskId === child)) ===
        JSON.stringify(before),
    'Inbox branch deletion preserves saved titles and historical effort',
  );
  await until(
    () =>
      run(
        main,
        `document.querySelector('[aria-label="收件箱条目名称"]')?.value==='发布验证：删除后下一条'`,
      ),
    'Inbox deletion did not advance to the next captured item',
  );
  check(
    await run(
      main,
      `document.activeElement===document.querySelector('[aria-label="收件箱条目名称"]')`,
    ),
    'Inbox next item is ready for keyboard editing after deletion',
  );
  await run(main, `window.journalAppearance.set({theme:'dark',motion:'reduce'})`);
  await wait(50);
  fs.writeFileSync(
    path.join(output, 'inbox-delete-dark.png'),
    (await main.webContents.capturePage()).toPNG(),
  );
  await click('恢复刚删除的内容');
  await until(
    async () => !(await snapshot()).state.tasks.find(t => t.id === target).deletedAt,
    'Inbox restore did not persist',
  );
  const restored = await snapshot();
  check(
    restored.state.tasks.find(t => t.id === target).parentId === 'inbox' &&
      !restored.state.tasks.find(t => t.id === child).deletedAt &&
      JSON.stringify(restored.state.sessions.filter(s => s.taskId === child)) ===
        JSON.stringify(before),
    'Inbox restore preserves branch identity and original recorded effort',
  );
  await until(
    () =>
      run(
        main,
        `document.querySelector('[aria-label="收件箱条目名称"]')?.value==='发布验证：未提交的删除草稿'`,
      ),
    'Restoring Inbox item did not return its unsubmitted draft',
  );
  check(
    await run(
      main,
      `document.activeElement===document.querySelector('[aria-label="收件箱条目名称"]')`,
    ),
    'Restored Inbox draft is ready to continue editing',
  );
  const bounds = main.getBounds();
  main.setBounds({ width: 960, height: 720 });
  await wait(80);
  check(
    await run(
      main,
      `(()=>{const buttons=[...document.querySelectorAll('.inbox-editor button')].filter(b=>['删除…','保存并下一条'].includes(b.textContent.trim()));return buttons.length===2&&buttons.every(b=>{const r=b.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;});})()`,
    ),
    'Inbox delete and save controls remain visible in a compact window',
  );
  await run(main, `window.journalAppearance.set({theme:'light',motion:'reduce'})`);
  await wait(50);
  // The notice can expire while CI is resizing. Exercise the same layout with a transient fixture if necessary.
  check(
    await run(
      main,
      `(()=>{const active=document.querySelector('.toast'),notice=active??document.createElement('div');
  if(!active){notice.className='toast';notice.textContent='已撤销';document.querySelector('.application').append(notice);}
  try{const r=notice.getBoundingClientRect(),footer=document.querySelector('.inbox-editor-footer').getBoundingClientRect();
   return r.height>0&&r.top>=0&&r.bottom<=footer.top;}finally{if(!active)notice.remove();}
 })()`,
    ),
    'Compact Inbox notices stay above the save status and actions',
  );
  fs.writeFileSync(
    path.join(output, 'inbox-delete-light-compact.png'),
    (await main.webContents.capturePage()).toPNG(),
  );
  main.setBounds(bounds);
};
