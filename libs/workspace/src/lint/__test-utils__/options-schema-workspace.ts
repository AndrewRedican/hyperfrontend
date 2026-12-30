/* lint-disable workspace/lib-require-jsdoc-example */
/**
 * A disposable workspace for the options-schema rule: a package of executors and generators whose
 * modules declare their options with every kind of type and tag the conversion reads, beside
 * projects compiled with a `tsconfig.json` and with no configuration at all.
 *
 * @module lint/__test-utils__/options-schema-workspace
 */

import { execFileSync } from 'node:child_process'
import { join, posix } from 'node:path'
import { after } from 'node:test'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { entries, fromEntries, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createTempDir } from '@hyperfrontend/testing/fs'

/** The options of an executor exercising every type and tag the conversion reads. */
const EVERY = `/** A box of something. */
export interface Box<T> {
  /** The content. */
  value: T
}

/** A tree of names. */
export interface Tree {
  /** The name. */
  name: string
  /** The branches. */
  children?: Tree[]
}

export interface Plain {
  flag?: boolean
}

interface Callable {
  (): void
  /** What it is called. */
  label: string
}

export interface EveryOptions {
  strict: boolean
  /**
   * Wrapped over
   * two lines.
   *
   * - a list item
   *   continued
   * - another
   *
   * \`\`\`
   * code line
   * code line
   * \`\`\`
   * See {@link Tree} and {@link Tree | the tree}.
   */
  text: string
  /** @default { any: [1] } */
  anything?: unknown
  whatever?: any
  count?: number
  /** @default -1 */
  offset?: number
  /** @default true */
  flag?: boolean
  /** @default 'fast' */
  mode?: 'slow' | 'fast'
  /** @default 3 */
  level?: 3 | 1 | 2
  single?: 'only'
  seven?: 7
  yes?: true
  no?: false
  mixed?: 'auto' | true
  /** @default null */
  either?: string | string[] | null
  /** @default ["a", \`b\`] */
  names?: string[]
  template?: \`x-\${string}\`
  big?: bigint
  pair?: [string, number]
  solo?: ['only']
  /** @default { name: 'root', "children": [{ name: 'leaf' }] } */
  tree?: Tree
  list?: Tree[]
  boxed?: Box<string>
  counted?: Box<number>
  first?: Plain
  second?: Plain
  /** @default { key: 'value' } */
  dictionary?: Record<string, string>
  handlers?: { [key: string]: () => void }
  both?: { a: string } & { b?: number }
  /** @default {} */
  when?: Date
  run?: () => void
  runs?: Array<() => void>
  either_run?: (() => void) | ((value: string) => void)
  callable?: Callable
  $ref?: string
}

export default async function every(options: EveryOptions): Promise<{ success: boolean }> {
  return { success: options.text !== '' }
}
`

/** The options of an executor whose tags cannot be read. */
const FAULTY = `interface Pair {
  a: string
}

export interface FaultyOptions {
  /** @default nope */
  identifier?: string
  /** @default -'x' */
  negated?: string
  /** @default +1 */
  plus?: number
  /** @default [1, nope] */
  listed?: number[]
  /** @default { a } */
  shorthand?: Pair
  /** @default { [key]: 'x' } */
  computed?: Pair
  /** @default { a: nope } */
  valued?: Pair
  /** @default 1) // trailing */
  trailing?: number
  /** @default a) => (1 */
  arrow?: number
  /** @default 1; 2 */
  statements?: number
  /** @default 'x' */
  mistyped?: number
  /** @default 'other' */
  mode?: 'fast' | 'slow'
  /** @default [1] */
  strings?: string[]
  /** @default { b: 1 } */
  incomplete?: Pair
  /** @default { a: 'x', c: 1 } */
  extra?: Pair
  /** @positional 1 */
  positioned?: string
}

export default function faulty(options: FaultyOptions): boolean {
  return options.mode === 'fast'
}
`

/** The options of the executor the rule's specs compare schemas with. */
const SMALL = `interface SmallOptions {
  /**
   * Write the fixes.
   *
   * @default false
   */
  fix?: boolean
  /** The files linted. */
  files: string[]
}

const small = (options: SmallOptions): boolean => options.files.length > 0
export { small as default }
`

/** The options of a generator taking two positionals. */
const MAKE = `export interface MakeOptions {
  /**
   * The project made.
   *
   * @positional 1
   */
  name: string
  /**
   * Where it is made.
   *
   * @positional 2
   * @default 'libs'
   */
  directory?: string
}

export default function make(tree: unknown, options?: MakeOptions): void {
  void tree
  void options
}
`

/** The options of a generator whose positions leave gaps or clash. */
const GAP = `export interface GapOptions {
  /** @positional 2 */
  a?: string
  /** @positional 2 */
  b?: string
  /** @positional x */
  c?: string
  /** @positional 4 */
  d?: string
  nested?: {
    /** @positional 1 */
    e?: string
  }
}

export default function gap(tree: unknown, options: GapOptions): void {
  void tree
  void options
}
`

/** Whether a module implements an executor or a generator. */
type Contribution = 'executors' | 'generators'

