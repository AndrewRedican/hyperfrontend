import { createRequire } from 'node:module'
import { basename, join, resolve } from 'node:path'
import { after } from 'node:test'
import { pathToFileURL } from 'node:url'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { createTempDir } from '@hyperfrontend/testing/fs'
import {
  aliasesOfManifest,
  aliasTarget,
  completeRelative,
  formatOf,
  homeOf,
  inContinuousIntegration,
  installAliases,
  installForProcess,
  installFrom,
  installOverrides,
  isWorkspaceSource,
  readOverrides,
  readSources,
  resolveLinked,
  resolveWorkspace,
  workspaceRootFrom,
} from './index.ts'

const THIS_FILE = resolve(import.meta.dirname, 'index.spec.ts')
const ROOT = resolve(import.meta.dirname, '..', '..', '..', '..')
const SOURCES = readSources(ROOT)

/** A second workspace: an alias, a module importing a sibling without its extension, and nothing else. */
const other = createTempDir({
  prefix: 'hooks-other-',
  tree: {
    'hf.json': '{}',
    'tsconfig.base.json': '{ "compilerOptions": { "paths": { "@other/tool": ["tools/tool/src/index.ts"] } } }',
    'tools/tool/src/index.ts': "export { value } from './value'\n",
    'tools/tool/src/value.ts': 'export const value: number = 7\n',
    'nested/deep/keep.txt': '',
  },
})

/** A directory with no workspace above it, and a workspace with no base tsconfig. */
const bare = createTempDir({ prefix: 'hooks-bare-', tree: { 'plain/keep.txt': '', 'workspace/hf.json': '{}' } })

/** The aliases of the repository checked out beside the workspaces of these cases. */
const ACME_ALIASES = {
  '@acme/data': ['libs/data/src/index.ts'],
  '@acme/data/*': ['libs/data/src/*'],
  '@acme/data/csv/*': ['libs/data/src/csv/*.ts'],
  '@acme/text': ['libs/text/src/index'],
}

/** A repository checked out beside a workspace: two packages its base configuration aliases, and one it does not. */
const acme = createTempDir({
  prefix: 'hooks-acme-',
  tree: {
    'hf.json': '{}',
    'tsconfig.base.json': stringify({ compilerOptions: { paths: ACME_ALIASES } }),
    'libs/data/package.json': '{ "name": "@acme/data" }',
    'libs/data/src/index.ts':
      "import { shout } from '@acme/text'\nimport { mark } from './mark'\nexport const origin: string = shout(mark('source'))\n",
    'libs/data/src/mark.ts': 'export const mark = (text: string): string => `${text}!`\n',
    'libs/data/src/rows.ts': "export const rows: string = 'rows'\n",
    'libs/data/src/csv/read.ts': "export const read: string = 'read'\n",
    'libs/text/package.json': '{ "name": "@acme/text" }',
    'libs/text/src/index.ts': 'export const shout = (text: string): string => text.toUpperCase()\n',
    'libs/plain/package.json':
      '{ "name": "@acme/plain", "exports": { ".": "./src/index.js", "./deep/*": "./src/deep/*.js", "./none": null } }',
    'libs/plain/src/index.ts': "export const plain: string = 'plain'\n",
    'libs/plain/src/deep/one.ts': 'export const one: number = 1\n',
    'libs/list/package.json': '[]',
  },
})

/** A package that stands alone, with no workspace above it. */
const alone = createTempDir({
  prefix: 'hooks-alone-',
  tree: { 'package.json': '{ "name": "alone", "main": "./lib/main.js" }', 'lib/main.ts': "export const alone: string = 'alone'\n" },
})

/** The workspaces written for these cases, removed with the rest. */
const products: { remove(): void }[] = []

/**
 * A workspace whose clone keeps a local file.
 *
 * @param local - What the local file holds: a value written as JSON, or the text itself
 * @returns The workspace root, absolute
 */
function product(local: unknown): string {
  const workspace = createTempDir({
    prefix: 'hooks-product-',
    tree: {
      'hf.json': '{}',
      'hf.local.json': typeof local === 'string' ? local : stringify(local),
      'libs/own/package.json': '{ "name": "own" }',
    },
  })
  products.push(workspace)
  return workspace.path
}

