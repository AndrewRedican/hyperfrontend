import baseConfig from '../../lint.base.config.ts'

export default [
  ...baseConfig,
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      'max-file-lines': [
        'error',
        {
          maxLines: 500,
          maxLinesTest: 870,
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
          ignoredFiles: ['{projectRoot}/lint.config.ts'],
        },
      ],
    },
  },
  // Enforce use of core/fs wrappers instead of direct node:fs imports
  {
    files: ['src/**/*.ts'],
    ignores: ['src/**/*.spec.ts', 'src/**/__test-utils__/**', 'src/core/**/*.ts', 'src/vfs/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['node:fs', 'fs'],
              importNames: ['existsSync', 'readFileSync', 'writeFileSync', 'statSync', 'lstatSync', 'readdirSync'],
              message: 'Use wrappers from core/fs instead of direct Node.js fs imports.',
            },
          ],
        },
      ],
    },
  },
]
