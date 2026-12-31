import type { MirroredEntry } from './isomorphic.ts'
import { join } from 'node:path'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createTempDir } from '@hyperfrontend/testing/fs'
import {
  isShared,
  isomorphicGroups,
  mirroredNames,
  namespaceOf,
  parentOf,
  parityText,
  parseGroups,
  restBelow,
  sharedSubpath,
  targetOf,
} from './isomorphic.ts'

// why: the groups are read from a library's manifests and its entry points' sources, so the cases read libraries of a disposable workspace.
const DIRECTORY = createTempDir({
  prefix: 'lint-isomorphic-shared-',
  tree: {
    'hf.json': '{}',
    'nested/project.json': stringify({ metadata: { isomorphic: [{ browser: './v3/browser', node: './v3/node' }] } }),
    'nested/package.json': stringify({
      exports: {
        './v3/browser/a-b': { import: './src/v3/browser/a-b/index.js' },
        './v3/node/a-b': { require: './src/v3/node/a-b/index.cjs' },
        './v3/browser/aB': { default: './src/v3/browser/ab.mjs' },
        './v3/node/aB': './src/v3/node/ab.ts',
        './v3/browser/2d': './lib/v3/browser/2d.js',
        './v3/node/2d': './lib/v3/node/2d.js',
        './v3/browser/gone': './src/v3/browser/gone.js',
        './v3/node/gone': './src/v3/node/gone.js',
        './v3/browser/pkg': 'pkg/browser.js',
        './v3/node/pkg': 'pkg/node.js',
      },
    }),
    'nested/src/v3/browser/a-b/index.ts': "export { type Shape as 'Shape', make as 'made' } from './impl'\nexport const own = 1\n",
    'nested/src/v3/browser/a-b/impl.ts': 'export interface Shape {\n  readonly a: number\n}\nexport const make = 1\n',
    'nested/src/v3/node/a-b/index.cts':
      "export { type Shape as 'Shape', make as 'made' } from '../../browser/a-b/impl'\nexport const own = 2\n",
    'nested/src/v3/browser/ab.mts': 'export const one = 1\n',
    'nested/src/v3/node/ab.ts': 'export const one = 2\n',
    'nested/lib/v3/browser/2d.ts': 'export const draw = 1\n',
    'nested/lib/v3/node/2d.ts': 'export const draw = 2\n',
    'neutral/project.json': stringify({ metadata: { isomorphic: [{ browser: './browser', node: './node' }] } }),
    'neutral/package.json': stringify({ exports: { './browser': './lib/browser.js', './node': './lib/node.js' } }),
    'neutral/lib/browser.ts': "export { shared } from './shared'\n",
    'neutral/lib/node.ts': "export { shared } from './shared'\n",
    'neutral/lib/shared.ts': 'export const shared = 1\n',
    'flat/project.json': stringify({ metadata: { isomorphic: [{ browser: './browser', node: './node' }] } }),
    'flat/package.json': stringify({ exports: './index.js' }),
  },
})

describe('parseGroups', () => {
  it.each([
    ['a value that is not an array', { browser: './browser' }],
    ['a group that is not an object', [1]],
    ['a group that is an array', [['./browser', './node']]],
    ['a group of one platform', [{ browser: './browser' }]],
    ['an unknown runtime', [{ deno: './deno', node: './node' }]],
    ['a root that is no export key', [{ browser: '.', node: './node' }]],
    ['roots that are not siblings', [{ browser: './browser', node: './v2/node' }]],
    ['a root given twice', [{ browser: './browser', node: './browser' }]],
  ])('leaves out %s', (_name, value) => {
    expect(parseGroups(value)).toEqual([])
  })

  it('reads a well-formed group in the order it names its platforms', () => {
    expect(parseGroups([{ node: './v3/node', browser: './v3/browser' }])).toEqual([
      [
        { runtime: 'node', root: './v3/node' },
        { runtime: 'browser', root: './v3/browser' },
      ],
    ])
  })
})

