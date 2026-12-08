import { describe, expect, it } from '@hyperfrontend/testing'
import { classify } from './classify'

describe('classify', () => {
  it.each([
    ['package.json', 'manifest', null, null],
    ['index.d.ts', 'types', null, null],
    ['_dependencies/@hyperfrontend/util/index.d.mts', 'types', null, null],
    ['index.d.ts.map', 'types', null, null],
    ['LICENSE.md', 'licences', null, null],
    ['THIRD_PARTY_LICENSES.txt', 'licences', null, null],
    ['README.md', 'docs', null, null],
    ['_dependencies/@hyperfrontend/util/index.mjs', 'workspace', '@hyperfrontend/util', 'esm'],
    ['_dependencies/@rollup/plugin/dist/index.cjs', 'npm', '@rollup/plugin', 'cjs'],
    ['_dependencies/rollup/dist/rollup.js', 'npm', 'rollup', 'script'],
    ['_shared/chunk.mjs', 'shared', null, 'esm'],
    ['bundle/index.iife.js', 'own', null, 'iife'],
    ['bundle/index.umd.min.js', 'own', null, 'umd'],
    ['cli/index.js', 'own', null, 'script'],
    ['styles.css', 'other', null, null],
    ['_dependencies/rollup/README.md', 'docs', null, null],
  ])('reads %s as %s', (path, role, owner, format) => {
    expect(classify(path, Buffer.from('text'))).toEqual(expect.objectContaining({ role, owner, format }))
  })

  it.each([
    ['ELF', [0x7f, 0x45, 0x4c, 0x46]],
    ['Mach-O', [0xcf, 0xfa, 0xed, 0xfe]],
    ['a universal Mach-O', [0xca, 0xfe, 0xba, 0xbe]],
    ['PE', [0x4d, 0x5a, 0x90, 0x00]],
  ])('reads a file whose first bytes are %s as an executable', (_, magic) => {
    expect(classify('bin/hf', Buffer.from(magic))).toEqual({ role: 'binary', owner: null, format: null, minified: false })
  })

  it('marks a .min.js file as minified', () => {
    expect([
      classify('bundle/index.iife.min.js', Buffer.from('')).minified,
      classify('bundle/index.iife.js', Buffer.from('')).minified,
    ]).toEqual([true, false])
  })
})
