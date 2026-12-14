// On Windows: node --import tsx scripts/measure-motion.mjs <local packaged version>
// Generates SQLite fixtures under qa-data. No personal profile, network or credentials.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { emptyState } from '../core/types.ts';
import { SqliteJournalStore } from '../core/store.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = process.argv[2],
  preview = process.argv.includes('--preview');
if (process.platform !== 'win32' || !/^\d+\.\d+\.\d+$/.test(version ?? ''))
  throw Error('Pass a packaged Windows version, such as 0.41.5.');
const runtime = path.join(root, 'node_modules/electron/dist/electron.exe');
const packaged = path.join(root, 'release', `win-${version}`, 'resources/app.asar');
if ((!preview && !fs.existsSync(packaged)) || !fs.existsSync(runtime))
  throw Error('Build the versioned Windows package and install its Electron runtime first.');
fs.mkdirSync(path.join(root, 'qa-data'), { recursive: true });
fs.mkdirSync(path.join(root, 'qa-evidence'), { recursive: true });
const profile = fs.mkdtempSync(path.join(root, 'qa-data', 'motion-'));
const output = path.join(
  root,
  'qa-evidence',
  `motion-${version}${preview ? '-preview' : ''}-${path.basename(profile)}.json`,
);
if (preview) {
  // Independent candidate build so release files and other running instances remain untouched.
  const staging = path.join(profile, 'build');
  const { build: vite } = await import('vite'),
    { build } = await import('esbuild');
  await vite({ root, build: { outDir: path.join(staging, 'dist/client') }, logLevel: 'warn' });
  await build({
    entryPoints: [
      'main',
      'preload',
      'capture-preload',
      'reminder-preload',
      'floating-timer-preload',
    ].map(n => path.join(root, 'electron', n + '.ts')),
    outdir: path.join(staging, 'dist-electron'),
    outExtension: { '.js': '.cjs' },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    external: ['electron', 'node:sqlite'],
  });
  fs.mkdirSync(path.join(staging, 'assets'), { recursive: true });
  fs.copyFileSync(path.join(root, 'assets/icon.png'), path.join(staging, 'assets/icon.png'));
}
const state = emptyState(),
  time = '2026-01-01T00:00:00.000Z';
function add(id, parentId, order, itemType = 'task') {
  state.tasks.push({
    id,
    parentId,
    order,
    itemType,
    title: id,
    projectId: null,
    outcome: '',
    nextAction: '',
    estimateMinutes: itemType === 'task' ? 25 : null,
    plannedDate: null,
    status: 'open',
    createdAt: time,
    startedAt: null,
    completedAt: null,
  });
}
add('qa-small', null, 0, 'group');
add('qa-large', null, 1, 'group');
add('qa-toggle', 'qa-small', 0);
add('qa-start', 'qa-small', 1);
for (let i = 0; i < 8; i++) add('qa-child-' + i, 'qa-toggle', i);
for (let i = 0; i < 72; i++) add('qa-sibling-' + i, 'qa-small', 2 + i);
add('qa-sibling-72', 'qa-sibling-68', 0);
for (let i = 0; i < 1200; i++) add('qa-long-' + i, 'qa-large', i);
state.settings.selectedTaskId = 'qa-start';
const store = new SqliteJournalStore(path.join(profile, 'journal.sqlite'));
try {
  store.save(state);
} finally {
  store.close();
}
const flags = process.argv
  .slice(3)
  .filter(argument => ['--preview', '--baseline', '--flip-limit'].includes(argument));
const child = spawn(
  runtime,
  [path.join(root, 'scripts/measure-motion-renderer.cjs'), version, profile, output, ...flags],
  { stdio: 'inherit', windowsHide: true, cwd: root },
);
const code = await new Promise((resolve, reject) => {
  child.once('exit', resolve);
  child.once('error', reject);
});
if (code !== 0 || !fs.existsSync(output))
  throw Error('The isolated Electron benchmark did not exit normally.');
const result = JSON.parse(fs.readFileSync(output, 'utf8'));
// Evidence contains individual synthetic frame samples. Keep terminal output readable.
console.log(
  JSON.stringify(
    { output, ...result },
    (key, value) => (key === 'frameSamples' || key === 'commitSamples' ? undefined : value),
    2,
  ),
);
if (result.ok && result.remainingWindows === 0 && !process.argv.includes('--keep-profile')) {
  const real = fs.realpathSync(profile),
    base = fs.realpathSync(path.join(root, 'qa-data'));
  if (path.dirname(real) !== base || !/^motion-[A-Za-z0-9]{6}$/.test(path.basename(real)))
    throw Error('Refusing to clean an unexpected profile path.');
  fs.rmSync(real, { recursive: true, maxRetries: 5, retryDelay: 100 });
}
if (!result.ok || result.remainingWindows !== 0) process.exitCode = 1;
