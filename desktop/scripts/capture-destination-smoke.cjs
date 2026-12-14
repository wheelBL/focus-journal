// Runs only in the isolated QA package. No personal profile is opened.
const { BrowserWindow } = require('electron');
const fs = require('node:fs'),
  path = require('node:path');
module.exports = async ({ main, run, until, check, wait, output }) => {
  const input = async (w, selector, value) =>
    run(
      w,
      `(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw Error('Missing capture field');const proto=el.tagName==='SELECT'?HTMLSelectElement.prototype:el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`,
    );
  const click = async (w, label) =>
    run(
      w,
      `(()=>{const el=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)});if(!el)throw Error('Missing capture button');el.click();})()`,
    );
  const snapshot = () => run(main, 'window.journal.snapshot()');
  const inboxCount = s =>
    s.state.tasks.filter(
      t => t.parentId === 'inbox' && t.status === 'open' && !t.deletedAt && !t.archived,
    ).length;
  const item = async title => (await snapshot()).state.tasks.find(t => t.title === title);
  await run(main, `document.querySelector('.top-navigation [aria-label="今日"]').click()`);
  await until(
    () => run(main, `!!document.querySelector('.today-page .semantic-capture')`),
    'Today capture missing',
  );
  const before = await snapshot();
  await input(
    main,
    '.today-page [aria-label="快速添加事项名称"]',
    'o 今天14:00-15:00 发布验证：直接记录事件',
  );
  await until(
    () => run(main, `document.querySelector('.capture-parent')?.textContent.includes('不分组')`),
    'Event preview did not default ungrouped',
  );
  await click(main, '保存记录');
  await until(() => item('发布验证：直接记录事件'), 'Direct event missing');
  const automatic = await item('发布验证：直接记录事件');
  check(
    automatic.itemType === 'event' &&
      automatic.parentId === null &&
      !!automatic.eventAt &&
      !!automatic.eventEnd,
    'Today event saves directly with its dates and no mandatory group',
  );
  check(
    inboxCount(await snapshot()) === inboxCount(before),
    'Automatic event does not increase Inbox review count',
  );
  await run(main, 'window.journal.capture.open()');
  await until(
    () =>
      BrowserWindow.getAllWindows().some(
        w => w.isVisible() && w.webContents.getURL().includes('panel=capture'),
      ),
    'Native capture missing',
  );
  const capture = BrowserWindow.getAllWindows().find(w =>
    w.webContents.getURL().includes('panel=capture'),
  );
  await until(
    () => run(capture, `!!document.querySelector('[aria-label="快速添加事项名称"]')`),
    'Native capture form missing',
  );
  await input(capture, '[aria-label="快速添加事项名称"]', 'o 今天 发布验证：待澄清事件');
  await input(capture, '[aria-label="保存去向"]', 'inbox');
  await run(capture, 'window.journal.capture.close()');
  await wait(70);
  await run(main, 'window.journal.capture.open()');
  await until(() => capture.isVisible(), 'Capture did not return');
  check(
    await run(
      capture,
      `document.querySelector('[aria-label="保存去向"]').value==='inbox'&&document.querySelector('[aria-label="快速添加事项名称"]').value.includes('待澄清事件')`,
    ),
    'Native quick capture retains destination and draft on close/reopen',
  );
  check(
    await run(
      capture,
      `document.documentElement.scrollWidth<=innerWidth&&document.querySelector('button[type="submit"]').getBoundingClientRect().bottom<=innerHeight`,
    ),
    'Capture destination and save fit the small native window',
  );
  fs.writeFileSync(
    path.join(output, 'capture-destination.png'),
    (await capture.webContents.capturePage()).toPNG(),
  );
  await click(capture, '保存记录');
  await until(() => item('发布验证：待澄清事件'), 'Explicit Inbox event missing');
  const pending = await item('发布验证：待澄清事件');
  check(
    pending.parentId === 'inbox' && inboxCount(await snapshot()) === inboxCount(before) + 1,
    'Explicit organize-later event remains in Inbox',
  );
  await run(main, `document.querySelector('.top-navigation [aria-label="收件箱"]').click()`);
  await until(() => run(main, `!!document.querySelector('.inbox-page')`), 'Inbox missing');
  await run(
    main,
    `[...document.querySelectorAll('.inbox-page .content-note-row')].find(b=>b.textContent.includes('发布验证：待澄清事件')).click()`,
  );
  const organizeLabel = inboxCount(before) === 0 ? '保存并结束整理' : '保存并移出收件箱';
  await until(
    () =>
      run(
        main,
        `document.querySelector('.inbox-editor button[type="submit"]')?.textContent.trim()===${JSON.stringify(organizeLabel)}`,
      ),
    'Direct event processing action missing',
  );
  await click(main, organizeLabel);
  await until(
    async () => (await item('发布验证：待澄清事件'))?.parentId === null,
    'Event not organized',
  );
  const organized = await item('发布验证：待澄清事件');
  check(
    organized.id === pending.id &&
      organized.itemType === 'event' &&
      organized.eventAt === pending.eventAt &&
      inboxCount(await snapshot()) === inboxCount(before),
    'Organizing event preserves identity/date and removes its Inbox reminder count',
  );
};