/**
 * The lines a process install writes for a workspace.
 *
 * @param root - The workspace root, absolute
 * @param env - The environment of the process
 * @returns The lines, in order
 */
function notes(root: string, env: Record<string, string | undefined>): string[] {
  const lines: string[] = []
  installForProcess(root, env, (line) => void lines.push(line))
  return lines
}

after(() => {
  other.remove()
  bare.remove()
  acme.remove()
  alone.remove()
  for (const workspace of products) workspace.remove()
})

describe('workspaceRootFrom', () => {
  it('finds the nearest directory above that holds the workspace file', () => {
    expect(workspaceRootFrom(join(other.path, 'nested', 'deep'))).toBe(other.path)
  })

  it('answers null where no directory above holds one', () => {
    expect(workspaceRootFrom(join(bare.path, 'plain'))).toBeNull()
  })
})

describe('homeOf', () => {
  it('names the workspace a source module lives in', () => {
    expect(homeOf(import.meta.dirname)).toBe(ROOT)
  })

  it('names none for a module of an installed package, whatever workspace installed it', () => {
    expect(homeOf(join(ROOT, 'node_modules', '@hyperfrontend', 'workspace', 'hooks'))).toBeNull()
  })

  it('names none for a directory with no workspace above it', () => {
    expect(homeOf(join(bare.path, 'plain'))).toBeNull()
  })
})

describe('readSources', () => {
  it('reads the path aliases of the base tsconfig', () => {
    expect(readSources(other.path)).toEqual({ root: other.path, aliases: { '@other/tool': ['tools/tool/src/index.ts'] } })
  })

  it('reads no aliases from a workspace without a base tsconfig', () => {
    expect(readSources(join(bare.path, 'workspace'))).toEqual({ root: join(bare.path, 'workspace'), aliases: {} })
  })
})

describe('aliasTarget', () => {
  it('maps an alias to its source file', () => {
    expect(aliasTarget(SOURCES, '@hyperfrontend/testing')).toBe(join(ROOT, 'libs', 'testing', 'src', 'index.ts'))
  })

  it('answers null for a name that is no alias', () => {
    expect(aliasTarget(SOURCES, 'node:fs')).toBeNull()
  })
})

describe('isWorkspaceSource', () => {
  it('accepts a TypeScript file inside the workspace', () => {
    expect(isWorkspaceSource(ROOT, THIS_FILE)).toBe(true)
  })

  it('rejects a file under node_modules', () => {
    expect(isWorkspaceSource(ROOT, join(ROOT, 'node_modules', 'x', 'index.ts'))).toBe(false)
  })

  it('rejects a JavaScript file', () => {
    expect(isWorkspaceSource(ROOT, join(ROOT, 'tools', 'scripts', 'cz.mjs'))).toBe(false)
  })

  it('rejects a file of another workspace', () => {
    expect(isWorkspaceSource(ROOT, join(other.path, 'tools', 'tool', 'src', 'index.ts'))).toBe(false)
  })
})

describe('completeRelative', () => {
  it('ignores a bare specifier', () => {
    expect(completeRelative('node:path', THIS_FILE)).toBeNull()
  })

  it('leaves a specifier that names a file as written', () => {
    expect(completeRelative('./index.ts', THIS_FILE)).toBeNull()
  })

  it('appends .ts to a sibling module', () => {
    expect(completeRelative('./index.spec', THIS_FILE)).toBe(THIS_FILE)
  })

  it('completes a directory to its index.ts', () => {
    expect(completeRelative('../../../../libs/testing/src', THIS_FILE)).toBe(join(ROOT, 'libs', 'testing', 'src', 'index.ts'))
  })

  it('answers null when nothing completes', () => {
    expect(completeRelative('./no-such-module', THIS_FILE)).toBeNull()
  })
})

