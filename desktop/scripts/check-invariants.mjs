import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { discoverSuites } from './run-tests.mjs';

const CSS_TOKEN_AND_PALETTE_FILES = new Set([
  'design-tokens.css',
  'journal-themes.css',
  'calendar-colors.css',
]);

// Ratchets keep Phase 2/3 CSS debt strictly non-increasing until consolidated.
const MAX_IMPORTANT_COUNT = 86;
const MAX_HEX_COUNT = 181;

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

// 6. Production CSP must not allow ws://, localhost, 127.0.0.1, or script unsafe-inline
const FORBIDDEN_CSP = /ws:\/\/|localhost|127\.0\.0\.1|script-src[^;]*unsafe-inline/i;
const rootHtml = readFileSync(path.resolve('index.html'), 'utf8');
assert.equal(
  FORBIDDEN_CSP.test(rootHtml),
  false,
  'Production index.html CSP contains dev directives',
);
const builtHtmlPath = path.resolve('dist/client/index.html');
if (existsSync(builtHtmlPath)) {
  const builtHtml = readFileSync(builtHtmlPath, 'utf8');
  assert.equal(
    FORBIDDEN_CSP.test(builtHtml),
    false,
    'Built dist/client/index.html CSP contains dev directives',
  );
}

// 7. Production packages must exclude dist-electron sourcemaps
const pkgJson = JSON.parse(readFileSync(path.resolve('package.json'), 'utf8'));
assert.ok(
  Array.isArray(pkgJson.build?.files) && pkgJson.build.files.includes('!dist-electron/**/*.map'),
  'package.json build.files must exclude !dist-electron/**/*.map',
);
const macosConfigSource = readFileSync(path.resolve('scripts/macos-config.mjs'), 'utf8');
assert.ok(
  macosConfigSource.includes('!dist-electron/**/*.map'),
  'scripts/macos-config.mjs must exclude !dist-electron/**/*.map',
);
for (const pkgScript of ['scripts/package-windows.mjs', 'scripts/package-macos.mjs']) {
  const scriptSource = readFileSync(path.resolve(pkgScript), 'utf8');
  assert.ok(
    scriptSource.includes('\\.map$/i.test'),
    `${pkgScript} must filter out .map sourcemaps when staging app.asar`,
  );
}

// 8. Every BrowserWindow creation site in electron/ must apply standard hardening + crash handling
const electronDir = path.resolve('electron');
for (const name of readdirSync(electronDir)
  .filter(f => f.endsWith('.ts'))
  .sort()) {
  const content = readFileSync(path.join(electronDir, name), 'utf8');
  if (!content.includes('new BrowserWindow(')) continue;
  for (const required of [
    'SECURE_WEB_PREFERENCES',
    'attachNavigationGuards',
    'render-process-gone',
  ]) {
    assert.ok(
      content.includes(required),
      `electron/${name} creates a BrowserWindow without ${required}`,
    );
  }
}
