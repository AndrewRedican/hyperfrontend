// context: the linter knows its packaged rules and reads each file by its extension; the first block registers the workspace's own rule families, and a project's lint.config.ts spreads these blocks before its own.
import { BROWSER_AND_NODE_GLOBALS, CODE, CODE_RULES, JAVASCRIPT, JSDOC_RULES, SCRIPT, TYPESCRIPT, on } from '@hyperfrontend/linter'
import { WORKSPACE_FAMILIES } from './tools/lint/config/families.ts'
import { documentationScopes } from './tools/lint/config/documentation-scopes.ts'
import { publishedSources } from './tools/lint/config/published-sources.ts'
import { DEPENDENCY_CONSTRAINTS, REQUIRE_JSDOC } from './tools/lint/config/rule-sets.ts'

/**
 * Package scope prefixes that must never appear bare in a JSDoc description. `escape-package-tags`
 * reports and fixes them; the same list is handed to `jsdoc/escape-inline-tags` as an allowlist so a single
 * diagnostic and a single fixer own each occurrence.
 */
const WORKSPACE_PACKAGE_PREFIXES = ['@hyperfrontend', '@nx']

export default [
  { families: WORKSPACE_FAMILIES },
  { ignores: ['dist/', 'coverage/', 'tmp/', '**/node_modules/', '**/.next/', '**/out/'] },
  { files: CODE, rules: { ...CODE_RULES, ...on('typescript/no-unused-vars typescript/no-explicit-any typescript/no-non-null-assertion') } },
  { files: JAVASCRIPT, language: { globals: BROWSER_AND_NODE_GLOBALS } },
  { files: SCRIPT, rules: JSDOC_RULES },
  {
    files: SCRIPT,
    rules: {
      'projects/module-boundaries': [
        'error',
        {
          enforceBuildableLibDependency: true,
          // context: @hyperfrontend/testing is the test runtime every project's specs import, whatever tag the project carries, so the tag constraints below would reject the import from every core library.
          allow: [
            '^.*/lint(\\.base)?\\.config\\.ts$',
            '^(?:\\.\\./)*(?:\\./)?tools/lint/config/[^/]+\\.ts$',
            '^@hyperfrontend/testing(/.*)?$',
          ],
          depConstraints: DEPENDENCY_CONSTRAINTS,
        },
      ],
      'no-useless-assignment': 'error',
    },
  },
  {
    // why: every JSON file is selected, most by no rule, so naming one on the command line never answers with an ignored-file warning.
    files: ['**/*.json'],
  },
  {
    files: ['**/package.json'],
    rules: {
      'package-json/restrict-dependency-ranges': [
        'error',
        { forDependencyTypes: ['dependencies', 'devDependencies', 'optionalDependencies'], rangeType: 'pin' },
      ],
      ...on(`
        workspace/lib-pkg-no-main workspace/lib-pkg-description workspace/lib-pkg-fields workspace/lib-pkg-package-json-export
        workspace/lib-pkg-exports-js-only workspace/lib-pkg-exports-exist workspace/lib-pkg-exports-entry-shape workspace/lib-pkg-bundle-entry
        workspace/lib-pkg-secondary-entry-readme workspace/lib-pkg-inherited-fields
      `),
    },
  },
  {
    files: ['**/*.ts'],
    rules: {
      'jsdoc/require-jsdoc': ['error', REQUIRE_JSDOC],
      ...on(`
        jsdoc/require-param-description jsdoc/require-returns-description jsdoc/require-returns jsdoc/require-returns-check
        jsdoc/check-param-names jsdoc/empty-tags jsdoc/no-defaults jsdoc/require-description jsdoc/informative-docs
      `),
      'jsdoc/check-tag-names': ['error', { typed: false, definedTags: ['locked', 'module', 'positional'] }],
      'jsdoc/check-types': 'off',
      'jsdoc/valid-types': 'off',
      'jsdoc/no-types': 'off',
    },
  },
  { files: ['**/*.spec.{ts,tsx,js,jsx}'], rules: { 'jsdoc/require-jsdoc': 'off' } },
  { files: ['**/index.ts'], rules: on('workspace/no-unwanted-barrel-files workspace/no-barrel-star-export') },
  { files: TYPESCRIPT, ignores: ['**/test.setup.ts'], rules: { 'workspace/no-unsafe-builtin-methods': 'error' } },
  {
    // why: the repository's host is reached through an adapter alone; the exceptions are the adapter directories, Forge's own pages (whose tree and blob shapes are host words), and the declarations that must name the host: the Railway source and the services' trusted issuers and outbound origins.
    files: CODE,
    ignores: ['**/*.spec.*', '**/__test-utils__/**', '**/test.setup.ts'],
    rules: {
      'workspace/no-host-outside-adapter': [
        'error',
        {
          exceptions: [
            'tools/pipeline/src/host/',
            'apps/docs-site/src/host/',
            'apps/statistics/src/host/',
            'apps/shield/src/host/',
            'apps/run-state/src/host/',
            'libs/forge/src/hosts/',
            'libs/forge/src/github/',
            'libs/forge/src/gitlab/',
            'libs/forge/src/bitbucket/',
            'libs/forge/src/azure-devops/',
            'libs/forge/src/forgejo/',
            'libs/forge/src/forge/',
            'libs/forge/src/service/web/',
            '.railway/railway.ts',
            'apps/run-state/service.config.ts',
            'apps/artifact-host/service.config.ts',
            'apps/statistics/service.config.ts',
            'apps/shield/service.config.ts',
            'apps/forge/service.config.ts',
          ],
        },
      ],
    },
  },
  {
    files: TYPESCRIPT,
    ignores: ['**/test.setup.ts'],
    rules: {
      ...on(`
        require-node-protocol no-mixed-type-import no-mixed-type-export max-path-occurrences
        no-async-fs-api no-deprecated-tag
        no-todo-comments no-unsafe-regex prefer-exec-file-sync workspace/deepest-import-path
        no-section-dividers no-decorative-header-comments prefer-jsdoc-over-trailing-comments
        no-plain-inline-comments
      `),
      'max-file-lines': ['error', { maxLines: 600, maxLinesTest: 700 }],
      'import-order': ['error', { internalScopes: ['@hyperfrontend'] }],
      'export-order': ['error', { internalScopes: ['@hyperfrontend'] }],
      'no-enum': ['error', { freezeImport: "import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'" }],
    },
  },
  {
    files: SCRIPT,
    rules: {
      'escape-package-tags': ['error', { prefixes: WORKSPACE_PACKAGE_PREFIXES }],
      'jsdoc/escape-inline-tags': ['error', { allowedInlineTags: WORKSPACE_PACKAGE_PREFIXES.map((prefix) => prefix.slice(1)) }],
    },
  },
  { files: TYPESCRIPT, ignores: ['**/test.setup.ts', '**/libs/logging/**'], rules: { 'workspace/no-direct-console': 'error' } },
  { files: TYPESCRIPT, ignores: ['**/test.setup.ts', '**/*.spec.ts'], rules: { 'no-namespace-import': 'error' } },
  {
    files: TYPESCRIPT,
    rules: {
      // why: Node's TypeScript type stripping rejects `<T>expr` outright, so `as` is the only assertion syntax the test runner can parse.
      'typescript/consistent-type-assertions': ['error', { assertionStyle: 'as' }],
      // why: under real ESM a type imported as a value fails at link time, because nothing elides it before the module is linked.
      'typescript/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'separate-type-imports', disallowTypeAnnotations: false },
      ],
    },
  },
  {
    files: TYPESCRIPT,
    ignores: ['**/test.setup.ts', '**/*.spec.ts', '**/*.spec.tsx'],
    rules: { 'no-inline-type-literal': 'error' },
  },
  { files: ['**/*.spec.ts'], rules: on('assertive-test-names jest-mock-after-imports') },
  {
    files: ['**/*.spec.{ts,tsx,js,jsx,mts,cts,mjs,cjs}'],
    rules: on('one-assertion-per-test workspace/no-sleep-before-call-assertion'),
  },
  {
    files: ['**/*.spec.{ts,tsx,mts,cts}', '**/__test-utils__/**/*.{ts,tsx,mts,cts}', 'apps/package-e2e/*/src/support/**/*.ts'],
    rules: on('workspace/no-mkdtemp-in-tests workspace/no-signal-kill-in-tests workspace/no-elapsed-time-ceiling'),
  },
  { files: ['**/test.config.ts'], rules: on('workspace/test-config-file-timeout') },
  {
    files: ['**/*.ts'],
    ignores: ['**/*.spec.ts', '**/test.setup.ts', '**/*.types.ts'],
    rules: on(
      'workspace/lib-require-jsdoc-example workspace/lib-require-jsdoc-example-label workspace/lib-require-module-header workspace/lib-pkg-main-reexports workspace/lib-isomorphic-docs'
    ),
  },
  // why: the parity proof of an isomorphic library is a spec file, written and kept current by the same rule that checks its entry points.
  { files: ['**/*.ts'], ignores: ['**/test.setup.ts'], rules: on('workspace/lib-isomorphic-exports') },
  { files: ['**/project.json', '**/package.json'], rules: on('workspace/lib-isomorphic-entries') },
  {
    files: ['**/*.ts', '**/*.mjs'],
    ignores: ['**/test.setup.ts'],
    rules: {
      // why: publishable libraries ship to Windows consumers, and a Windows CI leg runs the tools, the package e2e suites and the docs-site build scripts, so their sources and specs are all checked.
      'workspace/cross-platform': [
        'error',
        { include: [{ publishableLibraries: true }, { files: ['tools/**', 'apps/package-e2e/**', 'apps/docs-site/scripts/**'] }] },
      ],
    },
  },
  {
    files: ['**/project.json'],
    rules: {
      ...on(`
        workspace/lib-project-metadata workspace/lib-project-version-targets workspace/lib-project-compatibility workspace/lib-project-bundle-config
        workspace/lib-e2e-project-required workspace/deploy-static-headers workspace/coverage-directories-apart
        workspace/lib-project-readme-media workspace/project-publication workspace/project-description
      `),
      // why: the targets of these projects run on the Windows and macOS legs or on a contributor's machine, where a run-commands line goes through cmd.exe instead of sh; the docs site and the demos build on Linux alone
      'projects/command-lines': [
        'error',
        { include: [{ publishableLibraries: true }, { files: ['project.json', 'tools/**', 'apps/package-e2e/**'] }] },
      ],
    },
  },
  {
    files: ['**/README.md'],
    rules: {
      // why: the README rules decide for themselves whether a file is a publishable package's readme, so they can be switched on for every README and still touch only package documentation.
      ...on(`
        workspace/lib-readme-structure workspace/lib-readme-compatibility-table workspace/lib-readme-media-regions
        no-ascii-art-diagrams codeblock-line-width workspace/lib-inline-code-links
      `),
      'workspace/readme-media-asset': ['error', { baseUrl: 'https://www.hyperfrontend.dev/media/', assetRoot: 'assets/media' }],
      'workspace/readme-badge-origins': 'error',
    },
  },
  { files: ['LIBRARY_COMPATIBILITY.md'], rules: { 'workspace/lib-compatibility-matrix': 'error' } },
  {
    // why: each of these rules decides for itself which Markdown is package documentation (a published library's, or a library's or tool's under libs and tools), so it can be switched on for every file and still read only that.
    files: ['**/*.md'],
    rules: {
      ...on('workspace/no-internal-commentary workspace/lib-readme-api-inventory workspace/lib-readme-dependency-claims'),
      // why: the bound marks an outlier for review, about two standard deviations above the typical README's length on a log scale; below it, density is the reviewer's call, and a README that earns more gets a bound of its own in its project's config
      'workspace/lib-submodule-readme-length': ['error', { maxProseWords: 800 }],
    },
  },
  // why: the rule reads only the documentation comments a published library ships, which the API reference renders.
  { files: TYPESCRIPT, rules: { 'workspace/jsdoc-no-internal-commentary': 'error' } },
  {
    files: ['**/*.md'],
    ignores: ['**/README.md'],
    rules: on('no-ascii-art-diagrams codeblock-line-width workspace/lib-inline-code-links'),
  },
  {
    // why: a rule's own documentation shows the code the rule reads, right and wrong, not a use of an API, so the names in it are subjects and not references.
    files: ['**/*.md'],
    ignores: ['**/docs/rules/**'],
    rules: on('workspace/markdown-example-api'),
  },
  {
    // why: an example in a JSDoc block is printed into the API reference and compiled by nothing, so its imports are held to what the packages export.
    files: SCRIPT,
    rules: on('workspace/jsdoc-example-api'),
  },
  // why: a lint process runs from its project's root, so the working directory names the project whose documentation these blocks scope.
  ...documentationScopes(process.cwd()),
  ...publishedSources(process.cwd()),
]
