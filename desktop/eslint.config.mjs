import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

const LIVE_JOURNAL_ALLOWLIST = new Set([
  'ui.tsx',
  'App.tsx',
  'BreakBar.tsx',
  'FocusControls.tsx',
  'ItemInspectorBase.tsx',
  'OutlineItemRow.tsx',
  'TaskCard.tsx',
  'Today.tsx',
]);

const CSS_MANIFEST_ALLOWLIST = new Set(['main.tsx', 'feature-styles.ts']);

function srcBasename(filename) {
  const normalized = filename.replace(/\\/g, '/');
  const match = normalized.match(/\/src\/([^/]+\.(?:ts|tsx))$/);
  return match ? match[1] : null;
}

function isFetchCallee(callee) {
  if (callee.type === 'Identifier' && (callee.name === 'fetch' || callee.name === 'fetchImpl')) {
    return true;
  }
  if (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.object.type === 'Identifier' &&
    callee.object.name === 'net' &&
    callee.property.type === 'Identifier' &&
    callee.property.name === 'fetch'
  ) {
    return true;
  }
  if (callee.type === 'LogicalExpression') {
    const rightIsFetch = callee.right.type === 'Identifier' && callee.right.name === 'fetch';
    const leftIsFetchProp =
      callee.left.type === 'MemberExpression' &&
      !callee.left.computed &&
      callee.left.property.type === 'Identifier' &&
      callee.left.property.name === 'fetch';
    return rightIsFetch || leftIsFetchProp;
  }
  return false;
}

const focusJournalPlugin = {
  rules: {
    'no-effect-without-deps': {
      meta: {
        type: 'problem',
        docs: {
          description: 'Require a dependency array on every useEffect() call.',
        },
        schema: [],
      },
      create(context) {
        return {
          CallExpression(node) {
            const isEffect =
              (node.callee.type === 'Identifier' && node.callee.name === 'useEffect') ||
              (node.callee.type === 'MemberExpression' &&
                !node.callee.computed &&
                node.callee.property.type === 'Identifier' &&
                node.callee.property.name === 'useEffect');
            if (isEffect && node.arguments.length < 2) {
              context.report({
                node,
                message:
                  'useEffect() must pass a dependency array; missing deps run after every render and can clear refs during clock ticks.',
              });
            }
          },
        };
      },
    },
    'no-component-css-import': {
      meta: {
        type: 'problem',
        docs: {
          description:
            'Disallow CSS imports in src/*.ts(x) outside src/main.tsx and src/feature-styles.ts.',
        },
        schema: [],
      },
      create(context) {
        const base = srcBasename(context.filename);
        if (!base || CSS_MANIFEST_ALLOWLIST.has(base)) return {};
        return {
          ImportDeclaration(node) {
            if (typeof node.source?.value === 'string' && node.source.value.endsWith('.css')) {
              context.report({
                node,
                message:
                  'Import feature CSS only from src/feature-styles.ts (or src/main.tsx) to keep theme ordering and single-CSS bundling intact.',
              });
            }
          },
        };
      },
    },
    'no-live-journal-leak': {
      meta: {
        type: 'problem',
        docs: {
          description: 'Restrict per-second useLiveJournal() to live ticking-clock components.',
        },
        schema: [],
      },
      create(context) {
        const base = srcBasename(context.filename);
        if (!base || LIVE_JOURNAL_ALLOWLIST.has(base)) return {};
        return {
          ImportDeclaration(node) {
            const importsLive = node.specifiers.some(
              specifier =>
                specifier.type === 'ImportSpecifier' &&
                specifier.imported?.name === 'useLiveJournal',
            );
            if (importsLive) {
              context.report({
                node,
                message:
                  'Do not subscribe non-clock components to per-second useLiveJournal(); use revision-only useJournal() instead.',
              });
            }
          },
        };
      },
    },
    'no-ref-fallback-readlocal': {
      meta: {
        type: 'problem',
        docs: {
          description:
            'Disallow mutable *.current ref fallbacks in readLocal() and disallow readLocal imports in content-page-state.ts.',
        },
        schema: [],
      },
      create(context) {
        const base = srcBasename(context.filename);
        if (!base || base === 'workspace-state.ts') return {};
        return {
          ImportDeclaration(node) {
            if (base !== 'content-page-state.ts') return;
            const importsReadLocal = node.specifiers.some(
              specifier =>
                specifier.type === 'ImportSpecifier' && specifier.imported?.name === 'readLocal',
            );
            if (importsReadLocal) {
              context.report({
                node,
                message:
                  'Use readMemory() in content-page-state.ts instead of readLocal() so explicit null clears survive cross-instance sync.',
              });
            }
          },
          CallExpression(node) {
            if (
              node.callee.type === 'Identifier' &&
              node.callee.name === 'readLocal' &&
              node.arguments.length >= 2
            ) {
              const fallback = node.arguments[1];
              if (
                fallback.type === 'MemberExpression' &&
                !fallback.computed &&
                fallback.property.type === 'Identifier' &&
                fallback.property.name === 'current'
              ) {
                context.report({
                  node: fallback,
                  message:
                    'Passing a *.current ref fallback to readLocal() swallows explicitly stored null values; use useContentMemory() or readMemory().',
                });
              }
            }
          },
        };
      },
    },
    'no-fetch-without-omit-credentials': {
      meta: {
        type: 'problem',
        docs: {
          description: "Require credentials: 'omit' on outbound fetch requests in Electron.",
        },
        schema: [],
      },
      create(context) {
        return {
          CallExpression(node) {
            if (!isFetchCallee(node.callee)) return;
            const init = node.arguments[1];
            if (!init || init.type !== 'ObjectExpression') {
              context.report({
                node,
                message: "Electron fetch calls must pass options with credentials: 'omit'.",
              });
              return;
            }
            const credentialsProps = init.properties.filter(
              prop =>
                prop.type === 'Property' &&
                !prop.computed &&
                ((prop.key.type === 'Identifier' && prop.key.name === 'credentials') ||
                  (prop.key.type === 'Literal' && prop.key.value === 'credentials')),
            );
            const lastProp = credentialsProps.at(-1);
            if (!lastProp || lastProp.value.type !== 'Literal' || lastProp.value.value !== 'omit') {
              context.report({
                node,
                message: "Electron fetch calls must specify credentials: 'omit'.",
              });
            }
          },
        };
      },
    },
    'use-ime-helper': {
      meta: {
        type: 'problem',
        docs: {
          description:
            'Require isImeComposing() instead of direct .isComposing or keyCode 229 checks in src/.',
        },
        schema: [],
      },
      create(context) {
        const base = srcBasename(context.filename);
        if (!base || base === 'ime.ts') return {};
        return {
          MemberExpression(node) {
            if (
              !node.computed &&
              node.property.type === 'Identifier' &&
              node.property.name === 'isComposing'
            ) {
              context.report({
                node,
                message:
                  "Use isImeComposing(event) from './ime' instead of checking isComposing or keyCode 229 directly.",
              });
            }
          },
          BinaryExpression(node) {
            if (!['===', '!==', '==', '!='].includes(node.operator)) return;
            const isKeyCodeMember = expr =>
              expr.type === 'MemberExpression' &&
              !expr.computed &&
              expr.property.type === 'Identifier' &&
              expr.property.name === 'keyCode';
            const is229 = expr => expr.type === 'Literal' && expr.value === 229;
            if (
              (isKeyCodeMember(node.left) && is229(node.right)) ||
              (isKeyCodeMember(node.right) && is229(node.left))
            ) {
              context.report({
                node,
                message:
                  "Use isImeComposing(event) from './ime' instead of checking isComposing or keyCode 229 directly.",
              });
            }
          },
        };
      },
    },
    'no-raw-dialog-element': {
      meta: {
        type: 'problem',
        docs: {
          description: 'Disallow raw <dialog> elements and .showModal() outside ui.tsx Modal.',
        },
        schema: [],
      },
      create(context) {
        const base = srcBasename(context.filename);
        if (!base || base === 'ui.tsx') return {};
        return {
          JSXOpeningElement(node) {
            if (node.name.type === 'JSXIdentifier' && node.name.name === 'dialog') {
              context.report({
                node,
                message:
                  "Render modals through <Modal> from './ui' instead of raw <dialog>/showModal() so Escape, backdrop dismissal, busy locks and focus restoration stay consistent.",
              });
            }
          },
          CallExpression(node) {
            if (
              node.callee.type === 'MemberExpression' &&
              !node.callee.computed &&
              node.callee.property.type === 'Identifier' &&
              node.callee.property.name === 'showModal'
            ) {
              context.report({
                node,
                message:
                  "Render modals through <Modal> from './ui' instead of raw <dialog>/showModal() so Escape, backdrop dismissal, busy locks and focus restoration stay consistent.",
              });
            }
          },
        };
      },
    },
  },
};

