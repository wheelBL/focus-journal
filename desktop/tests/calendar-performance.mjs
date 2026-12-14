// Windows: node --import tsx tests/calendar-performance.mjs 0.41.5 [--preview] [--evidence]
// The baseline is a local package. --preview builds the current checkout in its own fixture folder.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { emptyState, localDate, shiftDate } from '../core/types.ts';
import { SqliteJournalStore } from '../core/store.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
  version = process.argv[2],
  preview = process.argv.includes('--preview');
if (process.platform !== 'win32' || !/^\d+\.\d+\.\d+$/.test(version ?? ''))
  throw Error('Specify a Windows package version.');
const runtime = path.join(root, 'node_modules/electron/dist/electron.exe'),
  pkg = path.join(root, 'release', 'win-' + version, 'resources/app.asar');
if (!fs.existsSync(runtime) || (!preview && !fs.existsSync(pkg)))
  throw Error('The Electron runtime or baseline package is unavailable.');
for (const dir of ['qa-data', 'qa-evidence'])
  fs.mkdirSync(path.join(root, dir), { recursive: true });
const profile = fs.mkdtempSync(path.join(root, 'qa-data', 'calendar-benchmark-')),
  output = path.join(root, 'qa-evidence', path.basename(profile) + '.json');
if (preview) {
  const stage = path.join(profile, 'build');
  const { build: vite } = await import('vite'),
    { build } = await import('esbuild');
  await vite({ root, logLevel: 'warn', build: { outDir: path.join(stage, 'dist/client') } });
  await build({
    entryPoints: [
      'main',
      'preload',
      'capture-preload',
      'reminder-preload',
      'floating-timer-preload',
    ].map(name => path.join(root, 'electron', name + '.ts')),
    outdir: path.join(stage, 'dist-electron'),
    outExtension: { '.js': '.cjs' },
    bundle: true,
    format: 'cjs',
    platform: 'node',
    external: ['electron', 'node:sqlite'],
  });
  fs.mkdirSync(path.join(stage, 'assets'), { recursive: true });
  fs.copyFileSync(path.join(root, 'assets/icon.png'), path.join(stage, 'assets/icon.png'));
}
const state = emptyState(),
  today = localDate(new Date()),
  monday = shiftDate(today, -((new Date().getDay() + 6) % 7));
// 7 x 64 two-minute efforts. No real tasks, records, preferences or secrets.
for (let i = 0; i < 448; i++) {
  const day = shiftDate(monday, i % 7),
    minute = 6 * 60 + Math.floor(i / 7) * 12,
    at = new Date(day + 'T00:00:00');
  at.setMinutes(minute);
  const start = at.toISOString(),
    end = new Date(+at + 120000).toISOString(),
    id = 'cal-item-' + i;
  state.tasks.push({
    id,
    title: '测试记录 ' + i,
    parentId: null,
    order: i,
    itemType: 'task',
    projectId: null,
    outcome: '',
    nextAction: '',
    estimateMinutes: null,
    plannedDate: null,
    status: 'open',
    createdAt: start,
    startedAt: start,
    completedAt: null,
  });
  state.sessions.push({
    id: 'cal-effort-' + i,
    taskId: id,
    date: day,
    start,
    end,
    status: 'ended',
    targetMinutes: 25,
    segments: [{ start, end, durationMs: 120000 }],
    durationMs: 120000,
    manual: true,
    summary: '',
    reminded: false,
    recovered: false,
    updatedAt: end,
  });
}
const store = new SqliteJournalStore(path.join(profile, 'journal.sqlite'));
try {
  store.save(state);
} finally {
  store.close();
}
const child = spawn(
  runtime,
  [
    path.join(root, 'tests/calendar-performance-driver.cjs'),
    version,
    profile,
    output,
    ...(preview ? ['--preview'] : []),
    ...(process.argv.includes('--evidence') ? ['--evidence'] : []),
  ],
  { cwd: root, windowsHide: true, stdio: 'inherit' },
);
const code = await new Promise((resolve, reject) => {
  child.once('error', reject);
  child.once('exit', resolve);
});
if (code !== 0 || !fs.existsSync(output)) throw Error('The calendar test did not exit cleanly.');
const result = JSON.parse(fs.readFileSync(output, 'utf8'));
console.log(JSON.stringify({ output, ...result }, null, 2));
if (!result.ok || result.remainingWindows !== 0) process.exitCode = 1;
