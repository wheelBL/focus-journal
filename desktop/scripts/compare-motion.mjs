// On Windows: node scripts/compare-motion.mjs <older version> <candidate version> [pairs, default 3].
// Alternates launch order across pairs to limit warm-cache/order bias. Every run has a fresh fixture.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
  [oldVersion, newVersion, count = '3'] = process.argv.slice(2);
const pairs = Number(count);
if (
  process.platform !== 'win32' ||
  ![oldVersion, newVersion].every(v => /^\d+\.\d+\.\d+$/.test(v ?? '')) ||
  oldVersion === newVersion ||
  !Number.isInteger(pairs) ||
  pairs < 1 ||
  pairs > 8
)
  throw Error('Pass two distinct, locally packaged Windows versions and 1–8 pairs.');
for (const version of [oldVersion, newVersion])
  if (!fs.existsSync(path.join(root, 'release', 'win-' + version, 'resources/app.asar')))
    throw Error('Missing local package ' + version);
const samples = new Map([
    [oldVersion, []],
    [newVersion, []],
  ]),
  order = [];
for (let i = 0; i < pairs; i++)
  for (const version of i % 2 ? [newVersion, oldVersion] : [oldVersion, newVersion]) {
    console.error('Measuring Windows ' + version + ' (' + (i + 1) + '/' + pairs + ')');
    const child = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        'scripts/measure-motion.mjs',
        version,
        ...(version === oldVersion ? ['--baseline'] : []),
      ],
      { cwd: root, windowsHide: true, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
    );
    const at = child.stdout?.search(/^\{\s*"output":/m) ?? -1;
    if (child.status !== 0 || at < 0) {
      process.stderr.write(child.stderr ?? '');
      process.stderr.write(child.stdout ?? '');
      throw child.error ?? Error('Benchmark failed for ' + version);
    }
    const file = JSON.parse(child.stdout.slice(at)).output;
    const run = JSON.parse(fs.readFileSync(file, 'utf8'));
    samples.get(version).push({ ...run, file: path.basename(file) });
    order.push(version);
  }
function distribution(values) {
  const a = values.slice().sort((x, y) => x - y),
    q = value => Math.round(a[Math.max(0, Math.ceil(a.length * value) - 1)] * 100) / 100;
  return {
    count: a.length,
    p50: q(0.5),
    p95: q(0.95),
    max: q(1),
    over25: a.filter(x => x > 25).length,
    over50: a.filter(x => x > 50).length,
  };
}
const summary = { pairs, order, versions: {} };
for (const [version, runs] of samples) {
  const frames = (name, field = 'frameSamples') => distribution(runs.flatMap(r => r[name][field]));
  summary.versions[version] = {
    files: runs.map(r => r.file),
    idle: frames('idle'),
    toggle: frames('small'),
    clickToDom: frames('small', 'commitSamples'),
    scroll: frames('virtualScroll'),
    maxMountedRows: Math.max(...runs.map(r => r.virtualScroll.maxMountedRows)),
    full: runs.map(r => r.fullCounters),
    reduced: runs.map(r => r.reducedCounters),
    tick: runs.map(r => r.tick),
    windowsRemaining: runs.reduce((n, r) => n + r.remainingWindows, 0),
  };
}
const output = path.join(
  root,
  'qa-evidence',
  'motion-comparison-' + oldVersion + '-' + newVersion + '-' + Date.now() + '.json',
);
fs.writeFileSync(output, JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ output, ...summary }, null, 2));
