import type { ContentNode } from './contents'
import { abs, max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { POSITIVE_INFINITY } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'

/**
 * The treemap's layout and its keyboard moves, kept apart from the drawing so
 * both are tested without a browser. The node in view fills the frame; its
 * nodes are tiles sized by their share of it, and a tile with room shows its
 * own nodes inside it under a header, so two levels are read at once.
 */

/** A rectangle of the drawing, in pixels. */
export interface Rect {
  /** Its left edge. */
  readonly x: number
  /** Its top edge. */
  readonly y: number
  /** Its width. */
  readonly width: number
  /** Its height. */
  readonly height: number
}

/** A rectangle an item was placed at. */
export interface Placed<Item> extends Rect {
  /** What the rectangle holds. */
  readonly item: Item
}

/** A tile of the treemap. */
export interface Tile extends Rect {
  /** What the tile holds. */
  readonly node: ContentNode
  /** 1 for a node of the node in view, 2 for a node inside one of those. */
  readonly depth: 1 | 2
  /** The index of the tile it is drawn inside, -1 at depth 1. */
  readonly parent: number
  /** Whether it is drawn as a header with its own nodes placed below it. */
  readonly headed: boolean
}

/** How the treemap is measured out. */
export interface TreemapOptions {
  /** The height of a tile's header, in pixels. */
  readonly header: number
  /** The space between a headed tile's edge and the tiles inside it, in pixels. */
  readonly inset: number
  /** The least width and height, in pixels, a tile needs inside it to show its own nodes. */
  readonly room: number
  /** The least width and height, in pixels, a tile is placed at; a smaller one is left to the table. */
  readonly least: number
}

/** A key that moves between the treemap's tiles. */
export type TileMove = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'

/**
 * The worst aspect ratio a row of areas takes when laid along a side.
 *
 * @param areas - The row's areas
 * @param side - The length of the side the row is laid along
 * @returns The largest ratio of any of its rectangles' long side to its short one
 */
function worst(areas: readonly number[], side: number): number {
  const sum = areas.reduce((total, area) => total + area, 0)
  return max((side * side * max(...areas)) / (sum * sum), (sum * sum) / (side * side * min(...areas)))
}

/**
 * Lays weighted items out in a rectangle as a squarified treemap: rows are filled along the rectangle's shorter side while that keeps
 * their tiles nearer to square, so tiles stay legible and comparable.
 *
 * @param items - The items, largest first
 * @param weight - An item's weight; an item of none is left out
 * @param frame - The rectangle to fill
 * @returns A rectangle for every item of some weight, in the items' order
 *
 * @example
 * ```typescript
 * squarify([6, 3, 1], (value) => value, { x: 0, y: 0, width: 100, height: 100 })
 * // => [{ item: 6, x: 0, y: 0, width: 60, height: 100 }, { item: 3, x: 60, y: 0, width: 40, height: 75 }, { item: 1, x: 60, y: 75, width: 40, height: 25 }]
 * ```
 */
export function squarify<Item>(items: readonly Item[], weight: (item: Item) => number, frame: Rect): Placed<Item>[] {
  const weighted = items.filter((item) => weight(item) > 0)
  const total = weighted.reduce((sum, item) => sum + weight(item), 0)
  if (total === 0 || frame.width <= 0 || frame.height <= 0) return []
  const scale = (frame.width * frame.height) / total
  const placed: Placed<Item>[] = []
  let { x, y, width, height } = frame
  let row: Item[] = []
  const areaOf = (item: Item): number => weight(item) * scale
  const flush = (): void => {
    const sum = row.reduce((area, item) => area + areaOf(item), 0)
    // why: a row runs along the shorter side, so it is a column in a wide rectangle and a band in a tall one
    const upright = width >= height
    const thickness = sum / (upright ? height : width)
    let offset = 0
    for (const item of row) {
      const length = areaOf(item) / thickness
      placed.push(
        upright
          ? { item, x, y: y + offset, width: thickness, height: length }
          : { item, x: x + offset, y, width: length, height: thickness }
      )
      offset += length
    }
    if (upright) [x, width] = [x + thickness, width - thickness]
    else [y, height] = [y + thickness, height - thickness]
    row = []
  }
  for (const item of weighted) {
    const side = min(width, height)
    const areas = row.map(areaOf)
    if (row.length > 0 && worst([...areas, areaOf(item)], side) > worst(areas, side)) flush()
    row.push(item)
  }
  flush()
  return placed
}

/**
 * Places the nodes of the node in view, and inside each tile with room its own nodes under a header.
 *
 * @param focus - The node in view
 * @param metric - Which of a node's three figures sizes it
 * @param frame - The drawing's width and height
 * @param options - See {@link TreemapOptions}.
 * @returns Every placed tile, each headed tile before the tiles inside it
 *
 * @example
 * ```typescript
 * treemap(root, 0, { width: 800, height: 420 }, { header: 22, inset: 3, room: 28, least: 2 }).filter((tile) => tile.depth === 1).length // => 4
 * ```
 */
export function treemap(focus: ContentNode, metric: 0 | 1 | 2, frame: Pick<Rect, 'width' | 'height'>, options: TreemapOptions): Tile[] {
  const tiles: Tile[] = []
  const visible = (rect: Rect): boolean => rect.width >= options.least && rect.height >= options.least
  // why: squarifying wants its items largest first, and a node's own order is by raw bytes, or a fixed one at the root
  const ranked = (nodes: readonly ContentNode[]): ContentNode[] =>
    [...nodes].sort((left, right) => right.sizes[metric] - left.sizes[metric])
  for (const outer of squarify(ranked(focus.children), (node) => node.sizes[metric], { x: 0, y: 0, ...frame })) {
    if (!visible(outer)) continue
    const inner: Rect = {
      x: outer.x + options.inset,
      y: outer.y + options.header,
      width: outer.width - options.inset * 2,
      height: outer.height - options.header - options.inset,
    }
    const headed = outer.item.children.length > 0 && inner.width >= options.room && inner.height >= options.room
    const { item, ...rect } = outer
    const index = tiles.push({ node: item, depth: 1, parent: -1, headed, ...rect }) - 1
    if (!headed) continue
    for (const { item: node, ...place } of squarify(ranked(item.children), (child) => child.sizes[metric], inner)) {
      if (visible(place)) tiles.push({ node, depth: 2, parent: index, headed: false, ...place })
    }
  }
  return tiles
}

/**
 * Where a tile is aimed at: the middle of its header for a headed tile, its own middle for any other.
 *
 * @param tile - A placed tile
 * @param header - The height of a header
 * @returns The point, as x and y
 */
function aimOf(tile: Tile, header: number): readonly [number, number] {
  return [tile.x + tile.width / 2, tile.headed ? tile.y + header / 2 : tile.y + tile.height / 2]
}

/**
 * The tile a key moves to: the nearest one that way, a tile straight ahead before one off to the side.
 *
 * @param tiles - The placed tiles
 * @param index - The tile the key is pressed on, one of the placed tiles
 * @param move - The key
 * @param header - The height of a header
 * @returns The index of the tile moved to, or the same index where there is none that way
 */
export function moveTile(tiles: readonly Tile[], index: number, move: TileMove, header: number): number {
  const [fromX, fromY] = aimOf(tiles[index] as Tile, header)
  const horizontal = move === 'ArrowLeft' || move === 'ArrowRight'
  const forward = move === 'ArrowRight' || move === 'ArrowDown'
  let best = index
  let bestCost = POSITIVE_INFINITY
  tiles.forEach((tile, at) => {
    const [x, y] = aimOf(tile, header)
    const along = (horizontal ? x - fromX : y - fromY) * (forward ? 1 : -1)
    if (at === index || along <= 0) return
    // magic: a step off the line of travel costs twice a step along it, so the move reads as straight
    const cost = along + 2 * abs(horizontal ? y - fromY : x - fromX)
    if (cost < bestCost) [best, bestCost] = [at, cost]
  })
  return best
}