export default [
  {
    ignores: [
      'dist/**',
      'dist-electron/**',
      'release/**',
      'qa-data/**',
      'qa-evidence/**',
      'design-*/**',
      'node_modules/**',
      'src/App.jsx',
      'src/main.jsx',
    ],
  },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaFeatures: { jsx: true },
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
    },
    plugins: {
      'react-hooks': reactHooks,
      'focus-journal': focusJournalPlugin,
    },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'no-unreachable': 'error',
      'no-dupe-keys': 'error',
      'no-duplicate-case': 'error',
      'no-self-assign': 'error',
      'no-constant-binary-expression': 'error',
      'focus-journal/no-effect-without-deps': 'error',
      'focus-journal/no-component-css-import': 'error',
      'focus-journal/no-live-journal-leak': 'error',
      'focus-journal/no-ref-fallback-readlocal': 'error',
      'focus-journal/use-ime-helper': 'error',
      'focus-journal/no-raw-dialog-element': 'error',
    },
  },
  {
    files: ['electron/**/*.ts'],
    plugins: {
      'focus-journal': focusJournalPlugin,
    },
    rules: {
      'focus-journal/no-fetch-without-omit-credentials': 'error',
    },
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    plugins: {
      'react-hooks': reactHooks,
      'focus-journal': focusJournalPlugin,
    },
    rules: {
      'no-unreachable': 'error',
      'no-dupe-keys': 'error',
      'no-duplicate-case': 'error',
      'no-self-assign': 'error',
      'no-constant-binary-expression': 'error',
    },
  },
];