describe('resolveWorkspace', () => {
  it('answers an alias with its file URL', () => {
    expect(resolveWorkspace(SOURCES, '@hyperfrontend/testing', undefined)).toBe(
      pathToFileURL(join(ROOT, 'libs', 'testing', 'src', 'index.ts')).href
    )
  })

  it('answers null without a parent', () => {
    expect(resolveWorkspace(SOURCES, './index.spec', undefined)).toBeNull()
  })

  it('answers null for a parent that is no file', () => {
    expect(resolveWorkspace(SOURCES, './index.spec', 'node:internal')).toBeNull()
  })

  it('answers null for a parent outside the workspace sources', () => {
    expect(resolveWorkspace(SOURCES, './index.spec', pathToFileURL(join(ROOT, 'node_modules', 'x', 'index.ts')).href)).toBeNull()
  })

  it('completes a relative import from a workspace source', () => {
    expect(resolveWorkspace(SOURCES, './index.spec', pathToFileURL(THIS_FILE).href)).toBe(pathToFileURL(THIS_FILE).href)
  })

  it('answers null for a relative import that completes to nothing', () => {
    expect(resolveWorkspace(SOURCES, './no-such-module', pathToFileURL(THIS_FILE).href)).toBeNull()
  })
})

describe('formatOf', () => {
  it('declares a workspace source a TypeScript module', () => {
    expect(formatOf(ROOT, pathToFileURL(THIS_FILE).href)).toBe('module-typescript')
  })

  it('leaves a built-in module without a format', () => {
    expect(formatOf(ROOT, 'node:path')).toBeNull()
  })

  it('leaves a file outside the workspace sources without a format', () => {
    expect(formatOf(ROOT, pathToFileURL(join(ROOT, 'node_modules', 'x', 'index.js')).href)).toBeNull()
  })
})

describe('the installed hooks', () => {
  it('load a source of the workspace these sources live in, installed when the module was imported', async () => {
    const module = (await import('../runner/refusal.ts')) as { refusal: unknown }
    expect(typeof module.refusal).toBe('function')
  })

  it('resolve an alias of that workspace', () => {
    expect(import.meta.resolve('@hyperfrontend/testing')).toBe(pathToFileURL(join(ROOT, 'libs', 'testing', 'src', 'index.ts')).href)
  })

  it('leave a built-in module to Node', () => {
    expect(import.meta.resolve('node:path')).toBe('node:path')
  })

  it('leave the loading of an installed package to Node', () => {
    const manifest = createRequire(import.meta.url)(join(ROOT, 'node_modules', 'typescript', 'package.json')) as { name: string }
    expect(manifest.name).toBe('typescript')
  })

  it('resolve an alias of a second workspace once it is installed, and complete its relative imports', async () => {
    installFrom(join(other.path, 'nested'))
    installAliases(other.path)
    const module = (await import(import.meta.resolve('@other/tool'))) as { value: number }
    expect(module.value).toBe(7)
  })

  it('install nothing from a directory with no workspace above it', () => {
    installFrom(join(bare.path, 'plain'))
    expect(() => import.meta.resolve('@other/absent')).toThrow()
  })
})

describe('inContinuousIntegration', () => {
  it.each([undefined, '', '0', 'false'])('answers false for CI set to %s', (value) => {
    expect(inContinuousIntegration({ CI: value })).toBe(false)
  })

  it('answers true for any other value', () => {
    expect(inContinuousIntegration({ CI: 'true' })).toBe(true)
  })
})

