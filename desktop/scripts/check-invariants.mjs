import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { discoverSuites } from './run-tests.mjs';

const CSS_TOKEN_AND_PALETTE_FILES = new Set([
  'design-tokens.css',
  'journal-themes.css',
  'calendar-colors.css',
]);

// Ratchets keep Phase 2 CSS debt strictly non-increasing until consolidated.
const MAX_IMPORTANT_COUNT = 86;
const MAX_HEX_COUNT = 256;

function collectTestFiles(dir, prefix = 'tests') {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) out.push(...collectTestFiles(path.join(dir, entry.name), rel));
    else if (/\.test\.(?:ts|mjs|js)$/.test(entry.name)) out.push(rel);
  }
  return out.sort((a, b) => a.localeCompare(b));
}

function readAllFiles(dir, exts) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...readAllFiles(full, exts));
    else if (exts.some(ext => entry.name.endsWith(ext))) {
      out.push([entry.name, readFileSync(full, 'utf8')]);
    }
  }
  return out;
}

// 1. Test auto-discovery completeness
const suites = discoverSuites();
const discoveredSet = new Set(Object.values(suites).flat());
const allDiskTests = collectTestFiles(path.resolve('tests'));
const missingTests = allDiskTests.filter(file => !discoveredSet.has(file));
assert.deepEqual(
  missingTests,
  [],
  `Test files missing from run-tests suites: ${missingTests.join(', ')}`,
);

// 2. Single CSS manifest + zero component CSS imports
const srcDir = path.resolve('src');
const cssFiles = readdirSync(srcDir)
  .filter(name => name.endsWith('.css'))
  .sort((a, b) => a.localeCompare(b));
const mainSource = readFileSync(path.join(srcDir, 'main.tsx'), 'utf8');
const featureStylesSource = readFileSync(path.join(srcDir, 'feature-styles.ts'), 'utf8');

const manifestCss = new Set();
for (const content of [mainSource, featureStylesSource]) {
  for (const match of content.matchAll(/import\s+['"]\.\/([^'"]+\.css)['"]/g)) {
    manifestCss.add(match[1]);
  }
}

const unmanifestedCss = cssFiles.filter(name => !manifestCss.has(name));
assert.deepEqual(
  unmanifestedCss,
  [],
  `CSS files in src/ missing from main.tsx or feature-styles.ts: ${unmanifestedCss.join(', ')}`,
);

for (const name of readdirSync(srcDir).filter(f => /\.(ts|tsx)$/.test(f))) {
  if (name === 'main.tsx' || name === 'feature-styles.ts') continue;
  const content = readFileSync(path.join(srcDir, name), 'utf8');
  assert.equal(
    /\.css['"]/.test(content),
    false,
    `Component ${name} must not import CSS directly; register it in feature-styles.ts instead.`,
  );
}

// 3. Zero unreachable tracked src/*.{ts,tsx} modules
const corpus = [
  ...readAllFiles(srcDir, ['.ts', '.tsx']),
  ...readAllFiles(path.resolve('tests'), ['.ts', '.tsx', '.mjs', '.cjs']),
  ...readAllFiles(path.resolve('scripts'), ['.ts', '.mjs', '.cjs']),
  ...readAllFiles(path.resolve('core'), ['.ts']),
  ...readAllFiles(path.resolve('electron'), ['.ts']),
]
  .map(([, text]) => text)
  .join('\n');

const unreferencedSrc = [];
for (const name of readdirSync(srcDir).filter(f => /\.(ts|tsx)$/.test(f))) {
  if (name === 'main.tsx') continue;
  const base = name.replace(/\.(ts|tsx)$/, '');
  const ref = new RegExp(
    `['"./]${base.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')}(?:\\.tsx|\\.ts)?['"]`,
  );
  if (!ref.test(corpus)) unreferencedSrc.push(name);
}
assert.deepEqual(
  unreferencedSrc,
  [],
  `Unreferenced TypeScript files in src/: ${unreferencedSrc.join(', ')}`,
);

// 4. Built single-CSS bundle invariant when dist/client/assets exists
const builtAssetsDir = path.resolve('dist/client/assets');
if (existsSync(builtAssetsDir)) {
  const builtCss = readdirSync(builtAssetsDir).filter(name => name.endsWith('.css'));
  assert.equal(
    builtCss.length,
    1,
    `Expected exactly 1 CSS bundle in dist/client/assets, found ${builtCss.length}: ${builtCss.join(', ')}`,
  );
}

// 5. CSS debt ratchets across non-token/theme/palette stylesheets
let importantCount = 0;
let hexCount = 0;
for (const name of cssFiles) {
  if (CSS_TOKEN_AND_PALETTE_FILES.has(name)) continue;
  const content = readFileSync(path.join(srcDir, name), 'utf8');
  importantCount += (content.match(/!important\b/g) ?? []).length;
  hexCount += (content.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).length;
}

console.log(
  JSON.stringify({
    testsCovered: discoveredSet.size,
    cssManifestCount: cssFiles.length,
    nonThemeCssImportant: importantCount,
    nonThemeCssHex: hexCount,
  }),
);

assert.ok(
  importantCount <= MAX_IMPORTANT_COUNT,
  `CSS !important count regressed: ${importantCount} > ${MAX_IMPORTANT_COUNT}`,
);
assert.ok(hexCount <= MAX_HEX_COUNT, `CSS #hex count regressed: ${hexCount} > ${MAX_HEX_COUNT}`);
