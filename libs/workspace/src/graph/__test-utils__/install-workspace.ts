/* lint-disable workspace/lib-require-jsdoc-example */
/**
 * A disposable git workspace for the specs of a changed lock file: a library that imports and
 * declares an installed package, one that reads the importing file and one that depends on the
 * library without reading it, a tool whose implementation imports a package and a library that
 * imports another, a library declaring a package it never imports, an application that installs
 * for itself, and targets that answer to a package through their own files, their dependencies, a
 * named project, a tool, the lock file as an input, or not at all.
 *
 * @module graph/__test-utils__/install-workspace
 */

import type { LockFile } from '../lockfile'
import type { PackageManifest } from '../model'
import { execFileSync } from 'node:child_process'
import { after } from 'node:test'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createTempDir } from '@hyperfrontend/testing/fs'

/** The lock file of the workspace: what each kind of package looks like once installed. */
export const INSTALL_LOCK = {
  lockfileVersion: 3,
  packages: {
    '': { version: '0.0.0' },
    'node_modules/dom': { version: '2.0.0', integrity: 'sha512-dom', dependencies: { parser: '^8.0.0' } },
    'node_modules/parser': { version: '8.0.0', integrity: 'sha512-parser' },
    'node_modules/@types/dom': { version: '2.0.0', integrity: 'sha512-types-dom' },
    'node_modules/@types/scope__widget': { version: '1.0.0', integrity: 'sha512-types-widget' },
    'node_modules/@types/env': { version: '1.0.0', integrity: 'sha512-types-env' },
    'node_modules/bundler': { version: '4.0.0', integrity: 'sha512-bundler' },
    'node_modules/codec': { version: '1.0.0', integrity: 'sha512-codec' },
    'node_modules/compiler': { version: '5.0.0', integrity: 'sha512-compiler', bin: { compile: 'bin/compile.js' } },
    'node_modules/shim': { version: '1.0.0', integrity: 'sha512-shim', bin: { shim: 'bin.js' } },
    'node_modules/runner': { version: '1.0.0', integrity: 'sha512-runner' },
    'node_modules/helper': { version: '1.0.0', integrity: 'sha512-helper' },
    'node_modules/stray': { version: '1.0.0', integrity: 'sha512-stray' },
    'node_modules/@fixture/cli': { resolved: 'tools/cli', link: true },
    'tools/cli': { version: '0.0.0', bin: { cli: 'bin.js' } },
  },
} as const satisfies LockFile

/** The root manifest of the workspace: the packages it asks for, and a field that asks for none. */
export const INSTALL_MANIFEST = {
  name: '@fixture/root',
  private: true,
  engines: { node: '>=22' },
  devDependencies: { '@fixture/cli': '*', '@types/env': '1.0.0', compiler: '5.0.0', dom: '2.0.0' },
} as const satisfies PackageManifest

/** The lock file of the application that installs for itself: `dom` from a registry. */
const OWN_LOCK = {
  lockfileVersion: 3,
  packages: {
    '': { version: '0.0.0' },
    'node_modules/dom': { version: '2.0.0', resolved: 'https://registry.npmjs.org/dom/-/dom-2.0.0.tgz' },
  },
}

/**
 * The `package.json` and `project.json` of a library of the workspace.
 *
 * @param name - The library's directory under `libs`
 * @param targets - The targets it declares
 * @param manifest - What its manifest holds besides its name and version
 * @returns The two files, by workspace-relative path
 */
function library(name: string, targets: readonly string[], manifest: PackageManifest = {}): Record<string, string> {
  return {
    [`libs/${name}/package.json`]: stringify({ name: `@fixture/${name}`, version: '0.0.0', ...manifest }),
    [`libs/${name}/project.json`]: stringify({
      name: `lib-${name}`,
      projectType: 'library',
      targets: fromEntries(targets.map((target) => [target, {}])),
    }),
  }
}

