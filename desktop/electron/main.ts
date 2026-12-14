import { mainWindowChrome, applicationMenu } from './desktop-platform';
import { shutdownJournal } from './shutdown';
import { prepareWorkspace, finishWorkspaceStartup } from './workspace-startup';
import { windowsUpdateUI } from './windows-update-ui';
import { MacUpdates } from './mac-updates';
import type { DesktopEditAction } from '../core/desktop-platform';
import { UsageStore } from './usage-store';
import { AiController } from './ai-controller';
import { LocalApiController } from './local-api-controller';
import { AppearanceController } from './appearance';
import { NowDoingStore } from './now-doing-store';
import type { NowDoingChange } from '../core/now-doing';
import { CaptureWindow } from './capture-window';
import { FloatingTimerWindow } from './floating-timer-window';
import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  Tray,
  nativeImage,
  Notification,
  dialog,
  shell,
  powerMonitor,
  safeStorage,
  net,
  session,
} from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import { SyncController } from './sync-controller';
import { GitCodeRemote } from './gitcode-remote';
import { FileSyncPersistence, atomicWrite, SyncError } from './sync-storage';
import { pruneBackups, rotateLogFile } from './retention';
import {
  attachNavigationGuards,
  createCrashRecovery,
  hardenSessionPermissions,
  SECURE_WEB_PREFERENCES,
} from './window-security';
import type { SyncInput } from '../core/sync-types';
import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
  appendFileSync,
  realpathSync,
} from 'node:fs';
import path from 'node:path';
import { ReminderWindow } from './reminder-window';
import { timerMenu, breakMenu } from './timer-menu';
import { JournalService } from '../core/service';
import { SqliteJournalStore } from '../core/store';
import { localDate, type Command } from '../core/types';

let win: BrowserWindow | null = null,
  tray: Tray | null = null,
  service: JournalService;
let quitting = false,
  closed = false;
