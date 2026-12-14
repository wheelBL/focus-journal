// Included only in the --release-qa --smoke package; never shipped in production.
const { app, BrowserWindow, nativeTheme } = require('electron');
const fs = require('node:fs'),
  path = require('node:path');
module.exports = (dataDir, output, expectedVersion) => {
  const restart = process.argv.includes('--restart-verification');
  const checks = [],
    failures = [],
    diagnostics = [];
  let finished = false,
    quitFromSidebar = false;
  fs.mkdirSync(output, { recursive: true });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const check = (ok, label) => {
    if (!ok) throw Error(label);
    checks.push(label);
  };
  const run = (w, code) => w.webContents.executeJavaScript(code);
  const until = async (fn, label) => {
    for (let i = 0; i < 100; i++) {
      if (await fn()) return;
      await wait(40);
    }
    throw Error(label);
  };
  const transparentCorners = async (w, label) => {
    const image = await w.webContents.capturePage(),
      { width, height } = image.getSize(),
      pixels = image.toBitmap();
    check(
      [
        [0, 0],
        [width - 1, 0],
        [0, height - 1],
        [width - 1, height - 1],
      ].every(([x, y]) => pixels[(y * width + x) * 4 + 3] === 0),
      label,
    );
  };
  const timeout = setTimeout(() => {
    failures.push('Packaged smoke timeout');
    app.quit();
  }, 90000);
  app.on('will-quit', () => {
    clearTimeout(timeout);
    const remainingWindows = BrowserWindow.getAllWindows().length;
    if (!finished) failures.push('Smoke did not finish');
    if (remainingWindows) failures.push('Windows remain at exit');
    fs.writeFileSync(
      path.join(output, restart ? 'packaged-restart.json' : 'packaged-smoke.json'),
      JSON.stringify(
        {
          version: app.getVersion(),
          checks,
          failures,
          diagnostics,
          remainingWindows,
          dataDir,
          packaged: app.isPackaged,
        },
        null,
        2,
      ),
    );
  });
  void app.whenReady().then(async () => {
    try {
      await until(
        () => BrowserWindow.getAllWindows().some(w => !w.webContents.getURL().includes('panel=')),
        'Main window missing',
      );
      const main = BrowserWindow.getAllWindows().find(
        w => !w.webContents.getURL().includes('panel='),
      );
      main.webContents.setBackgroundThrottling(false);
      await until(
        () =>
          run(
            main,
            `!!window.journal&&!!document.querySelector('.top-navigation [aria-label="今日"]')`,
          ),
        'Main navigation missing',
      );
      await run(main, `document.querySelector('.top-navigation [aria-label="今日"]').click()`);
      await until(
        () => run(main, `!!document.querySelector('.today-page')&&!!window.journal`),
        'Main renderer missing',
      );
      main.restore();
      main.show();
      await wait(150);
      check(app.isPackaged, 'Real packaged executable');
      check(app.getVersion() === expectedVersion, 'Correct app version');
      const before = await run(main, 'window.journal.snapshot()');
      check(before.demo && before.dataPath.startsWith(dataDir), 'Isolated data only');
      if (restart) {
        const conversationEvidence = JSON.parse(
          fs.readFileSync(
            path.join(
              output,
              fs.existsSync(path.join(output, 'ai-priorities-evidence.json'))
                ? 'ai-priorities-evidence.json'
                : 'ai-conversation-evidence.json',
            ),
            'utf8',
          ),
        );
        const conversation = await run(main, 'window.journalAI.get()');
        check(
          conversation.conversationId === conversationEvidence.conversationId &&
            conversation.turns.length === conversationEvidence.turns &&
            conversation.turns.some(t => t.suggestions.some(s => s.state === 'applied')) &&
            (!conversationEvidence.purpose ||
              conversation.purpose === conversationEvidence.purpose),
          'Restart restores the current AI conversation and confirmed application results',
        );
        check(
          !conversation.suggestions.some(s => s.state === 'pending') &&
            !before.undoLabel &&
            !before.redoLabel,
          'Restart invalidates executable AI plans and clears transient business undo history',
        );
        const saved = JSON.parse(
          fs.readFileSync(path.join(output, 'persisted-evidence.json'), 'utf8'),
        );
        check(
          JSON.stringify(before.state.tasks) === JSON.stringify(saved.tasks) &&
            JSON.stringify(before.state.sessions) === JSON.stringify(saved.sessions) &&
            JSON.stringify(before.state.deletedSessions) === JSON.stringify(saved.deletedSessions),
          'Restart preserves item identities, records, segments and deleted effort',
        );
        check(
          JSON.stringify(before.state.activities) === JSON.stringify(saved.activities),
          'Restart preserves business activities and completion attribution',
        );
        const usage = await run(main, 'window.journal.usage.snapshot()');
        check(
          usage.operations.some(r => r.operation === 'qa.verify' && r.version === expectedVersion),
          'Restart preserves local lightweight records with actual app version',
        );
        check(
          (await run(main, 'window.journalAppearance.get()')).theme === 'dark',
          'Restart preserves device appearance',
        );
        await until(
          () => run(main, `document.documentElement.dataset.theme==='dark'`),
          'Restart dark theme missing',
        );
        check(
          await run(
            main,
            `JSON.parse(localStorage.getItem('journal.shortcuts.v1'))['search-current']==='Primary+G'`,
          ),
          'Restart preserves custom keyboard settings',
        );
        main.setContentSize(1024, 640);
        await run(main, `document.querySelector('.top-navigation [aria-label="任务"]').click()`);
        await until(
          () => run(main, `!!document.querySelector('[aria-label="在事项树中搜索"]')`),
          'Restart task search missing',
        );
        await until(
          () =>
            run(
              main,
              `(()=>{const e=document.querySelector('[aria-label="在事项树中搜索"]'),r=e.getBoundingClientRect();return r.width>0&&r.height>0&&r.left>=0&&r.right<=innerWidth})()`,
            ),
          'Restart narrow task search is hidden',
        );
        check(true, 'Narrow task layout keeps current-list search visible');
        main.focus();
        main.webContents.focus();
        await until(() => run(main, 'document.hasFocus()'), 'Restart native window focus missing');
        await run(
          main,
          'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',
        );
        main.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'G', modifiers: ['control'] });
        main.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'G', modifiers: ['control'] });
        await until(
          () =>
            run(
              main,
              `document.activeElement===document.querySelector('[aria-label="在事项树中搜索"]')`,
            ),
          'Restart activates configured current-list shortcut',
        );
        fs.writeFileSync(
          path.join(output, 'restart-narrow-search.png'),
          (await main.webContents.capturePage()).toPNG(),
        );
        check(true, 'Restart activates configured current-list shortcut');
        finished = true;
        return;
      }
      for (const timer of before.timers)
        await run(
          main,
          `window.journal.command({type:'focus.stop',payload:{sessionId:${JSON.stringify(timer.sessionId)}}})`,
        );
      await run(main, `window.journal.command({type:'break.stop'})`);
      await run(
        main,
        `window.journal.command({type:'inbox-review.settings',payload:{enabled:false,time:'09:00'}})`,
      );
      const stable = await run(main, 'window.journal.snapshot()');
      await run(main, `window.journalAppearance.set({theme:'dark',motion:'reduce'})`);
      await until(
        () => run(main, `document.documentElement.dataset.theme==='dark'`),
        'Dark appearance missing',
      );
      check(
        (await run(main, 'window.journal.snapshot()')).revision === stable.revision,
        'Appearance never writes journal state',
      );
      await run(main, `window.journal.capture.open()`);
      await until(
        () =>
          BrowserWindow.getAllWindows().some(w => w.webContents.getURL().includes('panel=capture')),
        'Capture window missing',
      );
      const capture = BrowserWindow.getAllWindows().find(w =>
        w.webContents.getURL().includes('panel=capture'),
      );
      await until(
        () =>
          run(
            capture,
            `document.documentElement.dataset.theme==='dark'&&!!document.querySelector('.semantic-capture textarea')`,
          ),
        'Capture dark form missing',
      );
      await run(
        capture,
        `(()=>{const el=document.querySelector('.semantic-capture textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'- 主题切换时保留这段记录');el.dispatchEvent(new Event('input',{bubbles:true}));})()`,
      );
      await wait(100);
      check(
        await run(capture, `document.documentElement.scrollWidth<=innerWidth`),
        'Quick capture fits its small window in dark mode',
      );
      check(
        await run(
          capture,
          `window.journalAppearance.set({theme:'light',motion:'full'}).then(()=>false,()=>true)`,
        ),
        'Companion renderer cannot change device preferences',
      );
      fs.writeFileSync(
        path.join(output, 'dark-capture.png'),
        (await capture.webContents.capturePage()).toPNG(),
      );
      await run(capture, `window.journal.capture.close()`);
      await run(
        main,
        `window.journal.previewReminder({sound:false,volume:0,repeatSeconds:30},'card')`,
      );
      await until(
        () =>
          BrowserWindow.getAllWindows().some(w =>
            w.webContents.getURL().includes('panel=reminder'),
          ),
        'Reminder window missing',
      );
      const reminder = BrowserWindow.getAllWindows().find(w =>
        w.webContents.getURL().includes('panel=reminder'),
      );
      await until(
        () =>
          run(
            reminder,
            `document.documentElement.dataset.theme==='dark'&&!!document.querySelector('.reminder-item')`,
          ),
        'Reminder dark theme missing',
      );
      fs.writeFileSync(
        path.join(output, 'dark-reminder.png'),
        (await reminder.webContents.capturePage()).toPNG(),
      );
      await run(main, `window.journalAppearance.set({theme:'light',motion:'reduce'})`);
      await until(
        () => run(reminder, `document.documentElement.dataset.theme==='light'`),
        'Open reminder did not update theme',
      );
      check(
        await run(capture, `document.documentElement.dataset.theme==='light'`),
        'Hidden companion window also follows appearance',
      );
      check(
        await run(
          capture,
          `document.querySelector('.semantic-capture textarea').value==='- 主题切换时保留这段记录'`,
        ),
        'Hidden quick capture preserves its unsaved draft across appearance changes',
      );
      await run(main, `window.journalAppearance.set({theme:'dark',motion:'reduce'})`);
      await run(reminder, `window.reminder.action('close-preview')`);
      check(
        (await run(main, 'window.journal.snapshot()')).revision === stable.revision,
        'Theme and reminder preview preserve existing journal',
      );
      main.restore();
      main.show();
      await until(() => main.isVisible() && !main.isMinimized(), 'Main did not become visible');
      const started = await run(main, `window.journal.command({type:'focus.start-unassigned'})`),
        id = started.timers.find(t => !t.paused).sessionId;
      const backdated = await run(
          main,
          `window.journal.command({type:'focus.set-start',payload:{sessionId:${JSON.stringify(id)},startedAt:new Date(Date.now()-2400000).toISOString()}})`,
        ),
        adjusted = backdated.timers.find(t => t.sessionId === id);
      check(
        Math.abs(adjusted.durationMs - 2400000) < 2000 &&
          adjusted.durationMs >= adjusted.targetOffsetMs &&
          adjusted.durationMs - adjusted.targetOffsetMs < 2000,
        'Packaged backfill retains total effort and restarts reminder target',
      );
      // Give Windows a real keyboard destination while the journal minimizes.
      // This distinguishes automatic activation from the OS looking for its next window.
      const typing = new BrowserWindow({
        width: 240,
        height: 120,
        show: false,
        title: 'QA keyboard target',
        webPreferences: { sandbox: true, contextIsolation: true },
      });
      await typing.loadURL(
        'data:text/html;charset=UTF-8,' +
          encodeURIComponent(
            '<title>QA keyboard target</title><input aria-label="Draft" autofocus>',
          ),
      );
      typing.show();
      typing.focus();
      await until(
        () => typing.isFocused(),
        'QA keyboard target could not acquire focus before minimizing',
      );
      let focusLost = false;
      typing.on('blur', () => {
        focusLost = true;
      });
      await run(main, `window.journal.windowAction('minimize')`);
      await until(
        () =>
          BrowserWindow.getAllWindows().some(
            w => w.getTitle() === '专注记 · 屏边计时签' && w.isVisible(),
          ),
        'Packaged strip missing',
      );
      const strip = BrowserWindow.getAllWindows().find(w => w.getTitle() === '专注记 · 屏边计时签');
      await until(
        () => strip.isAlwaysOnTop(),
        'The visible strip never acquired its native topmost level',
      );
      check(strip.isAlwaysOnTop(), 'Packaged strip retains its topmost level');
      check(
        !focusLost && !strip.isFocused() && typing.isFocused(),
        'Automatically showing the packaged strip preserves keyboard focus',
      );
      check(
        await run(typing, `document.activeElement?.tagName==='INPUT'`),
        'Draft editor keeps its insertion point while the strip appears',
      );
      typing.destroy();
      await until(
        () => run(strip, `!!window.floatingTimer&&!!document.querySelector('.floating-toggle')`),
        'Packaged preload missing',
      );
      check(
        await run(
          strip,
          `document.documentElement.dataset.theme==='dark'&&document.documentElement.scrollWidth<=innerWidth`,
        ),
        'Floating timer inherits dark mode without horizontal overflow',
      );
      fs.writeFileSync(
        path.join(output, 'dark-floating.png'),
        (await strip.webContents.capturePage()).toPNG(),
      );
      await transparentCorners(
        strip,
        'Packaged dark floating timer has transparent outside corners',
      );
      for (const theme of ['light', 'system', 'dark']) {
        await run(main, `window.journalAppearance.set({theme:'${theme}',motion:'reduce'})`);
        const resolved = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
        await until(
          () => run(strip, `document.documentElement.dataset.theme==='${resolved}'`),
          'Floating theme change missing',
        );
        await wait(80);
        await transparentCorners(
          strip,
          `Packaged ${theme} floating timer preserves transparency after theme changes`,
        );
      }
      const state = await run(strip, 'window.floatingTimer.snapshot()');
      check(state.selectedId === id, 'Packaged preload shares service');
      check(
        state.timers.find(t => t.sessionId === id).targetOffsetMs === adjusted.targetOffsetMs,
        'Packaged floating timer shares reminder offset',
      );
      const remaining = await run(
        strip,
        `document.querySelector('.floating-readout time').textContent`,
      );
      check(
        /2[45]:[0-5][0-9]/.test(remaining),
        'Packaged floating timer shows remaining target, not backfilled overtime',
      );
      await run(strip, `window.floatingTimer.action('expand')`);
      await run(strip, `window.floatingTimer.action('pause',${JSON.stringify(id)})`);
      await until(
        () => run(strip, `!!document.querySelector('.floating-controls')`),
        'Expanded timer missing',
      );
      await wait(80);
      await transparentCorners(
        strip,
        'Packaged expanded floating controls preserve transparent corners',
      );
      check(
        (await run(main, 'window.journal.snapshot()')).timers.find(t => t.sessionId === id).paused,
        'Packaged pause updates main',
      );
      await run(strip, `window.floatingTimer.action('resume',${JSON.stringify(id)})`);
      await run(strip, `window.floatingTimer.action('stop-rest',${JSON.stringify(id)})`);
      const stopped = await run(main, 'window.journal.snapshot()');
      check(
        stopped.state.settings.rest.phase === 'running' &&
          stopped.state.sessions.some(s => s.id === id && s.status === 'ended'),
        'Packaged end and rest saves effort',
      );
      await run(strip, `window.floatingTimer.action('open')`);
      await until(() => !main.isMinimized() && main.isVisible(), 'Main restore failed');
      check(!strip.isVisible(), 'Returning to main hides strip');
      const discarded = await run(
        main,
        `window.journal.command({type:'session.delete',payload:{id:${JSON.stringify(id)},summary:'测试放弃并恢复'}})`,
      );
      check(
        !discarded.state.sessions.some(s => s.id === id) &&
          discarded.state.deletedSessions.some(s => s.id === id),
        'Packaged discard moves evidence to trash',
      );
      check(discarded.state.settings.rest.phase === 'running', 'Discard preserves active rest');
      const restored = await run(
        main,
        `window.journal.command({type:'session.restore',payload:{id:${JSON.stringify(id)}}})`,
      );
      check(
        restored.state.sessions.some(
          s => s.id === id && s.taskId === null && s.summary === '测试放弃并恢复',
        ),
        'Packaged restore retains identity and progress',
      );
      await until(
        () => run(main, `!!document.querySelector('.unassigned-queue summary')`),
        'Restored effort was not discoverable from Today',
      );
      await run(
        main,
        `(()=>{const queue=document.querySelector('.unassigned-queue');if(!queue.open)queue.querySelector('summary').click();})()`,
      );
      await until(
        () =>
          run(
            main,
            `!![...document.querySelectorAll('.unassigned-record button')].find(b=>b.textContent==='放弃投入')`,
          ),
        'Pending queue missing discard action',
      );
      check(
        await run(main, `!!window.journal.usage?.record&&!!window.journal.usage?.snapshot`),
        'Packaged preload exposes lightweight records',
      );
      await run(
        main,
        `window.journal.usage.record({operation:'qa.verify',entry:'qa.packaged',result:'success',version:'untrusted-client-version'})`,
      );
      const created = await run(
          main,
          `window.journal.command({type:'task.save',payload:{title:'发布验证：交接与归属'}})`,
        ),
        taskId = created.state.tasks.filter(t => t.title === '发布验证：交接与归属').at(-1).id;
      const handed = await run(
        main,
        `window.journal.command({type:'item.handoff',payload:{id:${JSON.stringify(taskId)},assignee:'测试协作者',followUp:true},meta:{entry:'qa.packaged'}})`,
      );
      check(
        handed.state.tasks.find(t => t.id === taskId).ownership?.assignee === '测试协作者' &&
          handed.state.tasks.find(t => t.id === taskId).status === 'handed-off',
        'Packaged handoff closes responsibility without completion',
      );
      const completed = await run(
        main,
        `window.journal.command({type:'task.status',payload:{id:${JSON.stringify(taskId)},status:'done'},meta:{entry:'qa.packaged'}})`,
      );
      check(
        completed.state.tasks.find(t => t.id === taskId).completionBy === 'other' &&
          completed.state.activities.some(
            a => a.operation === 'item.handoff' && a.changes.some(c => c.entityId === taskId),
          ),
        'Packaged completion attribution and atomic business activity persist',
      );
      check(
        (await run(main, 'window.journal.usage.snapshot()')).operations.some(
          r => r.operation === 'qa.verify' && r.version === expectedVersion,
        ),
        'Packaged operation records enforce the actual app version',
      );
      const groupCreated = await run(
          main,
          `window.journal.command({type:'outline.create',payload:{title:'发布验证：工作分类',kind:'group',parentId:null}})`,
        ),
        groupId = groupCreated.state.tasks.at(-1).id;
      const subgroupCreated = await run(
          main,
          `window.journal.command({type:'outline.create',payload:{title:'发布验证：嵌套分类',kind:'group',parentId:${JSON.stringify(groupId)}}})`,
        ),
        subgroupId = subgroupCreated.state.tasks.at(-1).id;
      const groupChild = await run(
          main,
          `window.journal.command({type:'outline.create',payload:{title:'发布验证：分类中的实际工作',parentId:${JSON.stringify(subgroupId)}}})`,
        ),
        childId = groupChild.state.tasks.at(-1).id;
      check(
        groupChild.state.schemaVersion === 24 &&
          groupChild.state.tasks.find(t => t.id === subgroupId).parentId === groupId,
        'Packaged groups persist explicit type and arbitrary nested identities',
      );
      check(
        await run(
          main,
          `window.journal.command({type:'focus.start',payload:{taskId:${JSON.stringify(groupId)}}}).then(()=>false,()=>true)`,
        ),
        'Packaged backend refuses execution on a group',
      );
      const childStarted = await run(
        main,
        `window.journal.command({type:'focus.start',payload:{taskId:${JSON.stringify(childId)}}})`,
      );
      check(
        childStarted.timers.some(t => t.taskId === childId),
        'A task under nested groups remains executable',
      );
      await run(
        main,
        `window.journal.command({type:'focus.stop',payload:{taskId:${JSON.stringify(childId)}}})`,
      );
      await run(main, `window.journal.command({type:'break.stop'})`);
      main.setContentSize(1440, 900);
      await run(main, `document.querySelector('.top-navigation [aria-label="任务"]').click()`);
      await until(
        () => run(main, `!!document.querySelector('[data-outline-id="${groupId}"]')`),
        'Group row missing',
      );
      await run(main, `document.querySelector('[data-outline-id="${groupId}"]').click()`);
      await until(
        () =>
          run(main, `document.querySelector('.task-inspector')?.textContent.includes('分组详情')`),
        'Group inspector missing',
      );
      check(
        await run(
          main,
          `(()=>{const row=document.querySelector('[data-outline-id="${groupId}"]');return !row.querySelector('input[type="checkbox"],.row-start')&&row.querySelector('.tree-status').textContent.includes('1 个待办')&&!row.querySelector('.branch-count')?.textContent.includes('/');})()`,
        ),
        'Group row shows descendant summary without completion or timer controls',
      );
      check(
        await run(
          main,
          `!document.querySelector('.task-inspector .inspector-focus')&&!document.querySelector('.task-inspector .estimate-facts')`,
        ),
        'Group inspector does not offer task execution or estimation',
      );
      await main.webContents.capturePage(undefined, { stayAwake: true });
      await wait(300);
      fs.writeFileSync(
        path.join(output, 'dark-groups.png'),
        (await main.webContents.capturePage(undefined, { stayAwake: true })).toPNG(),
      );
      await run(main, `window.journalAppearance.set({theme:'light',motion:'reduce'})`);
      await until(
        () => run(main, `document.documentElement.dataset.theme==='light'`),
        'Group light theme missing',
      );
      await main.webContents.capturePage(undefined, { stayAwake: true });
      await wait(300);
      fs.writeFileSync(
        path.join(output, 'light-groups.png'),
        (await main.webContents.capturePage(undefined, { stayAwake: true })).toPNG(),
      );
      // Native scroll geometry: enough real rows for both layouts, without touching a personal profile.
      const lastScrollFixture = await run(
        main,
        `(async()=>{let last;for(let n=0;n<46;n++)last=await window.journal.command({type:'task.save',payload:{title:'发布验证：阅读位置 '+String(n).padStart(2,'0'),parentId:null}});return last.state.tasks.at(-1).id;})()`,
      );
      await until(
        () =>
          run(
            main,
            `document.querySelector('.outline-row.selected')?.dataset.outlineId==='${lastScrollFixture}'`,
          ),
        'Last scroll fixture did not finish rendering',
      );
      // Creating an item schedules focus/reveal frames; let those finish before measuring a user's position.
      await wait(100);
      await run(main, `document.querySelector('[data-outline-id="${groupId}"]').click()`);
      await until(
        () =>
          run(
            main,
            `document.querySelector('.outline-row.selected')?.dataset.outlineId==='${groupId}'`,
          ),
        'Group selection did not settle',
      );
      await run(
        main,
        `document.querySelector('[data-outline-id="${subgroupId}"] .tree-chevron').click()`,
      );
      await until(
        () => run(main, `!document.querySelector('[data-outline-id="${childId}"]')`),
        'Branch did not collapse before layout test',
      );
      const treeTop = await run(
        main,
        `(()=>{const pane=document.querySelector('.outline-scroll');pane.scrollTop=160;pane.dispatchEvent(new Event('scroll',{bubbles:true}));return pane.scrollTop;})()`,
      );
      check(treeTop > 0, 'Native outline contains a real scrollable viewport');
      await run(main, `document.querySelector('[aria-label="树形视图"]').click()`);
      await wait(100);
      const treeStable = await run(
        main,
        `({top:document.querySelector('.outline-scroll').scrollTop,childVisible:!!document.querySelector('[data-outline-id="${childId}"]'),selected:document.querySelector('.outline-row.selected')?.dataset.outlineId})`,
      );
      check(
        Math.abs(treeStable.top - treeTop) < 2 &&
          !treeStable.childVisible &&
          treeStable.selected === groupId,
        `Clicking the active tree layout preserves scroll, selection and collapsed branches: ${JSON.stringify({ treeTop, groupId, ...treeStable })}`,
      );
      await run(main, `document.querySelector('[aria-label="平铺视图"]').click()`);
      await until(
        () =>
          run(
            main,
            `document.querySelector('[aria-label="平铺视图"]').getAttribute('aria-pressed')==='true'&&!!document.querySelector('[data-outline-id="${childId}"]')`,
          ),
        'Flat layout missing nested match',
      );
      check(
        await run(
          main,
          `!document.querySelector('[aria-label="全部展开"]')&&!document.querySelector('[aria-label="全部折叠"]')`,
        ),
        'Flat layout hides tree expansion controls',
      );
      const flatTop = await run(
        main,
        `(()=>{const pane=document.querySelector('.outline-scroll');pane.scrollTop=352;pane.dispatchEvent(new Event('scroll',{bubbles:true}));return pane.scrollTop;})()`,
      );
      check(flatTop > treeTop, 'Flat layout has its own reading position');
      await run(main, `document.querySelector('[aria-label="树形视图"]').click()`);
      await until(
        () =>
          run(
            main,
            `Math.abs(document.querySelector('.outline-scroll').scrollTop-${treeTop})<2&&!document.querySelector('[data-outline-id="${childId}"]')`,
          ),
        'Tree did not restore its own position and collapsed branch',
      );
      check(
        await run(
          main,
          `document.querySelector('.outline-row.selected')?.dataset.outlineId==='${groupId}'`,
        ),
        'Layout round trip retains the selected item',
      );
      await run(main, `document.querySelector('[aria-label="平铺视图"]').click()`);
      await until(
        () =>
          run(main, `Math.abs(document.querySelector('.outline-scroll').scrollTop-${flatTop})<2`),
        'Flat reading position did not restore',
      );
      check(true, 'Both layouts restore their independent native scroll positions');
      await run(main, `document.querySelector('[aria-label="树形视图"]').click()`);
      await until(
        () => run(main, `!!document.querySelector('.layout-switch [aria-label="全部展开"]')`),
        'Direct tree expansion buttons missing',
      );
      await run(main, `document.querySelector('[aria-label="全部展开"]').click()`);
      await until(
        () => run(main, `!!document.querySelector('[data-outline-id="${childId}"]')`),
        'Expand all did not expose a nested matching item',
      );
      await run(main, `document.querySelector('[aria-label="全部折叠"]').click()`);
      await until(
        () => run(main, `!document.querySelector('[data-outline-id="${subgroupId}"]')`),
        'Collapse all did not collapse branches',
      );
      check(true, 'Toolbar expands and collapses all nested branches directly');
      await run(main, `document.querySelector('[aria-label="全部展开"]').click()`);
      // Real window geometry, reminder card actions and direct Inbox navigation.
      const reminderId = await run(
        main,
        `window.journal.command({type:'task.save',payload:{title:'发布验证：循环提醒',parentId:null}}).then(s=>s.state.tasks.at(-1).id)`,
      );
      const remindAt = new Date(Date.now() - 1000).toISOString(),
        anchor =
          new Date().getFullYear() +
          '-' +
          String(new Date().getMonth() + 1).padStart(2, '0') +
          '-' +
          String(new Date().getDate()).padStart(2, '0');
      await run(
        main,
        `window.journal.command({type:'reminder.convert',payload:{id:${JSON.stringify(reminderId)},at:${JSON.stringify(remindAt)},rule:{mode:'calendar',unit:'day',interval:1,anchor:${JSON.stringify(anchor)},weekdays:[],until:null}}})`,
      );
      await until(
        () =>
          BrowserWindow.getAllWindows().some(
            w => w.isVisible() && w.webContents.getURL().includes('panel=reminder'),
          ),
        'Recurring reminder card missing',
      );
      const reminderCard = BrowserWindow.getAllWindows().find(w =>
        w.webContents.getURL().includes('panel=reminder'),
      );
      await until(
        () => run(reminderCard, `document.body.textContent.includes('确认本次，等待下次')`),
        'Recurring acknowledgement label missing',
      );
      await run(
        reminderCard,
        `window.reminder.action('dismiss','item:'+${JSON.stringify(reminderId)})`,
      );
      const reminderItem = await run(
        main,
        `window.journal.snapshot().then(s=>s.state.tasks.find(t=>t.id===${JSON.stringify(reminderId)}))`,
      );
      check(
        reminderItem.status === 'open' && reminderItem.reminder.at > new Date().toISOString(),
        'Recurring reminder advances without marking task complete',
      );
      await until(
        () => run(main, `!document.querySelector('[data-outline-id="${reminderId}"]')`),
        'Pure reminder must leave task-only tree',
      );
      await run(main, `document.querySelector('.top-navigation [aria-label="提醒"]').click()`);
      await until(
        () =>
          run(
            main,
            `!!document.querySelector('.content-reminder-row')&&document.querySelector('.reminders-page').textContent.includes('发布验证：循环提醒')`,
          ),
        'Reminder missing in independent reminder page',
      );
      check(
        await run(
          main,
          `!document.querySelector('.reminders-page input[type=checkbox][aria-label*="完成"],.reminders-page .row-start')`,
        ),
        'Pure reminder has no task completion or timer controls',
      );
      await run(main, `document.querySelector('.top-navigation [aria-label="任务"]').click()`);
      await until(
        () => run(main, `!!document.querySelector('.outline-scroll')`),
        'Task tree did not return',
      );
      const originalBounds = main.getBounds();
      main.setMinimumSize(900, 500);
      main.setSize(1100, 600);
      const menuId = await run(
        main,
        `window.journal.command({type:'task.save',payload:{title:'发布验证：长菜单',parentId:null}}).then(s=>s.state.tasks.at(-1).id)`,
      );
      await until(
        () => run(main, `!!document.querySelector('[data-outline-id="${menuId}"]')`),
        'Menu test row missing',
      );
      await run(
        main,
        `document.querySelector('[data-outline-id="${menuId}"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:innerWidth-12,clientY:innerHeight-12}))`,
      );
      await until(
        () => run(main, `!!document.querySelector('[role="menu"]')`),
        'Context menu missing',
      );
      check(
        await run(
          main,
          `(()=>{const el=document.querySelector('[role="menu"]'),r=el.getBoundingClientRect();return r.left>=7&&r.top>=7&&r.right<=innerWidth-7&&r.bottom<=innerHeight-7&&el.parentElement.parentElement===document.body;})()`,
        ),
        'Context menu fits real viewport outside clipped panes',
      );
      await run(
        main,
        `document.querySelector('[role="menu"]').dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true,cancelable:true}))`,
      );
      check(
        await run(
          main,
          `(()=>{const menu=document.querySelector('[role="menu"]'),items=[...menu.querySelectorAll('button:not(:disabled)')],last=items.at(-1),r=last.getBoundingClientRect(),m=menu.getBoundingClientRect();return document.activeElement===last&&r.top>=m.top&&r.bottom<=m.bottom;})()`,
        ),
        'Menu End key scrolls last action into view',
      );
      check(
        await run(
          main,
          `(()=>{const menu=document.querySelector('[role="menu"]');return menu.scrollHeight>menu.clientHeight&&menu.scrollTop>0;})()`,
        ),
        'Long menu scrolls within a short native window',
      );
      fs.writeFileSync(
        path.join(output, 'menu-viewport.png'),
        (await main.webContents.capturePage()).toPNG(),
      );
      await run(
        main,
        `document.querySelector('[role="menu"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))`,
      );
      main.setBounds(originalBounds);
      await run(
        main,
        `window.journal.command({type:'task.save',payload:{title:'发布验证：待整理笔记',itemType:'note',parentId:'inbox'}})`,
      );
      await run(
        main,
        `window.journal.command({type:'inbox-review.settings',payload:{enabled:true,time:'00:00'}})`,
      );
      await until(
        () =>
          run(
            reminderCard,
            `!!document.querySelector('button')&&document.body.textContent.includes('整理收件箱')`,
          ),
        'Inbox review card missing',
      );
      await run(reminderCard, `window.reminder.action('open','inbox-review')`);
      await until(
        () =>
          run(
            main,
            `!!document.querySelector('[aria-label="收件箱整理提醒设置"]')&&!!document.querySelector('.inbox-page')`,
          ),
        'Inbox card did not open its dedicated view',
      );
      check(
        await run(
          main,
          `!document.querySelector('[data-outline-id="inbox"]')&&document.body.textContent.includes('待整理笔记')`,
        ),
        'Dedicated Inbox shows contents without the container row',
      );
      fs.writeFileSync(
        path.join(output, 'inbox-view.png'),
        (await main.webContents.capturePage()).toPNG(),
      );
      await run(
        main,
        `window.journal.command({type:'inbox-review.settings',payload:{enabled:false,time:'09:00'}})`,
      );
      await require('./qa-content-navigation.cjs')({
        main,
        run,
        until,
        check,
        wait,
        output,
        groupId,
        childId,
      });
      await require('./qa-shortcuts.cjs')({ main, run, until, check, wait, output });
      await require('./qa-telemetry.cjs')({ main, run, until, check, wait, output, groupId });
      await require('./qa-capture-destination.cjs')({ main, run, until, check, wait, output });
      await require('./qa-ai-conversation.cjs')({ main, run, until, check, wait, output });
      await require('./qa-inbox-delete.cjs')({ main, run, until, check, wait, output });
      await require('./qa-dependencies.cjs')({ main, run, until, check, wait, output });
      await require('./qa-ai-repair.cjs')({ main, run, until, check, wait, output });
      await require('./qa-ai-priorities.cjs')({ main, run, until, check, wait, output });
      await require('./qa-ai-models.cjs')({ main, run, until, check, wait, output });
      await run(main, `window.journalAppearance.set({theme:'dark',motion:'reduce'})`);
      await run(main, `document.querySelector('.top-navigation [aria-label="今日"]').click()`);
      await until(
        () => run(main, `!!document.querySelector('.today-page')`),
        'Today did not return after groups',
      );
      const saved = await run(main, 'window.journal.snapshot()');
      fs.writeFileSync(
        path.join(output, 'persisted-evidence.json'),
        JSON.stringify({
          tasks: saved.state.tasks,
          sessions: saved.state.sessions,
          deletedSessions: saved.state.deletedSessions,
          activities: saved.state.activities,
        }),
      );
      check(
        await run(
          main,
          `!!document.querySelector('[aria-label="退出专注记"]')&&!document.querySelector('[aria-label="退出专注记"]').disabled`,
        ),
        'Sidebar offers direct exit',
      );
      finished = true;
      quitFromSidebar = true;
      await run(
        main,
        `setTimeout(()=>document.querySelector('[aria-label="退出专注记"]').click(),100);true`,
      );
    } catch (e) {
      failures.push(String(e));
      for (const w of BrowserWindow.getAllWindows()) {
        diagnostics.push({
          title: w.getTitle(),
          visible: w.isVisible(),
          minimized: w.isMinimized(),
          url: w.webContents.getURL(),
          bounds: w.getBounds(),
        });
        try {
          if (!w.webContents.getURL().includes('panel='))
            fs.writeFileSync(
              path.join(output, 'failure.png'),
              (await w.webContents.capturePage()).toPNG(),
            );
        } catch {}
      }
    } finally {
      if (!quitFromSidebar || failures.length) {
        clearTimeout(timeout);
        app.quit();
      }
    }
  });
};