/** The files of the workspace, by workspace-relative path. */
const FILES: Readonly<Record<string, string>> = {
  'package.json': stringify(INSTALL_MANIFEST),
  'package-lock.json': stringify(INSTALL_LOCK),
  'project.json': '{ "name": "root", "targets": { "docs": { "inputs": ["{projectRoot}/docs/**/*"] } } }',
  'hf.json': stringify({
    namedInputs: {
      default: ['{projectRoot}/**/*'],
      production: ['default', '!{projectRoot}/**/?(*.)+(spec|test).[jt]s?(x)?(.snap)'],
      sources: ['{projectRoot}/src/**/*'],
    },
    targetDefaults: {
      build: { executor: '@fixture/kit:build', inputs: ['production', '^production'] },
      test: { inputs: ['default', '^production'] },
      lint: { inputs: ['default', '{workspaceRoot}/package.json'] },
      pack: { executor: '@fixture/kit:build', inputs: ['production', { projects: 'lib-kit', input: 'sources' }] },
      notes: { inputs: ['{projectRoot}/notes/**/*'] },
      audit: { inputs: ['{projectRoot}/notes/**/*', '{workspaceRoot}/package-lock.json'] },
      exec: { executor: 'runner:exec', inputs: ['{projectRoot}/notes/**/*'] },
    },
  }),
  'tsconfig.base.json': stringify({
    compilerOptions: {
      paths: {
        '@fixture/core': ['libs/core/src/index.ts'],
        '@fixture/view': ['libs/view/src/index.ts'],
        '@fixture/view/plain': ['libs/view/src/plain.ts'],
      },
    },
  }),
  '.gitignore': 'node_modules\n.hf\n',
  'docs/guide.md': '# Guide\n',
  'shared/words.ts': 'export const words = 1\n',
  ...library('view', ['build', 'test', 'lint', 'notes'], { peerDependencies: { dom: '^2.0.0' } }),
  'libs/view/src/index.ts': "import { parse } from 'dom'\nexport const view = parse\n",
  'libs/view/src/plain.ts': 'export const plain = 1\n',
  'libs/view/notes/plan.md': '# Plan\n',
  ...library('page', ['build', 'test']),
  'libs/page/src/index.ts': "import { view } from '@fixture/view'\nexport const page = view\n",
  ...library('text', ['build', 'test', 'audit']),
  'libs/text/src/index.ts':
    "import { plain } from '@fixture/view/plain'\nimport { words } from '../../../shared/words'\nexport const text = [plain, words]\n",
  ...library('core', ['test']),
  'libs/core/src/index.ts': "import { encode } from 'codec'\nexport const core = encode\n",
  ...library('kit', ['test'], { executors: './executors.json', dependencies: { bundler: '^4.0.0' } }),
  'libs/kit/executors.json': '{ "executors": { "build": { "implementation": "./src/executors/build/executor" } } }',
  'libs/kit/src/executors/build/executor.ts':
    "import { bundle } from 'bundler'\nimport { core } from '@fixture/core'\nexport default (): unknown => bundle(core)\n",
  ...library('plain', ['build', 'test', 'pack', 'notes', 'exec'], { dependencies: { helper: '^1.0.0' } }),
  'libs/plain/src/index.ts': "import type { Widget } from '@scope/widget'\nexport const plain: Widget | null = null\n",
  'libs/plain/notes/plan.md': '# Plan\n',
  'apps/site/package.json': stringify({ name: '@fixture/site', version: '0.0.0', dependencies: { dom: '2.0.0' } }),
  'apps/site/project.json': '{ "name": "site", "projectType": "application", "targets": { "test": {} } }',
  'apps/site/package-lock.json': stringify(OWN_LOCK),
  'apps/site/src/main.ts': "import { parse } from 'dom'\nexport const main = parse\n",
}

/**
 * Creates the workspace in a temporary directory and commits nothing. The directory is removed
 * when the spec file, the suite or the test the call sits in ends.
 *
 * @param files - The text of the files that differ from the fixture's own, by workspace-relative path
 * @returns The absolute root
 */
export function createInstallWorkspace(files: Readonly<Record<string, string>> = {}): string {
  const directory = createTempDir({ prefix: 'lint-graph-install-', tree: { ...FILES, ...files } })
  // why: a caller that keeps no handle on the directory still leaves nothing behind, since node:test runs the hook when the file, the suite or the test the call sits in ends
  after(() => directory.remove())
  execFileSync('git', ['init', '-q'], { cwd: directory.path })
  return directory.path
}