/** The modules of the package by contribution and name: each one's file under `src/<contribution>/<name>/`, and its text. */
const MODULES: Readonly<Record<Contribution, Readonly<Record<string, readonly [string, string]>>>> = {
  executors: {
    every: ['index.ts', EVERY],
    faulty: ['index.ts', FAULTY],
    small: ['index.ts', SMALL],
    tagged: [
      'index.ts',
      'export default function tagged(options: {\n  /** @positional 1 */\n  name?: string\n}): void {\n  void options\n}\n',
    ],
    script: ['index.ts', 'const hidden = 1\nvoid hidden\n'],
    bare: ['index.ts', 'export default function bare(): boolean {\n  return true\n}\n'],
  },
  generators: {
    make: ['index.ts', MAKE],
    gap: ['index.ts', GAP],
    onearg: ['index.ts', 'export default function onearg(tree: unknown): void {\n  void tree\n}\n'],
    javascript: ['index.mjs', 'export default function javascript(tree, options) {\n  void tree\n  void options\n}\n'],
  },
}

/**
 * The manifest entries of one contribution, each naming its module, its schema and a description.
 *
 * @param contribution - `executors` or `generators`
 * @returns The manifest's entries, by name, the module written without its extension where it is TypeScript
 */
function entriesOf(contribution: Contribution): Record<string, Record<string, unknown>> {
  const moduleKey = contribution === 'executors' ? 'implementation' : 'factory'
  const listed: Record<string, Record<string, unknown>> = {}
  for (const [name, [file]] of entries(MODULES[contribution])) {
    const module = `./${posix.join(contribution, name, file.endsWith('.ts') ? 'index' : file)}`
    listed[name] = {
      [moduleKey]: module,
      schema: `./${posix.join(contribution, name, 'schema.json')}`,
      description: `The ${name} ${contribution.slice(0, -1)}.`,
    }
  }
  return listed
}

/** Each module of the package and the schema beside it, by path below the fixture's root. */
const MODULE_FILES: readonly (readonly [string, string])[] = (keys(MODULES) as Contribution[]).flatMap((contribution) =>
  entries(MODULES[contribution]).flatMap(([name, [file, text]]) => [
    [posix.join('tools/tooling/src', contribution, name, file), text] as const,
    [posix.join('tools/tooling/src', contribution, name, 'schema.json'), '{}\n'] as const,
  ])
)

/** The files of the fixture, by path below its root. */
const FILES: Readonly<Record<string, string>> = {
  'tsconfig.base.json': '{}',
  'hf.json': '{}',
  'tools/tooling/project.json': stringify({ name: 'tooling' }),
  'tools/tooling/package.json': stringify({ name: '@acme/tooling', executors: './executors.json', generators: './generators.json' }),
  'tools/tooling/tsconfig.lib.json': stringify({
    compilerOptions: { strict: true, target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler' },
  }),
  'tools/tooling/executors.json': stringify({
    executors: {
      ...entriesOf('executors'),
      again: { implementation: './executors/small/index', schema: './executors/small/schema.json' },
      missing: { implementation: './executors/missing/index', schema: './executors/missing/schema.json' },
      unnamed: { implementation: 3, schema: './executors/small/schema.json' },
      schemaless: { implementation: './executors/bare/index' },
    },
  }),
  'tools/tooling/generators.json': stringify({ generators: entriesOf('generators') }),
  ...fromEntries(MODULE_FILES),
  'tools/plain/project.json': stringify({ name: 'plain' }),
  'tools/plain/package.json': stringify({ name: '@acme/plain', executors: './executors.json' }),
  'tools/plain/tsconfig.json': stringify({ compilerOptions: { strict: true } }),
  'tools/plain/executors.json': stringify({ executors: { only: { implementation: './src/only', schema: './src/schema.json' } } }),
  'tools/plain/src/only.ts':
    'export default function only(options: {\n  /** The one option. */\n  only?: string\n}): void {\n  void options\n}\n',
  'tools/plain/src/schema.json': '{}\n',
  'tools/bare/project.json': stringify({ name: 'bare' }),
  'tools/bare/package.json': stringify({ name: '@acme/bare', generators: './generators.json' }),
  'tools/bare/src/loose.ts':
    'export default function loose(tree: unknown, options: { name?: string }): void {\n  void tree\n  void options\n}\n',
  'libs/lib/project.json': stringify({ name: 'lib' }),
  'libs/lib/package.json': stringify({ name: '@acme/lib' }),
  'libs/lib/schema.json': '{}\n',
  'stray/schema.json': '{}\n',
}

/** The fixture's directories. */
export interface OptionsSchemaWorkspace {
  /** The workspace root. */
  readonly root: string
  /** The package of executors and generators, compiled with its `tsconfig.lib.json`. */
  readonly tooling: string
  /** The project compiled with its `tsconfig.json`. */
  readonly plain: string
  /** The project with no TypeScript configuration, whose generators manifest is missing. */
  readonly bare: string
}

/**
 * Creates the workspace in a temporary directory, a git repository with nothing committed, which
 * is removed when the spec file, the suite or the test the call sits in ends.
 *
 * @returns Its directories
 */
export function createOptionsSchemaWorkspace(): OptionsSchemaWorkspace {
  const directory = createTempDir({ prefix: 'lint-options-schema-', tree: FILES })
  // why: a caller that keeps no handle on the directory still leaves nothing behind, since node:test runs the hook when the file, the suite or the test the call sits in ends
  after(() => directory.remove())
  const root = directory.path
  execFileSync('git', ['init', '-q'], { cwd: root })
  return { root, tooling: join(root, 'tools', 'tooling'), plain: join(root, 'tools', 'plain'), bare: join(root, 'tools', 'bare') }
}
