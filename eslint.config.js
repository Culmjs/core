import tseslint from 'typescript-eslint'

export default tseslint.config(
  {
    ignores: [
      'node_modules',
      '.superpowers',
      'packages-private',
      '**/dist',
      '.pack',
      'packages/surface/src/mount.js',
      'packages/surface/src/page.js',
      'packages/surface/src/pageTools.js',
      'packages/surface/__browser__/fixtures/mount-beta10.js',
    ],
  },
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { fixStyle: 'inline-type-imports' },
      ],
    },
  },
  {
    files: ['packages/core/src/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              // anything that is not a relative path: node:*, @culmjs/*, bare specifiers
              regex: '^(?!\\.{1,2}/)',
              message: 'core imports only relative files',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        'window',
        'document',
        'process',
        'Buffer',
        'require',
        'module',
        'global',
      ],
    },
  },
  {
    files: ['packages/webmcp/src/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              // the core root, or a ./ path that never climbs
              regex: '^(?!@culmjs/core$|\\./(?!(.*/)?\\.\\.(/|$)))',
              message: 'webmcp imports only @culmjs/core and its own files',
            },
          ],
        },
      ],
      // no-restricted-imports does not see import()
      'no-restricted-syntax': [
        'error',
        { selector: 'ImportExpression', message: 'webmcp does not import()' },
      ],
    },
  },
  {
    files: ['packages/surface/src/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              // the core root, its projection and scripts entries, or a ./ path that never climbs
              regex:
                '^(?!@culmjs/core(/internal/projection|/scripts)?$|\\./(?!(.*/)?\\.\\.(/|$)))',
              message: 'surface imports only @culmjs/core and its own files',
            },
          ],
        },
      ],
      // no-restricted-imports does not see import()
      'no-restricted-syntax': [
        'error',
        { selector: 'ImportExpression', message: 'surface does not import()' },
      ],
    },
  },
  // tools src and bin may not import by a relative path that resolves outside
  // packages/tools/ (core is imported as @culmjs/core/<sub-path>). A file
  // `depth` folders under src/bin needs depth + 2 climbs to leave the package.
  ...Array.from({ length: 8 }, (_, depth) => {
    const out = `^(\\./)*(\\.\\./(\\./)*){${depth + 2},}`
    const dir = '*/'.repeat(depth)
    return {
      files: [
        `packages/tools/src/${dir}*.{ts,mts,cts,js,mjs,cjs,tsx}`,
        `packages/tools/bin/${dir}*.{ts,mts,cts,js,mjs,cjs,tsx}`,
      ],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                regex: out,
                message:
                  'tools src may not import by a relative path outside packages/tools',
              },
            ],
          },
        ],
        // no-restricted-imports does not see import()
        'no-restricted-syntax': [
          'error',
          {
            selector: `ImportExpression > Literal[value=/${out.replaceAll('/', '\\x2f')}/]`,
            message:
              'tools src may not import by a relative path outside packages/tools',
          },
          {
            selector: `ImportExpression > TemplateLiteral[quasis.0.value.raw=/${out.replaceAll('/', '\\x2f')}/]`,
            message:
              'tools src may not import by a relative path outside packages/tools',
          },
        ],
      },
    }
  }),
)
