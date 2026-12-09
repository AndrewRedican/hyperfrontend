import baseConfig from '../../lint.base.config.ts'
import { DEPENDENCY_CONSTRAINTS } from '../../tools/lint/config/rule-sets.ts'

export default [
  ...baseConfig,
  {
    // why: the spec reads the Railway configuration the main pipeline applies, so a value the service would refuse at boot fails the pull request instead of the deploy
    files: ['src/railway.spec.ts'],
    rules: {
      'projects/module-boundaries': [
        'error',
        {
          enforceBuildableLibDependency: true,
          allow: [
            '^.*/lint(\\.base)?\\.config\\.ts$',
            '^(?:\\.\\./)*(?:\\./)?tools/lint/config/[^/]+\\.ts$',
            '^@hyperfrontend/testing(/.*)?$',
            '^(?:\\.\\./)+\\.railway/railway$',
          ],
          depConstraints: DEPENDENCY_CONSTRAINTS,
        },
      ],
    },
  },
  {
    // why: the tracked packages are a hand-written list, which only this rule holds to the publishable libraries.
    files: ['service.config.ts'],
    rules: {
      'workspace/statistics-packages': 'error',
    },
  },
  {
    files: ['**/*.json'],
    rules: {
      'projects/dependency-checks': [
        'error',
        {
          ignoredDependencies: ['@hyperfrontend/testing'],
          ignoredFiles: ['{projectRoot}/lint.config.ts', '{projectRoot}/src/railway.spec.ts'],
        },
      ],
    },
  },
]