describe('aliasesOfManifest', () => {
  it('maps each entry of an export map to the sources behind the file it names', () => {
    expect(
      aliasesOfManifest('@acme/data', 'libs/data', { exports: { '.': './src/index.js', './csv': { import: './src/csv/index.mjs' } } })
    ).toEqual({
      '@acme/data': ['libs/data/src/index.ts', 'libs/data/src/index.tsx', 'libs/data/src/index.js'],
      '@acme/data/csv': ['libs/data/src/csv/index.mts', 'libs/data/src/csv/index.mjs'],
    })
  })

  it('reads the file of an entry from a condition it does not prefer, however deep', () => {
    expect(aliasesOfManifest('pkg', '', { exports: { '.': { node: { types: './out/index.d.ts' } } } })).toEqual({
      pkg: ['out/index.ts', 'out/index.d.ts'],
    })
  })

  it('reads the first file of an entry that lists several', () => {
    expect(aliasesOfManifest('pkg', '', { exports: { '.': [7, './a.cjs'] } })).toEqual({ pkg: ['a.cts', 'a.cjs'] })
  })

  it('leaves out an entry that names no file', () => {
    expect(aliasesOfManifest('pkg', '', { exports: { '.': './index.ts', './closed': null, './empty': { import: null } } })).toEqual({
      pkg: ['index.ts'],
    })
  })

  it.each([
    ['an export map that is one file', { exports: './main.js' }, ['main.ts', 'main.tsx', 'main.js']],
    ['an export map that is conditions alone', { exports: { default: './main.js' } }, ['main.ts', 'main.tsx', 'main.js']],
    ['its declarations, without a map', { types: './types.d.ts', module: './m.mjs', main: './c.cjs' }, ['types.ts', 'types.d.ts']],
    ['its module entry, without declarations', { module: './m.mjs', main: './c.cjs' }, ['m.mts', 'm.mjs']],
    ['its main entry, without a module entry', { main: './c.cjs' }, ['c.cts', 'c.cjs']],
    ['index.js, where the manifest names nothing', {}, ['index.ts', 'index.tsx', 'index.js']],
  ])('reads the entry of the package from %s', (_, manifest, sources) => {
    expect(aliasesOfManifest('pkg', '', manifest)).toEqual({ pkg: sources })
  })
})

describe('readOverrides', () => {
  it('reads nothing from a workspace whose clone keeps no local file', () => {
    expect(readOverrides(other.path, {})).toEqual({ linked: [], problems: [], ignored: false })
  })

  it('leaves the local file unread in continuous integration', () => {
    expect(readOverrides(product('not json'), { CI: 'true' })).toEqual({ linked: [], problems: [], ignored: true })
  })

  it('reads no overrides from a local file that declares none', () => {
    expect(readOverrides(product({}), {})).toEqual({ linked: [], problems: [], ignored: false })
  })

  it('links a package to the workspace above its directory, with the aliases of that workspace', () => {
    expect(readOverrides(product({ sourceOverrides: { '@acme/data': join(acme.path, 'libs', 'data') } }), {}).linked).toEqual([
      { root: acme.path, packages: ['@acme/data'], aliases: ACME_ALIASES },
    ])
  })

  it('gathers the packages of one root', () => {
    const local = { sourceOverrides: { '@acme/data': join(acme.path, 'libs', 'data'), '@acme/text': join(acme.path, 'libs', 'text') } }
    expect(readOverrides(product(local), {}).linked.map((linked) => linked.packages)).toEqual([['@acme/data', '@acme/text']])
  })

  it('keeps the packages of two roots apart', () => {
    const local = { sourceOverrides: { '@acme/data': join(acme.path, 'libs', 'data'), alone: alone.path } }
    expect(readOverrides(product(local), {}).linked.map((linked) => linked.root)).toEqual([acme.path, alone.path])
  })

  it('reads the aliases of a package its workspace does not alias from its manifest', () => {
    const [linked] = readOverrides(product({ sourceOverrides: { '@acme/plain': join(acme.path, 'libs', 'plain') } }), {}).linked
    expect(linked?.aliases['@acme/plain/deep/*']).toEqual([
      'libs/plain/src/deep/*.ts',
      'libs/plain/src/deep/*.tsx',
      'libs/plain/src/deep/*.js',
    ])
  })

  it('links a package that stands alone to its own directory', () => {
    expect(readOverrides(product({ sourceOverrides: { alone: alone.path } }), {}).linked).toEqual([
      { root: alone.path, packages: ['alone'], aliases: { alone: ['lib/main.ts', 'lib/main.tsx', 'lib/main.js'] } },
    ])
  })

  it('reads a directory written relative to the workspace root, with either separator', () => {
    const root = product({ sourceOverrides: { own: '.\\libs\\..\\..\\' + basename(alone.path) } })
    expect(readOverrides(root, {}).problems).toEqual([`sourceOverrides names ${alone.path} for own, which holds another package`])
  })

  it.each([
    ['is no JSON', 'not json', 'the file must hold a JSON object'],
    ['holds a list', [], 'the file must hold a JSON object'],
    ['holds a text', '"text"', 'the file must hold a JSON object'],
    ['maps nothing', { sourceOverrides: 'text' }, 'sourceOverrides must map each package name to the directory of its sources'],
    ['lists its overrides', { sourceOverrides: [] }, 'sourceOverrides must map each package name to the directory of its sources'],
    ['names no directory for a package', { sourceOverrides: { pkg: '' } }, 'sourceOverrides names no directory for pkg'],
    ['names something that is no path', { sourceOverrides: { pkg: 7 } }, 'sourceOverrides names no directory for pkg'],
  ])('names the problem of a local file that %s', (_, local, problem) => {
    expect(readOverrides(product(local), {}).problems).toEqual([problem])
  })

  it('names a member the file does not know, beside the problems of its overrides', () => {
    expect(readOverrides(product({ sources: {}, sourceOverrides: { pkg: '' } }), {}).problems).toEqual([
      'the file has a member it does not know; it holds sourceOverrides alone',
      'sourceOverrides names no directory for pkg',
    ])
  })

  it.each([
    ['holds no manifest', () => join(acme.path, 'libs'), 'which holds no package.json that reads'],
    ['holds a manifest that is no object', () => join(acme.path, 'libs', 'list'), 'which holds no package.json that reads'],
    ['holds another package', () => join(acme.path, 'libs', 'text'), 'which holds another package'],
  ])('names the problem of a directory that %s', (_, directory, problem) => {
    expect(readOverrides(product({ sourceOverrides: { '@acme/data': directory() } }), {}).problems).toEqual([
      `sourceOverrides names ${directory()} for @acme/data, ${problem}`,
    ])
  })

  it('refuses a directory of the workspace itself', () => {
    const root = product({ sourceOverrides: { own: 'libs/own' } })
    expect(readOverrides(root, {}).problems).toEqual([
      `sourceOverrides names ${join(root, 'libs', 'own')} for own, a directory of this workspace`,
    ])
  })

  it('links nothing from a local file with a problem', () => {
    const local = { sourceOverrides: { '@acme/data': join(acme.path, 'libs', 'data'), pkg: '' } }
    expect(readOverrides(product(local), {}).linked).toEqual([])
  })
})

