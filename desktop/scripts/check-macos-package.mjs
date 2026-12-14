import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { extractFile, listPackage } from '@electron/asar';
import { macAppPath } from './macos-config.mjs';
if (process.platform !== 'darwin') throw Error('需在 macOS 验证包。');
const root = process.cwd(),
  pkg = JSON.parse(readFileSync('package.json', 'utf8')),
  arch = process.arch,
  app = macAppPath(root, arch),
  qa = macAppPath(root, arch, true);
const asar = path.join(app, 'Contents/Resources/app.asar'),
  qaAsar = path.join(qa, 'Contents/Resources/app.asar'),
  files = listPackage(asar);
const code = files.filter(
  f => /^[\\/]dist(?:[\\/]|-electron[\\/])/.test(f) && /\.[a-z0-9]+$/.test(f),
);
assert.ok(code.length >= 8);
for (const file of code)
  assert.deepEqual(extractFile(asar, file.slice(1)), extractFile(qaAsar, file.slice(1)), file);
assert.equal(
  files.some(f => /qa-start|qa-macos-smoke|\.sqlite|ai-config|usage-records/.test(f)),
  false,
);
assert.equal(
  files.some(f => /\.map$/i.test(f)),
  false,
  'macOS asar must not ship sourcemaps',
);
assert.equal(JSON.parse(extractFile(asar, 'package.json').toString()).version, pkg.version);
execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'pipe' });
const machine = execFileSync('lipo', ['-archs', path.join(app, 'Contents/MacOS/专注记')], {
  encoding: 'utf8',
}).trim();
assert.equal(machine, arch === 'x64' ? 'x86_64' : 'arm64');
const release = path.dirname(path.dirname(app)),
  artifacts = readdirSync(release).filter(f => /\.(zip|dmg)$/.test(f));
assert.equal(artifacts.length, 2);
for (const file of artifacts)
  if (file.endsWith('.zip'))
    execFileSync('unzip', ['-tq', path.join(release, file)], { stdio: 'pipe' });
  else execFileSync('hdiutil', ['verify', path.join(release, file)], { stdio: 'pipe' });
const hashes = artifacts.map(
  file =>
    `${createHash('sha256')
      .update(readFileSync(path.join(release, file)))
      .digest('hex')}  ${file}`,
);
writeFileSync(path.join(release, `SHA256SUMS-macOS-${arch}.txt`), hashes.join('\n') + '\n');
const output = path.join(root, 'qa-evidence', `release-${pkg.version}`, `macos-${arch}`);
mkdirSync(output, { recursive: true });
writeFileSync(
  path.join(output, 'production-check.json'),
  JSON.stringify(
    {
      version: pkg.version,
      arch,
      machine,
      codeFilesCompared: code.length,
      codeIdentical: true,
      qaEntryOrDatabaseInProduction: false,
      signature: 'ad-hoc',
      notarized: false,
      archivesVerified: true,
      artifacts,
    },
    null,
    2,
  ),
);
console.log(`Verified ${arch}: ${code.length} identical code files, signature, ZIP and DMG`);
