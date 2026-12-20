import type { ContentNode } from './contents'
import type { Rect, Tile, TreemapOptions } from './treemap'
import { describe, expect, it } from 'vitest'
import { REPORT } from './__test-utils__/report'
import { contentsTree, pathTo } from './contents'
import { moveTile, squarify, treemap } from './treemap'

/** The fixture's hierarchy. */
const ROOT = contentsTree(REPORT)

/** A drawing as the page measures one out. */
const OPTIONS: TreemapOptions = { header: 24, inset: 3, room: 30, least: 3 }

/** A frame with room for two levels. */
const FRAME = { width: 800, height: 420 }

/** A square of a hundred pixels. */
const SQUARE: Rect = { x: 0, y: 0, width: 100, height: 100 }

/**
 * A tile at a place, for a move between tiles.
 *
 * @param x - Its left edge
 * @param y - Its top edge
 * @param width - Its width
 * @param height - Its height
 * @param headed - Whether it is drawn as a header
 * @returns A tile of the first level drawn there
 */
function tile(x: number, y: number, width: number, height: number, headed = false): Tile {
  return { x, y, width, height, node: ROOT, depth: 1, parent: -1, headed }
}

/**
 * The share of the drawing a tile covers.
 *
 * @param tiles - The placed tiles
 * @param id - The place of the tile's node
 * @returns Its area over the frame's
 */
function areaShare(tiles: readonly Tile[], id: string): number {
  const found = tiles.find((candidate) => candidate.node.id === id) as Tile
  return (found.width * found.height) / (FRAME.width * FRAME.height)
}

describe('squarify', () => {
  it('fills rows along the shorter side while that keeps tiles nearer to square', () => {
    expect(squarify([6, 3, 1], (value) => value, SQUARE)).toEqual([
      { item: 6, x: 0, y: 0, width: 60, height: 100 },
      { item: 3, x: 60, y: 0, width: 40, height: 75 },
      { item: 1, x: 60, y: 75, width: 40, height: 25 },
    ])
  })

  it('keeps two items in one row where splitting them would stretch both', () => {
    expect(squarify([1, 1], (value) => value, { x: 0, y: 0, width: 200, height: 100 })).toEqual([
      { item: 1, x: 0, y: 0, width: 100, height: 100 },
      { item: 1, x: 100, y: 0, width: 100, height: 100 },
    ])
  })

  it('leaves out an item of no weight', () => {
    expect(squarify([4, 0], (value) => value, SQUARE)).toEqual([{ item: 4, ...SQUARE }])
  })

  it('places nothing where no item weighs anything', () => {
    expect(squarify([0, 0], (value) => value, SQUARE)).toEqual([])
  })

  it('places nothing in a frame without area', () => {
    expect(squarify([4, 2], (value) => value, { x: 0, y: 0, width: 0, height: 100 })).toEqual([])
  })

  it('gives every item an area in proportion to its weight', () => {
    expect(squarify([5, 3, 2], (value) => value, SQUARE).map((rect) => Math.round(rect.width * rect.height))).toEqual([5000, 3000, 2000])
  })
})

describe('treemap', () => {
  it('places the nodes of the node in view, largest first', () => {
    expect(
      treemap(ROOT, 0, FRAME, OPTIONS)
        .filter((placed) => placed.depth === 1)
        .map((placed) => placed.node.label)
    ).toEqual(['Package code', 'Vendored', 'Other', 'Declarations'])
  })

  it('sizes a tile by the chosen figure', () => {
    expect(areaShare(treemap(ROOT, 1, FRAME, OPTIONS), 'other')).toBeCloseTo(360 / 3570, 10)
  })

  it('draws a tile with room as a header over its own nodes', () => {
    expect(treemap(ROOT, 0, FRAME, OPTIONS)[0]).toEqual(
      expect.objectContaining({ node: ROOT.children[0], depth: 1, parent: -1, headed: true })
    )
  })

  it('keeps the tiles inside a headed tile below its header and within its edges', () => {
    const tiles = treemap(ROOT, 0, FRAME, OPTIONS)
    expect(
      tiles.filter((placed) => {
        const outer = tiles[placed.parent]
        if (outer === undefined) return false
        const inside =
          placed.x >= outer.x + OPTIONS.inset - 1e-6 &&
          placed.y >= outer.y + OPTIONS.header - 1e-6 &&
          placed.x + placed.width <= outer.x + outer.width - OPTIONS.inset + 1e-6 &&
          placed.y + placed.height <= outer.y + outer.height - OPTIONS.inset + 1e-6
        return !outer.headed || !inside
      })
    ).toEqual([])
  })

  it('places the nodes of each headed tile right after it', () => {
    const tiles = treemap(ROOT, 0, FRAME, OPTIONS)
    expect(
      tiles.filter(
        (placed, index) => placed.depth === 2 && placed.parent !== tiles.slice(0, index).findLastIndex((before) => before.depth === 1)
      )
    ).toEqual([])
  })

  it('shows one level where no tile has room for a header and a node below it', () => {
    expect(treemap(ROOT, 0, { width: 60, height: 40 }, OPTIONS).filter((placed) => placed.headed || placed.depth === 2)).toEqual([])
  })

  it('never draws a file as a header', () => {
    expect(
      treemap(pathTo(ROOT, 'own/bundle').at(-1) as ContentNode, 0, FRAME, OPTIONS).map((placed) => [placed.node.label, placed.headed])
    ).toEqual([
      ['index.iife.js', false],
      ['index.iife.min.js', false],
    ])
  })

  it('leaves a tile too small to place to the table', () => {
    expect(
      treemap(ROOT, 0, FRAME, { ...OPTIONS, least: 100 }).filter(
        (placed) => placed.width < 100 || placed.height < 100 || placed.node.id === 'types'
      )
    ).toEqual([])
  })
})

describe('moveTile', () => {
  /** A tile on the left, two stacked beside it, and one on the right. */
  const GRID = [tile(0, 0, 100, 100), tile(100, 0, 100, 60), tile(100, 60, 100, 40), tile(200, 0, 100, 100)]

  it.each([
    ['right to the nearer of two tiles', 0, 'ArrowRight', 1],
    ['down to the tile below', 1, 'ArrowDown', 2],
    ['up to the tile above', 2, 'ArrowUp', 1],
    ['left to the nearer of two tiles', 3, 'ArrowLeft', 1],
  ] as const)('moves %s', (_case, from, move, to) => {
    expect(moveTile(GRID, from, move, OPTIONS.header)).toBe(to)
  })

  it('stays where there is no tile that way', () => {
    expect(moveTile(GRID, 0, 'ArrowLeft', OPTIONS.header)).toBe(0)
  })

  it('moves to a tile straight ahead before a nearer one off to the side', () => {
    expect(moveTile([tile(0, 0, 100, 100), tile(100, 40, 100, 100), tile(170, 0, 100, 100)], 0, 'ArrowRight', OPTIONS.header)).toBe(2)
  })

  it('aims a headed tile by its header, so the tiles inside it are below', () => {
    expect(moveTile([tile(0, 0, 200, 200, true), tile(3, 24, 194, 60)], 0, 'ArrowDown', OPTIONS.header)).toBe(1)
  })
})
