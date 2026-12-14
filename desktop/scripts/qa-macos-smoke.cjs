// Included only in the isolated QA .app; production contains no test entry or data.
const { app, BrowserWindow, Menu, clipboard } = require('electron');
const fs = require('node:fs'),
  path = require('node:path');
module.exports = ({ data, evidence, version, arch }) => {
  const restart = process.argv.includes('--restart-verification'),
    checks = [],
    failures = [];
  let finished = false;
  const name = restart ? 'restart' : 'smoke',
    wait = ms => new Promise(r => setTimeout(r, ms));
  const check = (ok, label) => {
    if (!ok) throw Error(label);
    checks.push(label);
  };
  const js = (w, code) => w.webContents.executeJavaScript(code);
  const until = async (fn, label) => {
    for (let i = 0; i < 200; i++) {
      if (await fn()) return;
      await wait(50);
    }
    throw Error(label);
  };
  const key = async (w, keyCode, modifiers = []) => {
    w.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    w.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    await wait(100);
  };
  fs.mkdirSync(evidence, { recursive: true });
  const timeout = setTimeout(() => {
    failures.push('macOS smoke timed out');
    app.quit();
  }, 45000);
  app.on('will-quit', () => {
    clearTimeout(timeout);
    const remainingWindows = BrowserWindow.getAllWindows().length;
    if (!finished) failures.push('Smoke did not finish');
    if (remainingWindows) failures.push('Windows remain');
    fs.writeFileSync(
      path.join(evidence, name + '.json'),
      JSON.stringify(
        {
          version: app.getVersion(),
          arch: process.arch,
          checks,
          failures,
          remainingWindows,
          packaged: app.isPackaged,
        },
        null,
        2,
      ),
    );
  });
  void app.whenReady().then(async () => {
    let main;
    try {
      await until(
        () => BrowserWindow.getAllWindows().some(w => !w.webContents.getURL().includes('panel=')),
        'Main missing',
      );
      main = BrowserWindow.getAllWindows().find(w => !w.webContents.getURL().includes('panel='));
      await until(
        () => js(main, `!!window.journal&&!!document.querySelector('.workbench')`),
        'Main renderer missing',
      );
      main.show();
      main.focus();
      app.focus({ steal: true });
      await wait(150);
      check(
        app.isPackaged &&
          process.platform === 'darwin' &&
          process.arch === arch &&
          app.getVersion() === version,
        'Native packaged macOS app and expected architecture/version',
      );
      const before = await js(main, 'window.journal.snapshot()');
      check(before.demo && before.dataPath.startsWith(data), 'Only isolated journal data');
      check(
        await js(
          main,
          `window.journalPlatform==='darwin'&&document.documentElement.dataset.platform==='darwin'`,
        ),
        'Native platform reaches all renderers',
      );
      const menu = Menu.getApplicationMenu(),
        roles = [];
      const walk = m => {
        for (const item of m.items) {
          if (item.role) roles.push(item.role);
          if (item.submenu) walk(item.submenu);
        }
      };
      walk(menu);
      check(
        ['quit', 'close', 'copy', 'paste'].every(r => roles.includes(r)),
        'Native application and Edit menus available',
      );
      if (restart) {
        await until(
          () =>
            js(
              main,
              `!!document.querySelector('.tree-page')&&document.querySelector('.top-navigation [aria-label=任务]')?.getAttribute('aria-current')==='page'`,
            ),
          'Restart did not restore the last workspace',
        );
        check(true, 'Restart restores the last item workspace');
        const saved = JSON.parse(fs.readFileSync(path.join(evidence, 'saved.json')));
        check(
          JSON.stringify(before.state.tasks) === JSON.stringify(saved.tasks) &&
            JSON.stringify(before.state.sessions) === JSON.stringify(saved.sessions) &&
            JSON.stringify(before.state.activities) === JSON.stringify(saved.activities),
          'Restart retains task identities, handoff status, effort and business records',
        );
        check(
          (await js(main, 'window.journalAppearance.get()')).theme === 'dark',
          'Restart retains device appearance',
        );
        finished = true;
        return;
      }
      for (const timer of before.timers)
        await js(
          main,
          `window.journal.command({type:'focus.stop',payload:{sessionId:${JSON.stringify(timer.sessionId)}}})`,
        );
      await js(main, `window.journal.command({type:'break.stop'})`);
      const prefs = await js(
        main,
        `window.journal.capture.configure('CommandOrControl+Shift+Space')`,
      );
      check(prefs.registered, 'macOS global capture accelerator registers');
      await js(main, `window.journal.capture.configure('')`);
      await key(main, 'k', ['meta']);
      await until(
        () => js(main, `document.activeElement?.getAttribute('aria-label')==='搜索全部内容'`),
        'Command K missing',
      );
      check(true, 'Command K focuses search');
      await key(main, 'Escape');
      await js(main, `document.activeElement?.blur()`);
      await key(main, 'n', ['meta']);
      await until(
        () =>
          js(
            main,
            `document.querySelector('dialog[open]')?.getAttribute('aria-label')==='新建一件事'&&document.activeElement?.matches('dialog[open] input[maxlength="120"]')`,
          ),
        'Command N did not finish loading its editable capture',
      );
      check(true, 'Command N creates an editable capture');
      // sendInputEvent reaches the page, not AppKit's native Paste responder.
      const priorClipboard = await clipboard.readText();
      try {
        await clipboard.writeText('macOS native paste');
        Menu.sendActionToFirstResponder('paste:');
        await until(
          () => js(main, `document.activeElement?.value==='macOS native paste'`),
          'Native Edit paste did not reach the ready editor',
        );
        check(true, 'Native Edit paste preserves text editing');
        await key(main, 'a', ['meta']);
        await until(
          () =>
            js(
              main,
              `document.activeElement?.selectionStart===0&&document.activeElement?.selectionEnd==='macOS native paste'.length`,
            ),
          'Command A did not select editor text',
        );
        check(true, 'Command A selects text inside editors');
        await key(main, 'z', ['meta']);
        await until(
          () => js(main, `document.activeElement?.value===''`),
          'Command Z did not undo native text editing',
        );
        check(true, 'Command Z keeps native text undo in editors');
      } finally {
        await clipboard.writeText(priorClipboard);
      }
      await key(main, 'Escape');
      await until(
        () => js(main, `!document.querySelector('dialog[open]')`),
        'Capture cancellation missing',
      );
      const created = await js(
          main,
          `window.journal.command({type:'task.save',payload:{title:'macOS 平台验证',parentId:null}})`,
        ),
        id = created.state.tasks.at(-1).id;
      await js(main, `document.querySelector('.top-navigation [aria-label=任务]').click()`);
      await until(
        () => js(main, `!!document.querySelector('[data-outline-id="${id}"]')`),
        'Created item missing',
      );
      await js(
        main,
        `window.journal.command({type:'outline.patch',payload:{id:${JSON.stringify(id)},field:'title',value:'macOS undo verification'}})`,
      );
      await js(main, `document.querySelector('[data-outline-id="${id}"]').focus()`);
      await key(main, 'z', ['meta']);
      await until(
        () =>
          js(
            main,
            `window.journal.snapshot().then(s=>s.state.tasks.find(t=>t.id===${JSON.stringify(id)}).title==='macOS 平台验证')`,
          ),
        'Command Z did not undo tree edit',
      );
      check(true, 'Command Z undoes organizing while preserving input editing');
      await key(main, 'a', ['meta']);
      await until(
        () =>
          js(
            main,
            `document.querySelector('[data-outline-id="${id}"]')?.classList.contains('batch-selected')`,
          ),
        'Command A did not select tree items',
      );
      check(true, 'Command A selects visible items outside editors');
      await key(main, 'Escape');
      const started = await js(
          main,
          `window.journal.command({type:'focus.start',payload:{taskId:${JSON.stringify(id)}}})`,
        ),
        sessionId = started.timers.find(t => t.taskId === id).sessionId;
      await wait(1100);
      const stopped = await js(
        main,
        `window.journal.command({type:'focus.stop',payload:{sessionId:${JSON.stringify(sessionId)}}})`,
      );
      check(
        stopped.state.sessions.some(
          s => s.taskId === id && s.status === 'ended' && s.durationMs >= 900,
        ),
        'Real native SQLite timer records and stops actual effort',
      );
      const handed = await js(
        main,
        `window.journal.command({type:'item.handoff',payload:{id:${JSON.stringify(id)},assignee:'协作者',followUp:true}})`,
      );
      check(
        handed.state.tasks.find(t => t.id === id).status === 'handed-off' &&
          !handed.state.tasks.find(t => t.id === id).completedAt,
        'Handoff closes responsibility without false completion',
      );
      await js(main, `window.journal.capture.open()`);
      await until(
        () =>
          BrowserWindow.getAllWindows().some(w => w.webContents.getURL().includes('panel=capture')),
        'Quick capture missing',
      );
      const capture = BrowserWindow.getAllWindows().find(w =>
        w.webContents.getURL().includes('panel=capture'),
      );
      await until(
        () =>
          js(capture, `window.journalPlatform==='darwin'&&!!document.querySelector('textarea')`),
        'Capture bridge missing',
      );
      check(
        capture.isVisibleOnAllWorkspaces(),
        'Native capture companion can appear in other workspaces',
      );
      await js(capture, 'window.journal.capture.close()');
      await js(
        main,
        `window.journal.previewReminder({sound:false,volume:0,repeatSeconds:30},'card')`,
      );
      await until(
        () =>
          BrowserWindow.getAllWindows().some(w =>
            w.webContents.getURL().includes('panel=reminder'),
          ),
        'Reminder card missing',
      );
      const reminder = BrowserWindow.getAllWindows().find(w =>
        w.webContents.getURL().includes('panel=reminder'),
      );
      await until(
        () => js(reminder, `!!document.querySelector('.reminder-item')`),
        'Reminder renderer missing',
      );
      check(
        reminder.isAlwaysOnTop() && reminder.isVisibleOnAllWorkspaces(),
        'Native reminder remains on top across workspaces',
      );
      await js(reminder, `window.reminder.action('close-preview')`);
      await js(main, `window.journalAppearance.set({theme:'dark',motion:'reduce'})`);
      await until(
        () => js(main, `document.documentElement.dataset.theme==='dark'`),
        'Dark theme missing',
      );
      check(
        await js(main, `document.documentElement.scrollWidth<=innerWidth`),
        'macOS main window has no horizontal overflow',
      );
      fs.writeFileSync(
        path.join(evidence, 'macos-dark.png'),
        (await main.webContents.capturePage()).toPNG(),
      );
      const saved = await js(main, 'window.journal.snapshot()');
      fs.writeFileSync(
        path.join(evidence, 'saved.json'),
        JSON.stringify({
          tasks: saved.state.tasks,
          sessions: saved.state.sessions,
          activities: saved.state.activities,
        }),
      );
      finished = true;
    } catch (error) {
      failures.push(error instanceof Error ? (error.stack ?? error.message) : String(error));
      if (main && !main.isDestroyed())
        fs.writeFileSync(
          path.join(evidence, 'failure.png'),
          (await main.webContents.capturePage()).toPNG(),
        );
    } finally {
      clearTimeout(timeout);
      app.quit();
    }
  });
};
