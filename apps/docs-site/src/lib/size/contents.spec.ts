import type { ContentNode } from './contents'
import { describe, expect, it } from 'vitest'
import { REPORT, file } from './__test-utils__/report'
import { categoryOf, contentsTree, pathTo } from './contents'

/** The fixture's hierarchy. */
const ROOT = contentsTree(REPORT)

/**
 * A node of the fixture's hierarchy.
 *
 * @param id - Its place
 * @returns What the hierarchy holds there, a file or what holds files
 */
function nodeAt(id: string): ContentNode {
  return pathTo(ROOT, id).at(-1) as ContentNode
}

describe('categoryOf', () => {
  it.each([
    ['own', 'own'],
    ['shared', 'own'],
    ['workspace', 'vendored'],
    ['npm', 'vendored'],
    ['types', 'types'],
    ['docs', 'other'],
    ['binary', 'other'],
    ['manifest', 'other'],
  ])('puts a file of role %s in %s', (role, category) => {
    expect(categoryOf({ role })).toBe(category)
  })
})

describe('contentsTree', () => {
  it("holds each category the tarball has a file of, in the page's order", () => {
    expect(ROOT.children.map((node) => [node.label, node.files, node.sizes[0]])).toEqual([
      ['Package code', 6, 5120],
      ['Vendored', 2, 1200],
      ['Declarations', 2, 100],
      ['Other', 3, 420],
    ])
  })

  it('adds up to the whole tarball at the root', () => {
    expect(ROOT).toEqual(
      expect.objectContaining({ id: '', label: '@hyperfrontend/forge', category: null, files: 13, sizes: [6840, 3570, 1935] })
    )
  })

  it('leaves out a category the tarball has no file of', () => {
    expect(
      contentsTree({ ...REPORT, files: [file('index.mjs', 'own', 10), file('README.md', 'docs', 5)] }).children.map((node) => node.id)
    ).toEqual(['own', 'other'])
  })

  it('lists vendored code by package', () => {
    expect(nodeAt('vendored').children.map((node) => [node.label, node.sizes[0]])).toEqual([
      ['@hyperfrontend/server', 800],
      ['rollup', 400],
    ])
  })

  it('places a vendored file by its path inside its package', () => {
    expect(pathTo(ROOT, 'vendored/@hyperfrontend/server/store/index.mjs').map((node) => node.label)).toEqual([
      'Vendored',
      '@hyperfrontend/server',
      'store',
      'index.mjs',
    ])
  })

  it('lists a level largest first, and draws a folder that holds one folder as one step', () => {
    expect(nodeAt('own').children.map((node) => node.label)).toEqual(['service', 'index.cjs', 'index.mjs', '_shared/memo', 'bundle'])
  })

  it('folds a chain of folders that each hold one folder into one', () => {
    expect(nodeAt('types').children.map((node) => [node.id, node.label])).toEqual([
      ['types/_dependencies/@hyperfrontend/server', '_dependencies/@hyperfrontend/server'],
      ['types/index.d.ts', 'index.d.ts'],
    ])
  })

  it('lists two nodes of one size by name', () => {
    const tree = contentsTree({ ...REPORT, files: [file('b.mjs', 'own', 10), file('a.mjs', 'own', 10)] })
    expect(tree.children[0]?.children.map((node) => node.label)).toEqual(['a.mjs', 'b.mjs'])
  })

  it('holds the file at a leaf', () => {
    expect(nodeAt('own/index.mjs')).toEqual({
      id: 'own/index.mjs',
      label: 'index.mjs',
      category: 'own',
      sizes: [1000, 500, 250],
      files: 1,
      children: [],
      file: REPORT.files[0],
    })
  })

  it('sums a folder from its files', () => {
    expect(nodeAt('own/bundle')).toEqual(expect.objectContaining({ files: 2, sizes: [420, 210, 105], file: null }))
  })
})

describe('pathTo', () => {
  it('leads from below the root down to a node', () => {
    expect(pathTo(ROOT, 'own/_shared/memo/index.mjs').map((node) => node.id)).toEqual([
      'own',
      'own/_shared/memo',
      'own/_shared/memo/index.mjs',
    ])
  })

  it('is empty for the root', () => {
    expect(pathTo(ROOT, '')).toEqual([])
  })

  it('is empty for a place the tree does not hold', () => {
    expect(pathTo(ROOT, 'own/index.mjs.map')).toEqual([])
  })
})
