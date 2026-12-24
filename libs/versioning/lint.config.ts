import baseConfig from '../../lint.base.config.ts'

export default [
  ...baseConfig,
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      'max-file-lines': [
        'error',
        {
          maxLines: 600,
          maxLinesTest: 1100,
        },
      ],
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
          ignoredFiles: ['{projectRoot}/lint.config.ts', '{projectRoot}/scripts/**'],
        },
      ],
    },
  },
]