const demo = process.argv.includes('--demo');
const treePrototype = process.argv.includes('--tree-prototype');
app.setName('专注记');
if (process.platform === 'win32') app.setAppUserModelId('local.focusjournal.desktop');
const workspace = (() => {
  try {
    return prepareWorkspace();
  } catch (error) {
    dialog.showErrorBox(
      '无法确定专注记工作区',
      error instanceof Error ? error.message : '数据目录不可用；未创建空白工作区。',
    );
    app.quit();
    return null;
  }
})();
if (workspace && !app.requestSingleInstanceLock()) {
  if (workspace.mode === 'migrate')
    dialog.showErrorBox(
      '请先退出旧版本',
      '原工作区正在使用中。请在旧版托盘选择“退出专注记”，再启动新版。原数据尚未迁移或修改。',
    );
  app.quit();
} else if (workspace) {
  app.on('second-instance', (_event, argv) => {
    if (argv.includes('--quit')) {
      app.quit();
      return;
    }
    win?.show();
    win?.focus();
  });
  app
    .whenReady()
    .then(async () => {
      if (process.argv.includes('--quit')) {
        app.quit();
        return;
      }
      if (!(await finishWorkspaceStartup(workspace))) return;
      hardenSessionPermissions(session.defaultSession);
      const dataDir = app.getPath('userData');
      mkdirSync(dataDir, { recursive: true });
      const appearance = new AppearanceController(
        path.join(dataDir, 'appearance.json'),
        path.join(__dirname, '../dist/client/index.html'),
      );
      const log = (event: string, details: unknown = '') => {
        try {
          appendFileSync(
            path.join(dataDir, 'startup.log'),
            `${new Date().toISOString()} ${event} ${JSON.stringify(details)}\n`,
          );
        } catch {
          /* Diagnostics must not interrupt the journal. */
        }
      };
      log('start', {
        version: app.getVersion(),
        electron: process.versions.electron,
        node: process.versions.node,
        packaged: app.isPackaged,
        demo,
        dataDirectory: dataDir,
        physicalDirectory: realpathSync.native(dataDir),
        workspace: workspace.explicit ? 'explicit' : 'default',
      });
      service = new JournalService(
        new SqliteJournalStore(path.join(dataDir, 'journal.sqlite')),
        undefined,
        demo,
        app.getVersion(),
      );
      if (treePrototype) service.seedTreeDemo();
      else if (demo) service.seedDemo();
      const backups = path.join(dataDir, 'backups');
      mkdirSync(backups, { recursive: true });
      const dailyBackup = path.join(backups, `${localDate()}.json`);
      if (!existsSync(dailyBackup)) writeFileSync(dailyBackup, service.exportJson(), 'utf8');
      try {
        rotateLogFile(path.join(dataDir, 'startup.log'));
        rotateLogFile(path.join(dataDir, 'local-api.audit.jsonl'));
        pruneBackups(backups);
      } catch {
        /* Retention maintenance must not interrupt startup. */
      }
      const nativeEdit = (action: DesktopEditAction) => {
        const focused = BrowserWindow.getFocusedWindow();
        if (focused && focused !== win) focused.webContents[action]();
        else win?.webContents.send('journal:edit-action', action);
      };
      const target = path.resolve(path.dirname(process.execPath), '../..');
      const updates =
        process.platform === 'darwin' &&
        app.isPackaged &&
        !demo &&
        !workspace.explicit &&
        path.basename(target) === '专注记.app' &&
        ['/Applications', path.join(app.getPath('home'), 'Applications')].includes(
          path.dirname(target),
        )
          ? new MacUpdates({
              target,
              version: app.getVersion(),
              arch: process.arch,
              fetch: net.fetch,
            })
          : null;
      const icon = path.join(__dirname, '../assets/icon.png');
      let manualUpdate = false,
        restartForUpdate = false;
      let readyVersion: string | undefined, updateNotification: Notification | undefined;
      const checkUpdates = async (manual: boolean) => {
        if (!updates || closed || (manual && manualUpdate)) return;
        if (manual) manualUpdate = true;
        try {
          const status = await updates.check();
          if (closed) return;
          log('update-check', status);
          if (status.state === 'ready' && readyVersion !== status.version) {
            readyVersion = status.version;
            refreshMenu();
            if (!manualUpdate && Notification.isSupported()) {
              const notice = new Notification({
                title: `专注记有新版本 ${status.version}`,
                body: '新版已下载。点击查看，或在下次退出时自动安装。',
                icon,
              });
              updateNotification = notice;
              notice.once('click', () => {
                app.focus();
                void checkUpdates(true);
              });
              notice.once('close', () => {
                if (updateNotification === notice) updateNotification = undefined;
              });
              notice.show();
            }
          }
          if (!manual) return;
          if (status.state === 'ready') {
            const choice = await dialog.showMessageBox({
              type: 'info',
              message: `专注记 ${status.version} 已下载`,
              detail: '退出专注记时会自动安装。也可以现在重启，进行中的计时会保存为暂停。',
              buttons: ['稍后', '重启并更新'],
              defaultId: 0,
              cancelId: 0,
            });
            if (choice.response === 1 && !closed) {
              restartForUpdate = true;
              app.quit();
              if (!closed) restartForUpdate = false;
            }
          } else {
            await dialog.showMessageBox({
              type: 'info',
              message:
                status.state === 'current'
                  ? `当前版本为 ${app.getVersion()}，GitHub 暂无更高版本`
                  : 'GitHub 暂无适用于这台 Mac 的更新包',
            });
          }
        } catch (error) {
          if (closed) return;
          const detail = error instanceof Error ? error.message : String(error);
          log('update-check-failed', detail);
          if (manual)
            await dialog.showMessageBox({ type: 'warning', message: '检查更新未完成', detail });
        } finally {
          if (manual) manualUpdate = false;
        }
      };
      const refreshMenu = () => {
        const menu = applicationMenu(
          process.platform,
          app.getName(),
          nativeEdit,
          updates ? { check: () => void checkUpdates(true), version: readyVersion } : undefined,
        );
        Menu.setApplicationMenu(menu ? Menu.buildFromTemplate(menu) : null);
      };
      refreshMenu();
      win = new BrowserWindow({
        width: demo && !treePrototype ? 1060 : 1440,
        height: demo && !treePrototype ? 640 : 920,
        minWidth: 900,
        minHeight: 640,
        show: false,
        title: treePrototype ? '专注记 · 任务树交互稿' : '专注记',
        icon,
        backgroundColor: '#FFFFFF',
        ...mainWindowChrome(process.platform),
        webPreferences: {
          preload: path.join(__dirname, 'preload.cjs'),
          ...SECURE_WEB_PREFERENCES,
        },
      });
      appearance.setMain(win);
      if (process.platform === 'darwin')
        win.webContents.on('before-input-event', (event, input) => {
          if (
            input.type === 'keyDown' &&
            input.meta &&
            !input.alt &&
            !input.control &&
            !input.shift &&
            input.key.toLowerCase() === 'a'
          ) {
            event.preventDefault();
            nativeEdit('selectAll');
          }
        });
      attachNavigationGuards(win);
      const loadMainWindow = () =>
        win?.loadFile(
          path.join(__dirname, '../dist/client/index.html'),
          treePrototype ? { query: { prototype: 'tree' } } : {},
        );
      const recoverRenderer = createCrashRecovery({
        onRecover: () => {
          void loadMainWindow();
        },
        onExhausted: () => {
          log('renderer-recovery-exhausted');
          dialog.showErrorBox(
            '界面多次异常退出',
            '请保存或重启专注记；已记录的数据安全保留在本地。',
          );
        },
      });
      win.webContents.on('render-process-gone', (_event, details) => {
        log('renderer-exit', details);
        if (!quitting && !closed && details.reason !== 'clean-exit' && win && !win.isDestroyed()) {
          recoverRenderer();
        }
      });
      win.webContents.on('did-fail-load', (_event, code, description) =>
        log('load-error', { code, description }),
      );
      win.webContents.on('console-message', (_event, level, message) => {
        if (level >= 3) log('renderer-error', message);
      });
      win.webContents.on('did-finish-load', () => log('ready'));
      win.once('ready-to-show', () => win?.show());
      win.on('close', event => {
        if (!quitting) {
          event.preventDefault();
          if (demo) app.quit();
          else win?.hide();
        }
      });
      void loadMainWindow();
      const show = () => {
        if (win?.isMinimized()) win.restore();
        win?.show();
        win?.focus();
      };
      app.on('activate', () => {
        if (!quitting && !closed) show();
      });
      const showReceipt = (id: string) => win?.webContents.send('journal:open-session', id);
      const openSession = (id: string) => {
        show();
        win?.webContents.send('journal:open-session', id, 'record');
      };
      const trayIcon = nativeImage.createFromPath(icon).resize({ width: 18, height: 18 });
      if (process.platform === 'darwin') trayIcon.setTemplateImage(true);
      tray = new Tray(process.platform === 'darwin' ? trayIcon : nativeImage.createFromPath(icon));
      tray.setToolTip(demo ? '专注记 · 测试工作区' : '专注记 · 点击打开工作日志');
      tray.on('click', show);
      const performTimer = (command: Command) => {
        const submitted: Command = {
          ...command,
          requestId: randomUUID(),
          meta: { source: 'user', entry: 'tray.timer' },
        };
        try {
          const result = service.execute(submitted);
          changed();
          if (result.focusReminder && Notification.isSupported())
            new Notification({ title: '专注提醒', body: result.focusReminder, icon }).show();
          if (command.type === 'focus.stop') {
            const record = result.state.sessions.find(r => r.id === command.payload?.sessionId);
            if (record) showReceipt(record.id);
          } else if (command.type === 'break.choose') show();
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          win?.webContents.send('journal:timer-error', submitted, message);
          if ((!win?.isVisible() || win.isMinimized()) && Notification.isSupported()) {
            const errorNotice = new Notification({
              title: '计时操作未保存',
              body: '打开专注记查看状态并重试。',
              icon,
            });
            errorNotice.on('click', show);
            errorNotice.show();
          }
        }
      };
      let windowsUpdates: ReturnType<typeof windowsUpdateUI> | undefined;
      const refreshTray = () => {
        const snap = service.snapshot(),
          floatSnap = service.floatingTimerSnapshot();
        tray?.setContextMenu(
          Menu.buildFromTemplate([
            { label: '打开工作日志', click: show },
            {
              label: '显示屏边计时签',
              enabled: !!floatSnap.timers.length || !!floatSnap.rest,
              click: () => floating.open(),
            },
            { label: '快速记录', click: () => capture.open() },
            {
              label: '先计时，结束后补充事项',
              click: () => performTimer({ type: 'focus.start-unassigned' }),
            },
            ...timerMenu(snap, performTimer, record => service.sessionDisplayTitle(record)),
            ...breakMenu(snap, performTimer),
            { type: 'separator' },
            ...(windowsUpdates ? [windowsUpdates.menuItem()] : []),
            { label: '退出专注记', click: () => app.quit() },
          ]),
        );
      };
      const reminders = new ReminderWindow(
        service,
        () => changed(),
        icon,
        log,
        id => {
          show();
          win?.webContents.send('journal:open-item', id);
        },
        showReceipt,
        reveal => {
          if (reveal) show();
        },
        () => floating?.sync(),
        () => {
          show();
          win?.webContents.send('journal:open-inbox');
        },
      );
      const floating = new FloatingTimerWindow(
        service,
        win,
        () => changed(),
        () => reminders.isPresenting(),
        icon,
        path.join(dataDir, 'floating-timer-position.json'),
        show,
        openSession,
        log,
        showReceipt,
      );
      const capture = new CaptureWindow(
        service,
        () => changed(),
        icon,
        path.join(dataDir, 'capture-settings.json'),
        demo,
      );
      let lastTooltip = demo ? '专注记 · 测试工作区' : '专注记 · 点击打开工作日志';
      const syncTooltip = () => {
        const next = floating.tooltip();
        if (next !== lastTooltip) {
          lastTooltip = next;
          tray?.setToolTip(next);
        }
      };
      const changed = () => {
        const updates = [
          () => {
            if (win && !win.isDestroyed()) win.webContents.send('journal:changed');
          },
          refreshTray,
          () => reminders.sync(),
          () => floating.sync(),
          syncTooltip,
        ];
        for (const update of updates) {
          try {
            update();
          } catch (error) {
            log('journal-change-notification-error', String(error));
          }
        }
      };
      const sync = new SyncController({
        journal: service,
        persistence: new FileSyncPersistence(path.join(dataDir, 'sync-config.json')),
        vault: {
          encrypt: token => {
            if (!safeStorage.isEncryptionAvailable()) throw new Error('Encryption unavailable');
            return safeStorage.encryptString(token).toString('base64');
          },
          decrypt: token => safeStorage.decryptString(Buffer.from(token, 'base64')),
        },
        remote: config =>
          new GitCodeRemote(
            path.join(
              dataDir,
              'sync-cache',
              createHash('sha256')
                .update(config.repository + '\n' + config.branch)
                .digest('hex'),
            ),
            config,
          ),
        backup: content => {
          atomicWrite(
            path.join(backups, `before-sync-${Date.now()}-${randomUUID()}.json`),
            content,
          );
          try {
            pruneBackups(backups);
          } catch {}
        },
        changed: status => {
          if (!win?.isDestroyed()) win?.webContents.send('sync:changed', status);
        },
        journalChanged: changed,
      });
      const trusted = (event: Electron.IpcMainInvokeEvent) => {
        if (event.sender !== win?.webContents || event.senderFrame !== win.webContents.mainFrame)
          throw new Error('无效的应用请求。');
      };
      const nowDoing = new NowDoingStore(path.join(dataDir, 'now-doing.json'));
      service.setHandTitlesReader(() => {
        try {
          return nowDoing.read();
        } catch {
          return null;
        }
      });
      ipcMain.handle('now-doing:read', event => {
        trusted(event);
        return nowDoing.read();
      });
      ipcMain.handle('now-doing:change', (event, action: NowDoingChange) => {
        trusted(event);
        const result = nowDoing.change(action);
        changed();
        return result;
      });
      const usage = new UsageStore(path.join(dataDir, 'usage-records.json'), app.getVersion());
      service.setOperationRecorder((operation, entry, result) =>
        usage.record({ operation, entry, result, version: app.getVersion() }),
      );
      ipcMain.handle('usage:record', (event, value) => {
        trusted(event);
        usage.record(value);
      });
      ipcMain.handle('usage:snapshot', event => {
        trusted(event);
        return usage.snapshot();
      });
      ipcMain.handle('usage:configure', (event, value) => {
        trusted(event);
        return usage.configure(value);
      });
      ipcMain.handle('usage:clear', (event, kind) => {
        trusted(event);
        return usage.clear(kind);
      });
      ipcMain.handle('usage:feedback', (event, id, rating, note) => {
        trusted(event);
        return usage.feedback(id, rating, note);
      });
      ipcMain.handle('usage:export', async event => {
        trusted(event);
        const choice = await dialog.showSaveDialog(win!, {
          title: '导出本机使用记录',
          defaultPath: '专注记使用记录.json',
        });
        if (choice.canceled || !choice.filePath) return null;
        writeFileSync(choice.filePath, JSON.stringify(usage.snapshot(), null, 2));
        return choice.filePath;
      });
      const ai = new AiController(
        path.join(dataDir, 'ai-config.json'),
        win,
        path.join(__dirname, '../dist/client/index.html'),
        service,
        changed,
        usage,
      );
      const localApi = new LocalApiController(
        service,
        path.join(dataDir, 'local-api.json'),
        {
          encrypt: token => {
            if (!safeStorage.isEncryptionAvailable()) throw new Error('Encryption unavailable');
            return safeStorage.encryptString(token).toString('base64');
          },
          decrypt: cipher => safeStorage.decryptString(Buffer.from(cipher, 'base64')),
        },
        changed,
        app.getVersion(),
        sync,
      );
      void localApi.initialize();
      ipcMain.handle('local-api:status', event => {
        trusted(event);
        return localApi.status();
      });
      ipcMain.handle('local-api:configure', (event, value: unknown) => {
        trusted(event);
        return localApi.configure(value);
      });
      ipcMain.handle('local-api:token', event => {
        trusted(event);
        return localApi.token();
      });
      ipcMain.handle('local-api:rotate-token', event => {
        trusted(event);
        return localApi.rotateToken();
      });
      const syncHandler = (name: string, fn: (...args: any[]) => unknown) =>
        ipcMain.handle(`sync:${name}`, async (event, ...args) => {
          trusted(event);
          try {
            return await fn(...args);
          } catch (e) {
            throw new Error(
              e instanceof SyncError ? e.message : '同步操作未完成，本机工作记录已保留。',
            );
          }
        });
      syncHandler('status', () => sync.status());
      syncHandler('configure', (input: SyncInput) => sync.configure(input));
      syncHandler('disconnect', () => sync.disconnect());
      syncHandler('test', () => sync.test());
      syncHandler('run', () => sync.run());
      syncHandler('resolve', (id: string, choice: 'local' | 'remote') => sync.resolve(id, choice));
      ipcMain.handle('journal:capture-open', event => {
        trusted(event);
        capture.open();
      });
      ipcMain.handle('journal:capture-preferences', event => {
        trusted(event);
        return capture.preferences();
      });
      ipcMain.handle('journal:capture-configure', (event, value: unknown) => {
        trusted(event);
        return capture.configure(value);
      });
      ipcMain.handle('journal:text-edit', (event, action: string) => {
        trusted(event);
        if (action === 'undo' || action === 'redo' || action === 'selectAll')
          win?.webContents[action]();
        else throw Error('无效的编辑请求。');
      });
      ipcMain.handle('journal:clock', event => {
        trusted(event);
        return service.clockSnapshot();
      });
      ipcMain.handle('journal:snapshot', event => {
        trusted(event);
        return service.snapshot();
      });
      ipcMain.handle('journal:reminder-preview', (event, settings: unknown, mode: unknown) => {
        trusted(event);
        return reminders.preview(settings, mode);
      });
      ipcMain.handle('journal:command', (event, command: Command) => {
        trusted(event);
        if (!command || typeof command.type !== 'string') throw new Error('操作无效。');
        const result = service.execute({
          ...command,
          meta: { ...command.meta, version: app.getVersion() },
        });
        changed();
        return result;
      });
      ipcMain.handle('journal:export', async (event, format: string) => {
        trusted(event);
        if (!['json', 'csv'].includes(format)) throw new Error('格式无效。');
        const choice = await dialog.showSaveDialog(win!, {
          title: format === 'json' ? '备份全部数据' : '导出投入记录',
          defaultPath: path.join(app.getPath('documents'), `专注记-${localDate()}.${format}`),
          filters: [{ name: format.toUpperCase(), extensions: [format] }],
        });
        if (choice.canceled || !choice.filePath) return null;
        writeFileSync(
          choice.filePath,
          format === 'json' ? service.exportJson() : service.exportCsv(),
          'utf8',
        );
        return choice.filePath;
      });
      ipcMain.handle('journal:import', async event => {
        trusted(event);
        if (service.snapshot().timers.length) throw new Error('请先结束专注，再恢复备份。');
        const choice = await dialog.showOpenDialog(win!, {
          title: '恢复专注记备份',
          defaultPath: backups,
          properties: ['openFile'],
          filters: [{ name: '专注记备份', extensions: ['json'] }],
        });
        if (choice.canceled) return null;
        const confirm = await dialog.showMessageBox(win!, {
          type: 'question',
          message: '用这份备份替换当前数据？',
          detail: '当前数据会先保存到 backups 文件夹，方便找回。',
          buttons: ['取消', '恢复备份'],
          defaultId: 0,
          cancelId: 0,
        });
        if (confirm.response !== 1) return null;
        const content = readFileSync(choice.filePaths[0], 'utf8');
        writeFileSync(
          path.join(backups, `before-restore-${Date.now()}.json`),
          service.exportJson(),
          'utf8',
        );
        try {
          pruneBackups(backups);
        } catch {}
        const result = service.importJson(content);
        changed();
        return result;
      });
      ipcMain.handle('journal:folder', event => {
        trusted(event);
        return shell.openPath(dataDir);
      });
      ipcMain.handle('journal:window', (event, action: string) => {
        trusted(event);
        if (action === 'minimize') win?.minimize();
        else if (action === 'maximize') {
          win?.isMaximized() ? win.unmaximize() : win?.maximize();
        } else if (action === 'close') win?.close();
        else if (action === 'quit') app.quit();
      });
      powerMonitor.on('suspend', () => {
        try {
          service.suspend();
          changed();
        } catch (e) {
          report(e);
        }
      });
      powerMonitor.on('resume', changed);
      const interval = setInterval(() => {
        try {
          const revision = service.currentRevision;
          if (service.tick().length || service.currentRevision !== revision) changed();
          else {
            reminders.sync();
            floating.sync();
            syncTooltip();
          }
        } catch (e) {
          report(e);
        }
      }, 1000);
      if (
        process.platform === 'win32' &&
        process.arch === 'x64' &&
        app.isPackaged &&
        !demo &&
        !treePrototype &&
        !workspace.explicit
      ) {
        windowsUpdates = windowsUpdateUI(win, refreshTray, () => closed, log);
      } else if (process.platform === 'win32') {
        // Explicit/demo workspaces do not check for updates or contact the network.
        ipcMain.handle('windows-update:status', event => {
          trusted(event);
          return null;
        });
      }
      refreshTray();
      const shutdown = () =>
        shutdownJournal(
          () => service.shutdown(),
          () => {
            closed = true;
            quitting = true;
          },
          [
            ['interval', () => clearInterval(interval)],
            ['ai', () => ai.dispose()],
            ['usage', () => usage.dispose()],
            ['localApi', () => localApi.dispose()],
            ['sync', () => sync.dispose()],
            ['floating', () => floating.dispose()],
            ['reminders', () => reminders.dispose()],
            ['capture', () => capture.dispose()],
            ['appearance', () => appearance.dispose()],
            ['windowsUpdates', () => windowsUpdates?.dispose()],
            ['tray', () => tray?.destroy()],
          ],
          (name, error) =>
            log('shutdown-cleanup-error', {
              name,
              message: error instanceof Error ? error.message : String(error),
            }),
        );
      app.on('before-quit', event => {
        if (closed) return;
        try {
          shutdown();
          log('shutdown');
        } catch (e) {
          event.preventDefault();
          report(e);
        }
      });
      if (updates) {
        const firstCheck = setTimeout(() => void checkUpdates(false), 45_000);
        const nextCheck = setInterval(() => void checkUpdates(false), 6 * 60 * 60_000);
        app.once('will-quit', () => {
          clearTimeout(firstCheck);
          clearInterval(nextCheck);
          updateNotification?.close();
          try {
            updates.cancel();
            if (updates.install()) {
              log('update-installed');
              if (restartForUpdate) app.relaunch();
            }
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            log('update-install-failed', message);
            dialog.showErrorBox('专注记更新安装失败', message);
          }
        });
      }
      win.on('session-end', () => {
        if (!closed) {
          try {
            shutdown();
          } catch {
            /* The last durable checkpoint remains recoverable. */
          }
        }
      });
    })
    .catch(error => {
      dialog.showErrorBox('专注记启动失败', String(error));
      quitting = true;
      app.quit();
    });
}
let lastError = '';
function report(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (lastError === message) return;
  lastError = message;
  win?.webContents.send('journal:error', message);
  dialog.showErrorBox('操作未保存', `${message}\n请检查磁盘空间和数据文件权限。`);
}
