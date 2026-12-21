import baseConfig from '../../../lint.base.config.ts'

export default [
  ...baseConfig,
  {
    files: ['**/*.ts'],
    ignores: ['**/*.spec.ts', '**/*.types.ts'],
    rules: {
      'workspace/lib-pkg-main-reexports': ['error', { topology: 'isomorphic' }],
    },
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
