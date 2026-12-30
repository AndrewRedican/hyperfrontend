/**
 * A disposable workspace for the rules that read the READMEs under a publishable library's
 * sources and its published dependencies: libraries with exports maps in every shape the build
 * accepts, entry sources that export names, and manifests and build options that leave the
 * published package with and without runtime dependencies.
 *
 * @module rules/workspace/__test-utils__/source-readme-workspace
 */

import { join } from 'node:path'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createTempDir } from '@hyperfrontend/testing/fs'

/** The paths the specs lint as. */
export interface SourceReadmeWorkspace {
  /** The workspace root. */
  readonly root: string
  /** The absolute path of a workspace-relative file. */
  readonly file: (path: string) => string
  /** Removes the workspace. */
  readonly remove: () => void
}

/**
 * A publishable library's `project.json`.
 *
 * @param build - The build target's options
 * @returns The file's text
 */
const publishable = (build?: Record<string, unknown>): string =>
  stringify({ projectType: 'library', targets: { build: build === undefined ? {} : { options: build }, publish: {} } })

/**
 * Source text exporting each name as a constant, or as a type where the name opens with a capital.
 *
 * @param names - The identifiers the module exports
 * @returns The module's text
 */
const exporting = (names: readonly string[]): string =>
  names
    .map((name) => (/^[A-Z][a-z]/.test(name) ? `export type ${name} = { readonly name: '${name}' }` : `export const ${name} = 1`))
    .join('\n') + '\n'

/** The entry `./queue`, built from `src/lib/queue` as the network protocol package lays it out. */
const QUEUE = exporting([
  'Queue',
  'MessageHandler',
  'QueueFailureHandler',
  'QueueOperation',
  'QueueCreatorArguments',
  'QueueCreatorValidity',
  'SealQueueCreater',
  'OpenQueueCreater',
  'createQueue',
  'createSealQueue',
  'createOpenQueue',
])

/** The entry `./host`, one of whose exports shares its name with a plain word. */
const HOST = exporting([
  'createShell',
  'builtInDisplayModes',
  'mountEmbedded',
  'DisplayMode',
  'ShellHandle',
  'CreateShellOptions',
  'ExperiencePlugin',
  'Cache',
])

/** The entry `./actions`: action creators and their types. */
const ACTIONS = exporting(['start', 'pause', 'cancel', 'success', 'fail', 'START', 'PAUSE', 'CANCEL', 'SUCCESS', 'FAIL'])

/** The entry `./parse`: a changelog parser and its per-line helpers. */
const PARSE = exporting([
  'tokenize',
  'parseChangelog',
  'parseVersionFromHeading',
  'parseCommitRefs',
  'parseIssueRefs',
  'parseBreakingFromItem',
  'parseScopeFromItem',
])

/**
 * Creates the workspace in the temporary directory.
 *
 * @returns Its paths
 */
export function createSourceReadmeWorkspace(): SourceReadmeWorkspace {
  const directory = createTempDir({
    prefix: 'lint-src-readme-',
    tree: {
      'hf.json': '{}',
      // context: the library every README rule reads, with an exports map in each shape the build accepts
      'libs/pub/project.json': publishable({ esm: { bundleAllDeps: true }, cjs: [{ bundleAllDeps: { exclude: ['left-out'] } }] }),
      'libs/pub/package.json': stringify({
        name: '@scope/pub',
        exports: {
          '.': './src/index.ts',
          './queue': './src/lib/queue/index.js',
          './host': { types: './src/host/index.d.ts', import: './src/host/index.js' },
          './browser/channel': './src/browser/channel/index.js',
          './node/channel': { node: { default: './src/node/channel/index.js' } },
          './actions': './src/actions/index.ts',
          './parse': './src/parse/index.ts',
          './parse/line': './src/parse/line/index.ts',
          './parse/heading': './src/parse/heading/index.ts',
          './weird': { import: 42, custom: null },
          './missing': './src/missing/index.js',
          './patterns/*': './src/patterns/*.js',
          './package.json': './package.json',
        },
        dependencies: { '@scope/utils': '1.0.0', inlined: '1.0.0', 'left-out': '1.0.0', typescript: '5.0.0', 'peer-dep': '1.0.0' },
        peerDependencies: { 'peer-dep': '1.0.0', optional: '1.0.0', react: '18.0.0' },
        peerDependenciesMeta: { optional: { optional: true } },
      }),
      'libs/pub/src/index.ts': 'export const rootThing = 1\nexport default rootThing\n',
      'libs/pub/src/lib/queue/index.ts': QUEUE,
      'libs/pub/src/host/index.ts': HOST,
      'libs/pub/src/browser/channel/index.ts': 'export const createChannel = 1\n',
      'libs/pub/src/node/channel/index.ts': 'export const createChannel = 1\n',
      'libs/pub/src/actions/index.ts': ACTIONS,
      'libs/pub/src/parse/index.ts': PARSE,
      'libs/pub/src/parse/line/index.ts': 'export const parseLine = 1\n',
      'libs/pub/src/parse/heading/index.ts': 'export const parseHeading = 1\n',
      'libs/pub/src/patterns/.keep': '',
      // context: a manifest whose exports map is one target, and that names no package
      'libs/flat/project.json': publishable(),
      'libs/flat/package.json': stringify({ exports: './src/index.js' }),
      'libs/flat/src/index.ts': 'export const flat = 1\n',
      // context: an exports map of conditions alone, for the root entry
      'libs/conditions/project.json': publishable(),
      'libs/conditions/package.json': stringify({ name: '@scope/conditions', exports: { import: './src/index.js' } }),
      'libs/conditions/src/index.ts': 'export const conditional = 1\n',
      // context: a library whose build bundles every dependency it declares
      'libs/self-contained/project.json': publishable({ esm: { bundleAllDeps: true } }),
      'libs/self-contained/package.json': stringify({
        name: '@scope/self-contained',
        dependencies: { '@scope/utils': '1.0.0', inlined: '1.0.0' },
      }),
      // context: a library whose build keeps the workspace's own packages external
      'libs/keeps/project.json': publishable({ esm: { bundleWorkspaceDeps: false } }),
      'libs/keeps/package.json': stringify({ name: '@scope/keeps', dependencies: { '@scope/utils': '1.0.0' } }),
      // context: a build target with no options, and a dependency only an ignored folder carries as a project
      'libs/plain/project.json': publishable(),
      'libs/plain/package.json': stringify({ name: '@scope/plain', dependencies: { tslib: '2.0.0', ghost: '1.0.0' } }),
      // context: a library without a manifest
      'libs/bare/project.json': publishable(),
      // context: a library that does not publish, and the workspace package it carries
      'libs/utils/project.json': stringify({ projectType: 'library', targets: { build: {} } }),
      'libs/utils/package.json': stringify({ name: '@scope/utils' }),
      'libs/utils/src/README.md': '',
      'tools/nameless/project.json': '{}',
      'tools/nameless/package.json': '{}',
      'node_modules/ghost/project.json': '{}',
      'node_modules/ghost/package.json': stringify({ name: 'ghost' }),
      'dist/ghost/project.json': '{}',
      'dist/ghost/package.json': stringify({ name: 'ghost' }),
      '.cache/ghost/project.json': '{}',
      '.cache/ghost/package.json': stringify({ name: 'ghost' }),
    },
  })
  const root = directory.path
  return { root, file: (path) => join(root, path), remove: directory.remove }
}