describe('export key places', () => {
  it('gives the parent of a nested key and the package root for a top-level one', () => {
    expect([parentOf('./v3/browser'), parentOf('./browser')]).toEqual(['./v3', '.'])
  })

  it('tells the place of a key below a root, and that a key is not below it', () => {
    expect([restBelow('./browser', './browser'), restBelow('./browser/a/b', './browser'), restBelow('./browserish', './browser')]).toEqual([
      '',
      '/a/b',
      null,
    ])
  })

  it('names the shared subpath beside nested and top-level roots', () => {
    expect([
      sharedSubpath('./v3/browser', ''),
      sharedSubpath('./v3/browser', '/a'),
      sharedSubpath('./browser', ''),
      sharedSubpath('./browser', '/a'),
    ]).toEqual(['./v3', './v3/a', '.', './a'])
  })

  it('reads a target through its conditions, and nothing from a target with no path', () => {
    expect([targetOf('./a.js'), targetOf({ default: './b.js' }), targetOf({ types: './c.d.ts' }), targetOf(null), targetOf(3)]).toEqual([
      './a.js',
      './b.js',
      null,
      null,
      null,
    ])
  })

  it('names namespaces in camel case, prefixed where a digit leads', () => {
    expect([namespaceOf('./browser/channel'), namespaceOf('./v3/node/a-b'), namespaceOf('./2d/browser')]).toEqual([
      'browserChannel',
      'v3NodeAB',
      '_2dBrowser',
    ])
  })
})

describe('isomorphicGroups', () => {
  const sources = (...paths: (string | null)[]): (string | null)[] =>
    paths.map((path) => (path === null ? null : join(DIRECTORY.path, 'nested/src/v3', path)))

  it('pairs the entries below nested roots, whatever their targets', () => {
    expect(
      isomorphicGroups(join(DIRECTORY.path, 'nested'))[0]?.entries.map(({ shared, mirrors }) => [
        shared,
        mirrors.map(({ source }) => source),
      ])
    ).toEqual([
      ['./v3/2d', [join(DIRECTORY.path, 'nested/lib/v3/browser/2d.ts'), join(DIRECTORY.path, 'nested/lib/v3/node/2d.ts')]],
      ['./v3/a-b', sources('browser/a-b/index.ts', 'node/a-b/index.cts')],
      ['./v3/aB', sources('browser/ab.mts', 'node/ab.ts')],
      ['./v3/gone', sources('browser/gone.ts', 'node/gone.ts')],
      ['./v3/pkg', sources(null, null)],
    ])
  })

  it('makes no entry of a manifest with no exports map', () => {
    expect(isomorphicGroups(join(DIRECTORY.path, 'flat'))[0]?.entries).toEqual([])
  })
})

describe('mirroredNames', () => {
  const entries = isomorphicGroups(join(DIRECTORY.path, 'nested'))[0]?.entries ?? []
  const entry = (shared: string): MirroredEntry => entries.find((candidate) => candidate.shared === shared) as MirroredEntry
  const summary = (shared: string): unknown[] =>
    mirroredNames(entry(shared)).map((name) => [name.name, name.platforms.map(({ typeOnly }) => typeOnly), isShared(name)])

  it('reads types and values exported under string names, and tells the shared from the separately declared', () => {
    expect(summary('./v3/a-b')).toEqual([
      ['Shape', [true, true], true],
      ['made', [false, false], true],
      ['own', [false, false], false],
    ])
  })

  it('reads nothing from entry points with no source or none on disk', () => {
    expect([summary('./v3/pkg'), summary('./v3/gone')]).toEqual([[], []])
  })

  it('holds that a name with no platform is not shared', () => {
    expect(isShared({ name: 'x', platforms: [] })).toBe(false)
  })
})

describe('parityText', () => {
  it('compares values declared per platform, importing sources inside and outside src under namespaces kept apart', () => {
    expect(
      parityText(join(DIRECTORY.path, 'nested'))
        ?.split(/\r?\n/)
        .filter((line) => line.startsWith('import') || line.startsWith('  Holds'))
    ).toEqual([
      "import type * as v3Browser2d from '../lib/v3/browser/2d'",
      "import type * as v3BrowserAB from './v3/browser/a-b/index'",
      "import type * as v3BrowserAB_ from './v3/browser/ab.mjs'",
      "import type * as v3Node2d from '../lib/v3/node/2d'",
      "import type * as v3NodeAB from './v3/node/a-b/index.cjs'",
      "import type * as v3NodeAB_ from './v3/node/ab'",
      '  Holds<Same<typeof v3Browser2d.draw, typeof v3Node2d.draw>>,',
      '  Holds<Same<typeof v3BrowserAB.own, typeof v3NodeAB.own>>,',
      '  Holds<Same<typeof v3BrowserAB_.one, typeof v3NodeAB_.one>>,',
    ])
  })

  it('proves nothing for entries whose values are all shared', () => {
    expect(parityText(join(DIRECTORY.path, 'neutral'))?.endsWith('export type Parity = []\n')).toBe(true)
  })

  it('writes nothing for a group with no mirrored entry', () => {
    expect(parityText(join(DIRECTORY.path, 'flat'))).toBeNull()
  })

  it('removes the disposable workspace', () => {
    DIRECTORY.remove()
    expect(DIRECTORY.path).toBeDefined()
  })
})
