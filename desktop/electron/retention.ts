import { existsSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { atomicWrite } from './sync-storage';

const DAILY_BACKUP = /^\d{4}-\d{2}-\d{2}\.json$/;
const OPERATION_BACKUP = /^before-(?:sync|restore)-.+\.json$/;

/** Prune rolling JSON backups while always preserving pre-schema SQLite snapshots and custom files. */
export function pruneBackups(
  dir: string,
  options: { keepDaily?: number; keepOperation?: number } = {},
): number {
  const { keepDaily = 30, keepOperation = 20 } = options;
  if (!existsSync(dir)) return 0;

  const daily: string[] = [];
  const operational: { name: string; mtimeMs: number }[] = [];

  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (DAILY_BACKUP.test(entry.name)) {
      daily.push(entry.name);
    } else if (OPERATION_BACKUP.test(entry.name)) {
      const stats = statSync(path.join(dir, entry.name));
      operational.push({ name: entry.name, mtimeMs: stats.mtimeMs });
    }
  }

  daily.sort((a, b) => b.localeCompare(a));
  operational.sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name));

  let deleted = 0;
  for (const name of daily.slice(Math.max(0, keepDaily))) {
    unlinkSync(path.join(dir, name));
    deleted++;
  }
  for (const entry of operational.slice(Math.max(0, keepOperation))) {
    unlinkSync(path.join(dir, entry.name));
    deleted++;
  }
  return deleted;
}

/** Trim an oversized text/JSONL log to roughly half its limit aligned to a newline boundary. */
export function rotateLogFile(filePath: string, maxBytes = 2 * 1024 * 1024): boolean {
  if (!existsSync(filePath)) return false;
  const stats = statSync(filePath);
  if (!stats.isFile() || stats.size <= maxBytes) return false;

  const content = readFileSync(filePath, 'utf8');
  const keepChars = Math.max(0, Math.floor(maxBytes / 2));
  const start = Math.max(0, content.length - keepChars);
  if (start === 0) return false;
  const slice = content.slice(start);
  const newline = slice.indexOf('\n');
  const trimmed = newline >= 0 ? slice.slice(newline + 1) : slice;
  atomicWrite(filePath, trimmed);
  return true;
}
