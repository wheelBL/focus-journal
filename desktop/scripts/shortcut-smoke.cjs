// Native keyboard delivery and layout checks; isolated QA packages only.
const fs = require('node:fs'),
  path = require('node:path');
module.exports = async ({ main, run, until, check, wait, output }) => {
  const press = async (key, modifiers = ['control']) => {
    main.focus();
    main.webContents.sendInputEvent({ type: 'keyDown', keyCode: key, modifiers });
    main.webContents.sendInputEvent({ type: 'keyUp', keyCode: key, modifiers });
    await wait(70);
  };
  const nav = async name => {
    await run(main, `document.querySelector('.top-navigation [aria-label="${name}"]').click()`);
    await wait(100);
  };
  const focused = label =>
    run(main, `document.activeElement===document.querySelector('[aria-label="${label}"]')`);
  const button = async name =>
    run(
      main,
      `(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(name)});if(!b)throw Error('Missing button '+${JSON.stringify(name)});b.click();})()`,
    );
  for (const [page, label] of [
    ['任务', '在事项树中搜索'],
    ['笔记', '搜索笔记'],
    ['提醒', '搜索提醒'],
  ]) {
    await nav(page);
    await until(
      () => run(main, `!!document.querySelector('[aria-label="${label}"]')`),
      'Current list search missing',
    );
    await press('F');
    check(await focused(label), `Native Ctrl+F focuses ${page} search`);
  }
  await press('K');
  check(await focused('搜索全部内容'), 'Native Ctrl+K searches all content');
  await press(',');
  await until(
    () => run(main, `!!document.querySelector('.settings-page')`),
    'Settings keyboard entry missing',
  );
  await button('快捷键');
  await until(
    () =>
      run(
        main,
        `!!document.querySelector('#shortcut-search-current')&&!document.querySelector('#settings-shortcuts').closest('[hidden]')`,
      ),
    'Shortcut category missing',
  );
  await run(main, `document.querySelector('#shortcut-search-current').focus()`);
  await press('G');
  check(
    await run(
      main,
      `document.activeElement.id==='shortcut-search-current'&&document.activeElement.value==='Ctrl + G'`,
    ),
    'Native recorder captures a chord without triggering navigation',
  );
  await button('保存快捷键设置');
  await until(
    () =>
      run(
        main,
        `document.querySelector('#settings-shortcuts').textContent.includes('快捷键已保存')`,
      ),
    'Shortcut save missing',
  );
  check(
    await run(
      main,
      `JSON.parse(localStorage.getItem('journal.shortcuts.v1'))['search-current']==='Primary+G'`,
    ),
    'Saved chord persists in device storage',
  );
  const original = main.getBounds();
  main.setSize(1000, 720);
  await wait(100);
  check(
    await run(
      main,
      `(()=>{const scope=document.querySelector('#settings-shortcuts'),r=scope.getBoundingClientRect();return [...scope.querySelectorAll('.shortcut-setting-row')].every(e=>e.getBoundingClientRect().right<=innerWidth)&&r.left>=0;})()`,
    ),
    'Shortcut controls fit a narrow native window',
  );
  check(
    await run(
      main,
      `(()=>{const q=document.querySelector('[aria-label="退出专注记"]'),s=document.querySelector('.sidebar-app-actions [aria-label="设置"]'),r=q.getBoundingClientRect(),t=s.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&r.width>0&&Math.abs(r.top-t.top)<2;})()`,
    ),
    'Settings and Quit are visible side by side at the bottom',
  );
  await run(main, `window.journalAppearance.set({theme:'light',motion:'reduce'})`);
  await wait(80);
  fs.writeFileSync(
    path.join(output, 'shortcuts-light.png'),
    (await main.webContents.capturePage()).toPNG(),
  );
  await run(main, `window.journalAppearance.set({theme:'dark',motion:'reduce'})`);
  await wait(80);
  fs.writeFileSync(
    path.join(output, 'shortcuts-dark.png'),
    (await main.webContents.capturePage()).toPNG(),
  );
  await run(main, `document.querySelector('.main').scrollTop=1000`);
  await wait(80);
  check(
    await run(
      main,
      `(()=>{const m=document.querySelector('.main'),bar=document.querySelector('.shortcut-save-bar'),r=bar.getBoundingClientRect();return m.scrollTop>500&&r.top>=m.getBoundingClientRect().top-1&&r.bottom<=innerHeight;})()`,
    ),
    'Save controls stay visible while editing lower shortcut rows',
  );
  fs.writeFileSync(
    path.join(output, 'shortcuts-save-bar.png'),
    (await main.webContents.capturePage()).toPNG(),
  );
  main.setBounds(original);
  await nav('任务');
  await until(
    () => run(main, `!!document.querySelector('[aria-label="在事项树中搜索"]')`),
    'Task search did not return',
  );
  await press('K');
  await press('F');
  check(await focused('搜索全部内容'), 'Old current-search binding stops after rebinding');
  await press('G');
  check(await focused('在事项树中搜索'), 'New current-search binding works immediately');
  main.setSize(1024, 640);
  await wait(100);
  await until(
    () =>
      run(
        main,
        `(()=>{const input=document.querySelector('[aria-label="在事项树中搜索"]'),r=input?.getBoundingClientRect();return !!r&&r.width>0&&r.height>0;})()`,
      ),
    'Narrow task search is hidden',
  );
  await press('K');
  await press('G');
  check(
    await focused('在事项树中搜索'),
    'Narrow native window keeps the current-list search visible and focuses its configured shortcut',
  );
  check(
    await run(
      main,
      `(()=>{const header=document.querySelector('.tree-page-header'),r=header.getBoundingClientRect();return [...header.querySelectorAll('input,button')].every(el=>{const b=el.getBoundingClientRect();return b.width===0||b.left>=r.left-1&&b.right<=r.right+1;});})()`,
    ),
    'Narrow task header wraps search and actions without horizontal overflow',
  );
  main.setBounds(original);
  await wait(70);
  const id = await run(
    main,
    `window.journal.command({type:'task.save',payload:{title:'QA撤销原名',parentId:null}}).then(s=>s.commandResult.createdItemIds[0])`,
  );
  await run(
    main,
    `window.journal.command({type:'outline.patch',payload:{id:${JSON.stringify(id)},field:'title',value:'QA撤销改名'}})`,
  );
  await nav('今日');
  await run(main, `document.activeElement?.blur()`);
  await press('Z');
  check(
    await run(
      main,
      `window.journal.snapshot().then(s=>s.state.tasks.find(t=>t.id===${JSON.stringify(id)}).title==='QA撤销原名')`,
    ),
    'Native Ctrl+Z undoes an item edit from Today',
  );
  await press('Z', ['control', 'shift']);
  check(
    await run(
      main,
      `window.journal.snapshot().then(s=>s.state.tasks.find(t=>t.id===${JSON.stringify(id)}).title==='QA撤销改名')`,
    ),
    'Native Ctrl+Shift+Z redoes the same edit',
  );
  await run(
    main,
    `window.journal.command({type:'task.status',payload:{id:${JSON.stringify(id)},status:'done'}})`,
  );
  await press('Z');
  check(
    await run(
      main,
      `window.journal.snapshot().then(s=>s.state.tasks.find(t=>t.id===${JSON.stringify(id)}).status==='open')`,
    ),
    'Native Ctrl+Z includes completion changes in the same history',
  );
  await press('Y');
  check(
    await run(
      main,
      `window.journal.snapshot().then(s=>s.state.tasks.find(t=>t.id===${JSON.stringify(id)}).status==='done')`,
    ),
    'Native Windows Ctrl+Y redoes completion',
  );
  await press('Z');
  await nav('任务');
  await press('G');
  await main.webContents.insertText('QA文字撤销');
  await wait(100);
  await press('Z');
  check(
    await run(main, `document.querySelector('[aria-label="在事项树中搜索"]').value===''`),
    'Native text undo edits the search field instead of business history',
  );
  check(
    await run(
      main,
      `window.journal.snapshot().then(s=>s.state.tasks.find(t=>t.id===${JSON.stringify(id)}).title==='QA撤销改名'&&s.state.tasks.find(t=>t.id===${JSON.stringify(id)}).status==='open')`,
    ),
    'Native text undo leaves saved item edits and state unchanged',
  );
};
