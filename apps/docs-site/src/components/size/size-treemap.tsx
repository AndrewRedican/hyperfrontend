'use client'

import type { ContentNode } from '@/lib/size/contents'
import type { Tile, TileMove } from '@/lib/size/treemap'
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react'
import { formatShare, formatSize } from '@/lib/size/format'
import { moveTile, treemap } from '@/lib/size/treemap'
import { useEffect, useMemo, useRef, useState } from 'react'
import { max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** How the map is measured out, in pixels. */
const LAYOUT = { header: 24, inset: 3, room: 30, least: 3 } as const

/** The keys that move between tiles. */
const MOVES: readonly string[] = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']

/** The width below which the map is drawn for a phone: shorter, so the page below it stays in reach. */
const NARROW = 520

/** Where the pointer is over the map, and the tile under it. */
interface Hover {
  /** The index of the tile under the pointer */
  index: number
  /** The pointer's offset from the map's left edge */
  x: number
  /** The pointer's offset from the map's top edge */
  y: number
}

/** Props for {@link SizeTreemap}. */
export interface SizeTreemapProps {
  /** The node in view, whose nodes fill the map */
  focus: ContentNode
  /** Which of a node's three figures sizes it */
  metric: 0 | 1 | 2
  /** The whole tarball's figure, which every share is of */
  whole: number
  /** The id of the selected file, or null */
  selected: string | null
  /** Called with a folder to bring into view, or a file to select */
  onPick: (node: ContentNode) => void
  /** Called to step back out to the node above */
  onBack: () => void
}

/**
 * What a tile is labelled: its node's name, a folder's ending in a slash the way a path writes one. A vendored package's scope is left
 * to the readout, since every tile beside it shares it and a tile has little room.
 *
 * @param node - The tile's node
 * @returns The label
 */
function labelOf(node: ContentNode): string {
  const name = node.label.startsWith('@') && node.label.includes('/') ? node.label.slice(node.label.indexOf('/') + 1) : node.label
  return node.file === null ? `${name}/` : name
}

/**
 * What a tile is called to assistive technology.
 *
 * @param node - The tile's node
 * @param size - Its figure, as text
 * @param share - Its share of the tarball, as text
 * @returns The name
 */
function nameOf(node: ContentNode, size: string, share: string): string {
  return node.file === null
    ? `${node.label}, ${size}, ${share} of the package, ${filesOf(node)}. Open`
    : `${node.label}, ${size}, ${share} of the package`
}

/**
 * How many files a folder holds, in words.
 *
 * @param node - A folder's node
 * @returns The count, such as `12 files`
 */
function filesOf(node: ContentNode): string {
  return `${node.files} ${node.files === 1 ? 'file' : 'files'}`
}

/**
 * The contents of a tarball as a map: every tile's area is its share of the bytes in view.
 *
 * Two levels are drawn at once. A tile with room shows its own nodes inside
 * it under a header, so the shape of a folder is read before it is opened;
 * a press on a header or a folder brings it into view, and a press on a file
 * selects it. A tile's colour is the kind of bytes it holds, and a folder's
 * name ends in a slash, the way a path writes one.
 *
 * The map is one tab stop. The arrow keys move between tiles by where they
 * sit, Enter opens or selects the one in focus, and Escape steps back out.
 * Hovering reads a tile out beside the pointer; nothing is only there, since
 * the same rows are in the table the map is paired with.
 * @param props - See {@link SizeTreemapProps}.
 * @param props.focus - The node in view
 * @param props.metric - Which figure sizes a node
 * @param props.whole - The whole tarball's figure
 * @param props.selected - The id of the selected file
 * @param props.onPick - Called with a folder to open or a file to select
 * @param props.onBack - Called to step back out
 * @returns The map.
 */
export function SizeTreemap({ focus, metric, whole, selected, onPick, onBack }: SizeTreemapProps) {
  const frameRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [active, setActive] = useState(0)
  const [hover, setHover] = useState<Hover | null>(null)
  const refocus = useRef<string | null>(null)
  const drawn = useRef<ContentNode | null>(null)
  const height = width < NARROW ? 340 : 420
  const tiles = useMemo(() => (width === 0 ? [] : treemap(focus, metric, { width, height }, LAYOUT)), [focus, metric, width, height])

  useEffect(() => {
    const frame = frameRef.current
    if (frame === null) return
    const measure = (): void => setWidth(frame.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    // why: the tiles are redrawn by a resize too, which moves nothing; only a step to another node resets where the reader is
    if (drawn.current === focus || tiles.length === 0) return
    drawn.current = focus
    // why: a step taken from the keyboard keeps the keyboard in the map: stepping in lands on the first tile, stepping out on the folder left
    const target = refocus.current
    refocus.current = null
    const index =
      target === null
        ? 0
        : max(
            tiles.findIndex((tile) => tile.node.id === target),
            0
          )
    setActive(index)
    setHover(null)
    if (target !== null) frameRef.current?.querySelector<HTMLElement>(`[data-tile="${index}"]`)?.focus()
  }, [focus, tiles])

  const onKeyDown = (event: KeyboardEvent, index: number): void => {
    if (event.key === 'Escape' || event.key === 'Backspace') {
      event.preventDefault()
      // why: at the top there is nowhere to step back to, and nothing to bring the focus back from
      if (focus.id === '') return
      refocus.current = focus.id
      onBack()
      return
    }
    if (!MOVES.includes(event.key)) return
    event.preventDefault()
    const next = moveTile(tiles, index, event.key as TileMove, LAYOUT.header)
    setActive(next)
    frameRef.current?.querySelector<HTMLElement>(`[data-tile="${next}"]`)?.focus()
  }

  const onPointerMove = (event: PointerEvent, index: number): void => {
    const box = frameRef.current?.getBoundingClientRect()
    // why: a touch has no hover to read out, and its press already opens or selects
    if (box === undefined || event.pointerType === 'touch') return
    setHover({ index, x: event.clientX - box.left, y: event.clientY - box.top })
  }

  const hovered = hover === null ? undefined : tiles[hover.index]
  const current = tiles[active] === undefined ? 0 : active

  return (
    <div ref={frameRef} className="size-map" style={{ height }} role="group" aria-label={`${focus.label}, by size`}>
      {/* why: keyed by the node in view, so stepping in or out redraws the tiles as one new picture and they ease in together */}
      <div key={focus.id} className="size-map__tiles">
        {tiles.map((tile: Tile, index) => {
          const size = formatSize(tile.node.sizes[metric])
          const share = formatShare(tile.node.sizes[metric], whole)
          const folder = tile.node.file === null
          const box = { width: tile.width - 2, height: tile.height - 2 }
          // why: a label is drawn only where it fits whole enough to read; a smaller tile is read by hover, by focus, or in the table
          const labelled = tile.headed || (box.width >= 46 && box.height >= 20)
          const figured = tile.headed ? box.width >= 150 : box.width >= 64 && box.height >= 38
          return (
            <button
              key={tile.node.id}
              type="button"
              className="size-map__tile"
              data-tile={index}
              data-category={tile.node.category}
              data-depth={tile.depth}
              data-headed={tile.headed}
              data-folder={folder}
              data-selected={tile.node.id === selected}
              tabIndex={index === current ? 0 : -1}
              aria-label={nameOf(tile.node, size, share)}
              style={{ left: tile.x + 1, top: tile.y + 1, ...box } as CSSProperties}
              onClick={(event) => {
                // why: a click with no pointer behind it came from Enter or Space
                if (event.detail === 0 && folder) refocus.current = ''
                onPick(tile.node)
              }}
              onFocus={() => setActive(index)}
              onKeyDown={(event) => onKeyDown(event, index)}
              onPointerMove={(event) => onPointerMove(event, index)}
              onPointerLeave={() => setHover(null)}
            >
              {labelled ? (
                <span className="size-map__label">
                  <span className="size-map__name">{labelOf(tile.node)}</span>
                  {figured ? <span className="size-map__figure">{size}</span> : null}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>

      {hover !== null && hovered !== undefined ? (
        <div
          className="size-map__tip"
          role="presentation"
          style={{ left: max(8, min(hover.x + 14, width - 228)), top: hover.y > height - 96 ? hover.y - 84 : hover.y + 18 }}
        >
          <strong>{`${hovered.node.label}${hovered.node.file === null ? '/' : ''}`}</strong>
          <span>{`${formatSize(hovered.node.sizes[metric])} · ${formatShare(hovered.node.sizes[metric], whole)} of the package`}</span>
          {hovered.node.file === null ? <span>{`${filesOf(hovered.node)} · press to open`}</span> : null}
        </div>
      ) : null}
    </div>
  )
}
