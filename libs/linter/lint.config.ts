import baseConfig from '../../lint.base.config.ts'

export default [
  ...baseConfig,
  {
    files: ['**/*.ts'],
    ignores: ['**/*.spec.ts', '**/test.config.ts', '**/test.setup.ts', '**/*.types.ts'],
    rules: {
      'workspace/lib-pkg-main-reexports': ['error', { topology: 'fragmented' }],
    },
  },
  {
    // why: a module under rules/ is imported on first use and by no entry, so a bundle holds its values only where it holds the rule that reads them
    files: ['src/rules/**/*.ts'],
    rules: { 'require-pure-annotation': 'off' },
  },
  {
    files: ['**/*.json'],
    rules: {
      'projects/dependency-checks': [
        'error',
        {
          ignoredDependencies: [
            '@hyperfrontend/testing',
            // why: the tree-shaking spec bundles the sources with rollup after compiling them with typescript; the published package never imports either.
            'rollup',
            'typescript',
          ],
          ignoredFiles: ['{projectRoot}/lint.config.ts'],
        },
      ],
    },
  },
]