describe('resolveLinked', () => {
  const linked = { root: acme.path, packages: ['@acme/data', 'unscoped'], aliases: { ...ACME_ALIASES, unscoped: ['libs/absent.ts'] } }
  const outside = pathToFileURL(THIS_FILE).href
  const inside = pathToFileURL(join(acme.path, 'libs', 'data', 'src', 'index.ts')).href
  const url = (...segments: string[]): string => pathToFileURL(join(acme.path, ...segments)).href

  it('answers an overridden package from anywhere, by the alias of its name', () => {
    expect(resolveLinked(linked, '@acme/data', outside)).toBe(url('libs', 'data', 'src', 'index.ts'))
  })

  it('answers an overridden package where nothing imports it', () => {
    expect(resolveLinked(linked, '@acme/data', undefined)).toBe(url('libs', 'data', 'src', 'index.ts'))
  })

  it('answers an overridden package to a parent that is no file', () => {
    expect(resolveLinked(linked, '@acme/data', 'node:internal')).toBe(url('libs', 'data', 'src', 'index.ts'))
  })

  it('fills the wildcard of an alias, and completes the file it names', () => {
    expect(resolveLinked(linked, '@acme/data/rows', outside)).toBe(url('libs', 'data', 'src', 'rows.ts'))
  })

  it('prefers the alias with the longest text before its wildcard', () => {
    expect(resolveLinked(linked, '@acme/data/csv/read', outside)).toBe(url('libs', 'data', 'src', 'csv', 'read.ts'))
  })

  it('prefers that alias whichever is declared first', () => {
    const reversed = { ...linked, aliases: { '@acme/data/csv/*': ['libs/data/src/csv/*.ts'], '@acme/data/*': ['libs/data/src/*'] } }
    expect(resolveLinked(reversed, '@acme/data/csv/read', outside)).toBe(url('libs', 'data', 'src', 'csv', 'read.ts'))
  })

  it('answers null for an entry of an overridden package that no alias names', () => {
    expect(
      resolveLinked({ ...linked, aliases: { '@acme/data/*.js': ['x/*'], '@acme/data/long-enough/*': ['x/*'] } }, '@acme/data/rows', outside)
    ).toBeNull()
  })

  it('answers null for an alias whose file does not exist', () => {
    expect(resolveLinked(linked, 'unscoped', outside)).toBeNull()
  })

  it('leaves a package the clone does not override to the workspace, though the root aliases it', () => {
    expect(resolveLinked(linked, '@acme/text', outside)).toBeNull()
  })

  it('answers every alias of the root to a source inside it', () => {
    expect(resolveLinked(linked, '@acme/text', inside)).toBe(url('libs', 'text', 'src', 'index.ts'))
  })

  it('completes a relative import of a source inside the root', () => {
    expect(resolveLinked(linked, './mark', inside)).toBe(url('libs', 'data', 'src', 'mark.ts'))
  })

  it('answers null to a source inside the root for a name that is no alias', () => {
    expect(resolveLinked(linked, 'node:path', inside)).toBeNull()
  })
})

