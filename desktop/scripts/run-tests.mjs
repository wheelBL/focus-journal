import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SUITE_OPTIONS = {
  core: { tsx: true, concurrency: 2 },
  ui: { tsx: true, concurrency: 1 },
  api: { tsx: true, concurrency: null },
  sync: { tsx: true, concurrency: null },
  platform: { tsx: true, concurrency: 1 },
  sites: { tsx: false, concurrency: null },
};

const API_PATTERN = /(?:^|-)api(?:-[^.]*)?\.test\.ts$/;

export function discoverSuites(testsDir = path.resolve('tests')) {
  const entries = readdirSync(testsDir, { withFileTypes: true })
    .filter(entry => entry.isFile() && /\.test\.(?:ts|mjs|js)$/.test(entry.name))
    .map(entry => `tests/${entry.name}`)
    .sort((a, b) => a.localeCompare(b));

  const api = entries.filter(file => API_PATTERN.test(path.basename(file)));
  const sync = entries.filter(file => file === 'tests/git-transport.test.ts');
  const sites = entries.filter(file => file === 'tests/sites-worker.test.mjs');
  const platform = entries.filter(file =>
    [
      'tests/platform.test.ts',
      'tests/windows-updates.test.ts',
      'tests/platform-ui.test.mjs',
    ].includes(file),
  );
  const core = entries.filter(
    file => file.endsWith('.test.ts') && !api.includes(file) && !sync.includes(file),
  );
  const ui = entries.filter(
    file =>
      file.endsWith('.test.mjs') && !sites.includes(file) && file !== 'tests/platform-ui.test.mjs',
  );

  const suites = { core, ui, api, sync, platform, sites };
  const covered = new Set(Object.values(suites).flat());
  const uncovered = entries.filter(file => !covered.has(file));
  if (uncovered.length) {
    throw new Error(`Uncovered test files in ${testsDir}: ${uncovered.join(', ')}`);
  }
  for (const [name, files] of Object.entries(suites)) {
    if (!files.length) throw new Error(`Test suite "${name}" resolved to 0 files.`);
  }
  return suites;
}

function main() {
  const suiteName = process.argv[2] ?? 'core';
  if (!(suiteName in SUITE_OPTIONS)) {
    throw new Error(
      `Unknown test suite "${suiteName}". Expected: ${Object.keys(SUITE_OPTIONS).join(', ')}`,
    );
  }
  const suites = discoverSuites();
  const files = suites[suiteName];
  const option = SUITE_OPTIONS[suiteName];
  const args = ['--import', './tests/setup.mjs'];
  if (option.tsx) args.push('--import', 'tsx');
  args.push('--test');
  if (option.concurrency !== null) args.push(`--test-concurrency=${option.concurrency}`);
  args.push(...files);

  const result = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exit(result.status ?? 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
