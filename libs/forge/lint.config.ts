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
    // why: an entry of a service library documents what an operator must know of it (its failures, limits, durability and what it lets through), which has no other home in the package
    files: ['src/**/README.md'],
    rules: { 'workspace/lib-submodule-readme-length': ['error', { maxProseWords: 2000 }] },
  },
  {
    // why: the service entry is the operator's manual of a self-hosted Git server: its command, host, settings, backups and restores
    files: ['src/service/README.md'],
    rules: { 'workspace/lib-submodule-readme-length': ['error', { maxProseWords: 3600 }] },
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
