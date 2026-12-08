import { describe, expect, it } from '@hyperfrontend/testing'
import { reach, resolveRelative, specifiersOf } from './reach'

/** A package's JavaScript files by path. */
const FILES: Readonly<Record<string, string>> = {
  'index.mjs':
    "import './a.mjs'\nexport * from './b.mjs'\nexport { c } from './c'\nconst lazy = () => import('./lazy.mjs')\nimport('./' + name)\n",
  'a.mjs': "import 'external-package'\nexport const a = 1\n",
  'b.mjs': "export const b = require('./dir')\n",
  'c.js': 'export const c = 3\n',
  'dir/index.cjs': 'module.exports = 4\n',
  'lazy.mjs': 'export const lazy = 5\n',
  'index.cjs': "require('./a.cjs')\nrequire(dynamic)\n",
  'a.cjs': 'exports.a = 1\n',
  'bundle/index.iife.js': 'var X = 1\n',
  'never.mjs': 'export const never = 6\n',
}

/**
 * Reads a file of the sample package.
 *
 * @param path - A path inside the package.
 * @returns Its text, or null for a path it does not hold.
 */
function read(path: string): string | null {
  return FILES[path] ?? null
}

describe('specifiersOf', () => {
  it('collects the literal sources of imports, re-exports, import() and require()', () => {
    expect(specifiersOf(FILES['index.mjs'] as string)).toEqual({ literal: ['./a.mjs', './b.mjs', './c', './lazy.mjs'], unfollowed: 1 })
  })

  it('counts an import() or require() of anything but a literal', () => {
    expect(specifiersOf('require(a); import(b); require(`./c`)')).toEqual({ literal: [], unfollowed: 3 })
  })

  it('reads a file that does not parse as naming nothing', () => {
    expect(specifiersOf('import {')).toEqual({ literal: [], unfollowed: 0 })
  })

  it('reads a script that returns at its top level', () => {
    expect(specifiersOf("require('./a.cjs')\nreturn")).toEqual({ literal: ['./a.cjs'], unfollowed: 0 })
  })
})

describe('resolveRelative', () => {
  it('tries the extensions and directory indexes a resolver would', () => {
    expect([
      resolveRelative('index.mjs', './c', (path) => read(path) !== null),
      resolveRelative('b.mjs', './dir', (path) => read(path) !== null),
      resolveRelative('index.mjs', './none', (path) => read(path) !== null),
    ]).toEqual(['c.js', 'dir/index.cjs', null])
  })
})

describe('reach', () => {
  it('follows every literal relative specifier from the loaded conditions and the bundles', () => {
    const found = reach(
      [
        {
          subpath: '.',
          conditions: { types: './index.d.ts', import: './index.mjs', 'node/require': './index.cjs', worker: './never.mjs' },
        },
      ],
      ['bundle/index.iife.js'],
      read
    )
    expect({ loaded: [...found.loaded].sort(), unfollowed: found.unfollowed }).toEqual({
      loaded: ['a.cjs', 'a.mjs', 'b.mjs', 'bundle/index.iife.js', 'c.js', 'dir/index.cjs', 'index.cjs', 'index.mjs', 'lazy.mjs'],
      unfollowed: 2,
    })
  })
})
