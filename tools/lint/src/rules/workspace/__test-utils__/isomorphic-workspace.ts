/**
 * A disposable workspace of libraries with isomorphic groups, for the specs of the rules that
 * hold mirrored entry points to their contract.
 *
 * @module rules/workspace/__test-utils__/isomorphic-workspace
 */

import { join, posix } from 'node:path'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createTempDir } from '@hyperfrontend/testing/fs'

/**
 * The project file of a library.
 *
 * @param metadata - Its `metadata` field
 * @param publish - Whether it has a publish target, which makes it publishable
 * @returns The file's text
 */
function project(metadata: unknown = {}, publish = true): string {
  return stringify({ projectType: 'library', targets: publish ? { build: {}, publish: {} } : { build: {} }, metadata })
}

/** The browser and Node.js group every library but one declares. */
const GROUP = [{ browser: './browser', node: './node' }]

/**
 * The manifest of a library exporting entry points from their index modules.
 *
 * @param subpaths - The export keys, each built from the index module below `src` at the same place
 * @returns The file's text
 */
function manifest(...subpaths: string[]): string {
  return stringify({
    name: '@hyperfrontend/x',
    exports: {
      ...fromEntries(subpaths.map((subpath) => [subpath, `./src${subpath.slice(1)}/index.js`])),
      './package.json': './package.json',
    },
  })
}

/** The documentation both platforms of the conforming library give `run`. */
const RUN_DOC = `/**
 * Runs the input once.
 *
 * @param input - What to run
 * @returns What ran
 */`

/**
 * An implementation of the conforming library's API, the same documentation on each platform.
 *
 * @param platform - The runtime the implementation names in its bodies, which differ
 * @returns The module's text
 */
const implementation = (platform: string): string => `${RUN_DOC}
export function run(input: string): string {
  /** A note about the ${platform} implementation, which is not compared. */
  const note = (): string => '${platform}'
  return input + note()
}

/**
 * Formats a number.
 *
 * @param value - The number
 * @returns The text
 */
export function format(value: number): string
/**
 * Formats a text.
 *
 * @param value - The text
 * @returns The text
 */
export function format(value: string): string
export function format(value: number | string): string {
  return String(value)
}

/** An engine with one documented member. */
export class Engine {
  /** Starts the engine. */
  start(): void {
    /** Implementation detail of the ${platform} engine. */
    const detail = 1
    void detail
  }
}
`

