import { describe, expect, it } from '@hyperfrontend/testing'
import { flattenExports, importTarget } from './exports'

describe('flattenExports', () => {
  it('reads a string as the root default', () => {
    expect(flattenExports('./index.js')).toEqual([{ subpath: '.', conditions: { default: './index.js' } }])
  })

  it('reads conditions without subpaths as the root', () => {
    expect(flattenExports({ import: './a.mjs', require: './a.cjs' })).toEqual([
      { subpath: '.', conditions: { import: './a.mjs', require: './a.cjs' } },
    ])
  })

  it('joins nested conditions by a slash in the order the manifest nests them, subpaths in its order', () => {
    expect(flattenExports({ './b': { node: { import: './b.mjs' }, default: './b.cjs' }, '.': './a.js' })).toEqual([
      { subpath: './b', conditions: { 'node/import': './b.mjs', default: './b.cjs' } },
      { subpath: '.', conditions: { default: './a.js' } },
    ])
  })

  it('takes the first string of an array and leaves out a null target', () => {
    expect(flattenExports({ '.': [{ import: './a.mjs' }, './a.js'], './gone': null, './x': [null, 7] })).toEqual([
      { subpath: '.', conditions: { default: './a.js' } },
      { subpath: './gone', conditions: {} },
      { subpath: './x', conditions: {} },
    ])
  })

  it('reads no exports as no entries', () => {
    expect([flattenExports(undefined), flattenExports(null)]).toEqual([[], []])
  })
})

describe('importTarget', () => {
  it('takes the first condition whose last segment is import', () => {
    expect(importTarget({ subpath: '.', conditions: { types: './a.d.ts', 'node/import': './n.mjs', import: './a.mjs' } })).toBe('./n.mjs')
  })

  it('answers null without one', () => {
    expect(importTarget({ subpath: '.', conditions: { require: './a.cjs' } })).toBeNull()
  })
})