describe('installOverrides', () => {
  const root = product({ sourceOverrides: { '@acme/data': join(acme.path, 'libs', 'data') } })

  it('answers what the local file says', () => {
    expect(installOverrides(root, {}).linked.map((linked) => linked.packages)).toEqual([['@acme/data']])
  })

  it('resolves an overridden package to its sources, which load with their own aliases and relative imports', async () => {
    const module = (await import(import.meta.resolve('@acme/data'))) as { origin: string }
    expect(module.origin).toBe('SOURCE!')
  })

  it('answers the same for a workspace installed before', () => {
    expect(installOverrides(root, {}).problems).toEqual([])
  })

  it('leaves a package of the root that the clone does not override unresolved', () => {
    expect(() => import.meta.resolve('@acme/text')).toThrow()
  })
})

describe('installFrom', () => {
  it('installs the overrides of the workspace above the directory', async () => {
    // why: installFrom reads the process's own environment, and a pipeline sets CI, under which the local file is left unread by design
    jest.stubEnv('CI', undefined)
    try {
      installFrom(join(product({ sourceOverrides: { alone: alone.path } }), 'libs', 'own'))
    } finally {
      jest.restoreAllMocks()
    }
    const module = (await import(import.meta.resolve('alone'))) as { alone: string }
    expect(module.alone).toBe('alone')
  })
})

describe('installForProcess', () => {
  it('writes nothing for a directory with no workspace above it', () => {
    expect(notes(join(bare.path, 'plain'), {})).toEqual([])
  })

  it('lets a process without a workspace go on', () => {
    expect(installForProcess(join(bare.path, 'plain'), {}, () => undefined)).toBe(true)
  })

  it('lets a process go on whose clone overrides nothing', () => {
    expect(installForProcess(other.path, {}, () => undefined)).toBe(true)
  })

  it('names each problem of the local file', () => {
    expect(notes(product({ sourceOverrides: { pkg: '' } }), {})).toEqual(['hf.local.json: sourceOverrides names no directory for pkg'])
  })

  it('stops a process whose local file has a problem', () => {
    expect(installForProcess(product({ sourceOverrides: { pkg: '' } }), {}, () => undefined)).toBe(false)
  })

  it('says once that the local file is left unread in continuous integration', () => {
    const env: Record<string, string | undefined> = { CI: 'true' }
    expect([...notes(product({}), env), ...notes(product({}), env)]).toEqual([
      'hf.local.json: source overrides are ignored, because CI is set',
    ])
  })

  it('lets a process in continuous integration go on', () => {
    expect(installForProcess(product({}), { CI: '1' }, () => undefined)).toBe(true)
  })
})
