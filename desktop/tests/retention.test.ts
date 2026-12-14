import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pruneBackups, rotateLogFile } from '../electron/retention';

test('pruneBackups retains newest daily/operation JSON files and leaves schema SQLite/custom files untouched', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'focus-retention-'));
  try {
    mkdirSync(dir, { recursive: true });
    for (let d = 1; d <= 5; d++) {
      writeFileSync(path.join(dir, `2026-10-0${d}.json`), '{}', 'utf8');
    }
    const baseTime = Date.UTC(2026, 10, 1, 0, 0, 0);
    for (let i = 1; i <= 4; i++) {
      const name = i % 2 === 0 ? `before-restore-${i}.json` : `before-sync-${i}.json`;
      const full = path.join(dir, name);
      writeFileSync(full, '{}', 'utf8');
      const mtime = new Date(baseTime + i * 1000);
      utimesSync(full, mtime, mtime);
    }
    writeFileSync(path.join(dir, 'before-schema-23-to-24-100.sqlite'), 'sqlite', 'utf8');
    writeFileSync(path.join(dir, 'manual-export.json'), '{}', 'utf8');

    const deleted = pruneBackups(dir, { keepDaily: 3, keepOperation: 2 });
    assert.equal(deleted, 4);
    assert.deepEqual(readdirSync(dir).sort(), [
      '2026-10-03.json',
      '2026-10-04.json',
      '2026-10-05.json',
      'before-restore-4.json',
      'before-schema-23-to-24-100.sqlite',
      'before-sync-3.json',
      'manual-export.json',
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('rotateLogFile aligns trims to newline boundaries and skips small logs', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'focus-log-rotate-'));
  try {
    const small = path.join(dir, 'small.log');
    writeFileSync(small, 'line1\nline2\n', 'utf8');
    assert.equal(rotateLogFile(small, 1024), false);
    assert.equal(readFileSync(small, 'utf8'), 'line1\nline2\n');

    const large = path.join(dir, 'startup.log');
    const lines = Array.from(
      { length: 40 },
      (_, i) => `2026-11-01 line-${String(i).padStart(2, '0')} ok`,
    );
    const content = lines.join('\n') + '\n';
    writeFileSync(large, content, 'utf8');

    assert.equal(rotateLogFile(large, 400), true);
    const after = readFileSync(large, 'utf8');
    assert.ok(after.length < content.length);
    assert.ok(after.startsWith('2026-11-01 line-'));
    assert.ok(after.endsWith(lines.at(-1) + '\n'));
    assert.equal(rotateLogFile(large, 400), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