/** The files of the workspace. */
const FILES: Readonly<Record<string, string>> = {
  'hf.json': '{}',
  'package.json': stringify({ name: 'workspace', private: true }),

  'iso/project.json': project({ isomorphic: GROUP }),
  'iso/package.json': manifest('./browser', './node', './common', './browser/a/b/c/d/e', './node/a/b/c/d/e'),
  'iso/src/lib/model.ts':
    "/** The options. */\nexport interface Options {\n  /** The size. */\n  readonly size: number\n}\n\n/** A mode. */\nexport type Mode = 'a' | 'b'\n",
  'iso/src/lib/neutral.ts': '/** A value every platform shares. */\nexport const neutral = 1\n',
  'iso/src/lib/run/browser.ts': implementation('browser'),
  'iso/src/lib/run/node.ts': implementation('node'),
  'iso/src/browser/index.ts':
    "/**\n * The browser entry.\n *\n * @module x/browser\n */\nexport type { Mode, Options } from '../lib/model'\nexport { neutral } from '../lib/neutral'\nexport { Engine, format, run } from '../lib/run/browser'\n\n/** Made where it is exported. */\nexport const local = (): string => 'browser'\n",
  'iso/src/node/index.ts':
    "/**\n * The Node.js entry.\n *\n * @module x/node\n */\nexport type { Mode, Options } from '../lib/model'\nexport { neutral } from '../lib/neutral'\nexport { Engine, format, run } from '../lib/run/node'\n\n/** Made where it is exported. */\nexport const local = (): string => 'node'\n",
  'iso/src/common/index.ts': "export { neutral } from '../lib/neutral'\n",
  'iso/src/browser/a/b/c/d/e/index.ts':
    '/** Five levels down. */\nexport const deep = (): number => 1\n\nexport default function (): number {\n  return 1\n}\n',
  'iso/src/node/a/b/c/d/e/index.ts':
    '/** Five levels down. */\nexport const deep = (): number => 2\n\nexport default function (): number {\n  return 2\n}\n',
  'iso/src/isomorphic-types.spec.ts': '',

  'drift/project.json': project({ isomorphic: GROUP }),
  'drift/package.json': manifest('./browser', './node'),
  'drift/src/lib/settings-browser.ts': '/** Settings. */\nexport interface Settings {\n  /** A. */\n  readonly a: string\n}\n',
  'drift/src/lib/settings-node.ts': '/** Settings. */\nexport interface Settings {\n  /** A. */\n  readonly a: string\n}\n',
  'drift/src/browser/index.ts': [
    "export type { Settings } from '../lib/settings-browser'",
    '',
    '/** Runs it in the browser. */',
    "export const run = (): string => 'browser'",
    '',
    '/** Only here. */',
    'export const onlyBrowser = 1',
    '',
    '/** A kind. */',
    "export type Kind = 'a'",
    '',
    'export const undocumented = (): number => 1',
    '',
    '/** One way. */',
    'export function overloaded(value: number): string',
    'export function overloaded(value: number | string): string {',
    '  return String(value)',
    '}',
    '',
  ].join('\n'),
  'drift/src/node/index.ts': [
    "export type { Settings } from '../lib/settings-node'",
    '',
    '/** Runs it in Node.js. */',
    "export const run = (): string => 'node'",
    '',
    '/** A kind. */',
    "export const Kind = 'a'",
    '',
    '  /**',
    '   * Documented here.',
    '   */',
    'export const undocumented = (): number => 2',
    '',
    '/** Another way. */',
    'export function overloaded(value: number): string',
    'export function overloaded(value: number | string): string {',
    '  return String(value)',
    '}',
    '',
  ].join('\n'),
  'drift/src/isomorphic-types.spec.ts': '',

  'trio/project.json': project({ isomorphic: [{ browser: './browser', node: './node', webWorker: './worker' }] }),
  'trio/package.json': manifest('./browser', './node', './worker'),
  'trio/src/browser/index.ts': '/** Goes in the browser. */\nexport const go = (): number => 1\n\nexport const quiet = (): number => 1\n',
  'trio/src/node/index.ts': '/** Goes. */\nexport const go = (): number => 2\n\n/** Quiet here. */\nexport const quiet = (): number => 2\n',
  'trio/src/worker/index.ts':
    '/** Goes. */\nexport const go = (): number => 3\n\n/** Quiet there. */\nexport const quiet = (): number => 3\n',
  'trio/src/isomorphic-types.spec.ts': '',

  'ext/project.json': project({ isomorphic: GROUP }),
  'ext/package.json': manifest('./browser', './node'),
  'ext/src/browser/index.ts': "export type { Shape } from '@scope/pkg/browser'\nexport { make } from '@scope/pkg/browser'\n",
  'ext/src/node/index.ts': "export type { Shape } from '@scope/pkg/node'\nexport { make } from '@scope/pkg/node'\n",

  'missing/project.json': project({ isomorphic: GROUP }),
  'missing/package.json': manifest('./browser', './node', './browser/extra', './browser/x', './node/x', './x'),
  'missing/src/browser/index.ts': 'export const a = 1\n',
  'missing/src/node/index.ts': 'export const a = 1\n',

  'opaque/project.json': project({ isomorphic: GROUP }),
  'opaque/package.json': stringify({ name: 'x', exports: { './browser': { types: './x.d.ts' }, './node': { types: './y.d.ts' } } }),
  'opaque/src/isomorphic-types.spec.ts': '',

  'decl/project.json': project(),
  'decl/package.json': manifest('./browser', './node', './v2/node', './worker/x'),

  'unexported/project.json': project({ isomorphic: GROUP }),
  'unexported/package.json': stringify({ name: 'x' }),

  'plain/project.json': project(),
  'plain/package.json': manifest('./browser'),
  'plain/src/browser/index.ts': 'export const a = 1\n',
  'plain/src/isomorphic-types.spec.ts': '',

  'internal/project.json': project({ isomorphic: GROUP }, false),
  'internal/package.json': manifest('./browser'),
  'internal/src/browser/index.ts': 'export const a = 1\n',
}

/** The disposable workspace. */
export interface IsomorphicWorkspace {
  /** The workspace's root. */
  readonly root: string
  /**
   * The absolute path of a file of the workspace.
   *
   * @param path - The file's workspace-relative path
   * @returns Its absolute path
   */
  readonly file: (path: string) => string
  /** The workspace's files and their texts, by workspace-relative path. */
  readonly texts: Readonly<Record<string, string>>
  /** Removes the workspace. */
  readonly remove: () => void
}

/**
 * Writes the workspace into the temporary directory.
 *
 * @returns Its root, its files' texts, and how to remove it
 */
export function createIsomorphicWorkspace(): IsomorphicWorkspace {
  const directory = createTempDir({ prefix: 'lint-isomorphic-', tree: FILES })
  return {
    root: directory.path,
    file: (path) => join(directory.path, ...path.split(posix.sep)),
    texts: FILES,
    remove: () => directory.remove(),
  }
}

/**
 * The files of a library that no workspace holds, so its messages name paths below the library
 * itself: its Node.js entry lacks a name and documents another differently, and its Node.js
 * `blank` entry exports nothing.
 */
const LONE_FILES: Readonly<Record<string, string>> = {
  'lone/project.json': project({ isomorphic: GROUP }),
  'lone/package.json': manifest('./browser', './node', './browser/blank', './node/blank'),
  'lone/src/browser/index.ts': `/** Says hello. */
export const hello = (): string => 'browser'

/** Leaves. */
export const bye = 1
`,
  'lone/src/node/index.ts': `/** Greets. */
export const hello = (): string => 'node'

const other = 1
export { other as 'other-name' }
`,
  'lone/src/browser/blank/index.ts': '/** One. */\nexport const one = 1\n',
  'lone/src/node/blank/index.ts': '',
}

/**
 * Writes the library no workspace holds into the temporary directory.
 *
 * @returns The library's directory, as a workspace of one
 */
export function createLoneLibrary(): IsomorphicWorkspace {
  const directory = createTempDir({ prefix: 'lint-isomorphic-lone-', tree: LONE_FILES })
  return {
    root: directory.path,
    file: (path) => join(directory.path, ...path.split(posix.sep)),
    texts: LONE_FILES,
    remove: () => directory.remove(),
  }
}
