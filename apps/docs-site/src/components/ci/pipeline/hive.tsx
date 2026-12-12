'use client'

import type { HiveCell, HiveExtent } from '@/lib/ci/hive'
import type { Hive, HiveNode } from '@/lib/ci/matrix'
import { ICON_NAMES } from '@/lib/ci/labels'
import { useId, useState } from 'react'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { hypot, max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { InlineIcon, iconPath } from '../node-icon'

/** How long the change takes to sweep the honeycomb, in milliseconds. */
export const SWEEP_MS = 3_600

/** How long after the one before it each project appears, in milliseconds. */
export const ENTER_STEP_MS = 14

/** How many links through the honeycomb read as lines; past it, they are drawn fainter until a project is pointed at. */
const CROWDED_LINKS = 8

/** The share of a cell's pitch its disc's radius takes. */
const DISC = 0.4

/** The side of a project's icon, as a share of its disc's radius. */
const ICON = 1.1

/** A point of a drawing. */
interface Point {
  /** Across */
  x: number
  /** Down */
  y: number
}

/** How a honeycomb is drawn in the room it has. */
export interface HiveGeometry {
  /** The distance between two neighbours, in pixels */
  pitch: number
  /** The drawing's width */
  width: number
  /** The drawing's height */
  height: number
  /** Whether the honeycomb runs down the page instead of across it */
  down: boolean
  /** How far along the honeycomb a cell's centre is, as a share of its length */
  share: (cell: HiveCell) => number
  /** The centre of a cell */
  at: (cell: HiveCell) => Point
}

/**
 * The geometry of a honeycomb in the room it has: across the page with its most core project on the left, or, where the page is
 * narrow, down it with that project on top.
 * @param extent - How far the cells reach
 * @param room - The width available
 * @param down - Whether it runs down the page
 * @param largest - The largest pitch
 * @param tallest - The tallest a honeycomb running across may be
 * @returns The pitch, the drawing's size, and where each cell is
 */
export function hiveGeometry(extent: HiveExtent, room: number, down: boolean, largest: number, tallest: number): HiveGeometry {
  const breadth = extent.most - extent.least + 1
  const pitch = max(6, min(largest, down ? room / breadth : min(room / (extent.along + 1), tallest / breadth)))
  const [length, side] = [(extent.along + 1) * pitch, breadth * pitch]
  const along = (cell: HiveCell): number => pitch / 2 + cell.along * pitch
  const across = (cell: HiveCell): number => pitch / 2 + (cell.across - extent.least) * pitch
  return {
    pitch,
    width: down ? side : length,
    height: down ? length : side,
    down,
    share: (cell) => along(cell) / length,
    at: (cell) => (down ? { x: across(cell), y: along(cell) } : { x: along(cell), y: across(cell) }),
  }
}

/**
 * How the change came to a project, in a few words.
 * @param node - The project
 * @param labels - The short label of every project
 * @returns `changed`, `reached through forge`, `in the run for another reason` or `not in this run`
 */
function reachWords(node: HiveNode, labels: ReadonlyMap<string, string>): string {
  if (node.reach === null) return 'not in this run'
  if (node.reach === 'changed') return 'changed'
  if (node.reach === 'carried') return 'in the run for another reason'
  return node.through === null ? 'reached by the change' : `reached through ${labels.get(node.through) ?? node.through}`
}

/** Props for {@link HiveDrawing}. */
export interface HiveDrawingProps {
  /** The run on the honeycomb */
  hive: Hive
  /** How it is drawn */
  geometry: HiveGeometry
  /** Which projects of the run are lit: none yet, the changed ones, or all of them */
  lit: 'none' | 'changed' | 'all'
  /** Whether the change is sweeping the honeycomb, lighting each project as it passes */
  sweeping: boolean
  /** Whether the changed projects ring, as they do when they are first lit */
  ringing: boolean
}

/**
 * The workspace as a honeycomb, the most core project at its tip and each project after it less depended on, with the run laid over
 * it: the projects that changed, the ones the change reached with a line from the project it came through, the ones in the run for
 * another reason, and, hollow, the ones the run left out. Pointing at a project, tapping it, or walking to it with the arrow keys
 * names it, says why it is in the run, and ties it to what it depends on and what depends on it.
 * @param props - See {@link HiveDrawingProps}.
 * @param props.hive
 * @param props.geometry
 * @param props.lit
 * @param props.sweeping
 * @param props.ringing
 * @returns The drawing
 */
export function HiveDrawing({ hive, geometry, lit, sweeping, ringing }: HiveDrawingProps) {
  const prefix = useId()
  const [hovered, setHovered] = useState<string | null>(null)
  const [pinned, setPinned] = useState<string | null>(null)
  const byName = createMap(hive.nodes.map((node) => [node.name, node] as const))
  const labels = createMap(hive.nodes.map((node) => [node.name, node.presentation.label] as const))
  const active = byName.get(pinned ?? hovered ?? '') ?? null
  const tied =
    active === null
      ? null
      : createSet([
          active.name,
          ...active.dependencies,
          ...hive.nodes.filter((node) => node.dependencies.includes(active.name)).map((node) => node.name),
        ])
  const radius = geometry.pitch * DISC
  const isLit = (node: HiveNode): boolean => node.reach !== null && (lit === 'all' || (lit === 'changed' && node.reach === 'changed'))
  const delayOf = (node: HiveNode): string => (sweeping && node.reach !== 'changed' ? `${geometry.share(node.cell) * SWEEP_MS}ms` : '0ms')
  const segment = (from: HiveNode, to: HiveNode): Record<'x1' | 'y1' | 'x2' | 'y2', number> => {
    const [start, end] = [geometry.at(from.cell), geometry.at(to.cell)]
    const length = max(1, hypot(end.x - start.x, end.y - start.y))
    const [dx, dy] = [((end.x - start.x) / length) * radius, ((end.y - start.y) / length) * radius]
    return { x1: start.x + dx, y1: start.y + dy, x2: end.x - dx, y2: end.y - dy }
  }
  const step = (by: number) => {
    const from = active?.order ?? (by > 0 ? -1 : hive.nodes.length)
    setPinned(hive.nodes[min(hive.nodes.length - 1, max(0, from + by))]?.name ?? null)
  }
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const handlers: Record<string, () => void> = {
      ArrowRight: () => step(1),
      ArrowDown: () => step(1),
      ArrowLeft: () => step(-1),
      ArrowUp: () => step(-1),
      Home: () => setPinned(hive.nodes[0]?.name ?? null),
      End: () => setPinned(hive.nodes[hive.nodes.length - 1]?.name ?? null),
      Escape: () => setPinned(null),
    }
    const handler = handlers[event.key]
    if (handler === undefined) return
    event.preventDefault()
    handler()
  }
  const point = active === null ? null : geometry.at(active.cell)
  // why: a broad change draws a star of links; they stay quiet until a reader points at one end of a link
  const crowded = hive.nodes.filter((node) => node.through !== null).length > CROWDED_LINKS
  return (
    <div
      tabIndex={0}
      role="group"
      aria-label={`The workspace's ${hive.nodes.length} projects, the most depended on first: ${hive.counts.changed} changed, ${hive.counts.reached} reached by the change, ${hive.counts.carried} in the run for another reason, ${hive.counts.out} not in this run. The arrow keys walk the projects, Escape lets go.`}
      aria-activedescendant={active === null ? undefined : `${prefix}${active.order}`}
      onKeyDown={onKeyDown}
      onBlur={() => setPinned(null)}
      className="ci-hive relative mx-auto rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
      style={{ width: geometry.width, height: geometry.height }}
    >
      <svg width={geometry.width} height={geometry.height} className="block overflow-visible" onPointerLeave={() => setHovered(null)}>
        {hive.nodes.map((node) => {
          const source = node.through === null ? undefined : byName.get(node.through)
          return source === undefined ? null : (
            <line
              key={node.name}
              {...segment(source, node)}
              className="ci-hive-link"
              data-lit={isLit(node) && (active === null || active === node || active === source)}
              data-faint={active === null && crowded}
              style={{ transitionDelay: delayOf(node) }}
            />
          )
        })}
        {active === null
          ? null
          : hive.nodes
              .filter((node) => node !== active && tied?.has(node.name) === true)
              .map((node) => <line key={node.name} {...segment(active, node)} className="ci-hive-tie" />)}
        {hive.nodes.map((node) => {
          const centre = geometry.at(node.cell)
          return (
            <g key={node.name} transform={`translate(${centre.x} ${centre.y})`}>
              <g
                id={`${prefix}${node.order}`}
                role="img"
                aria-label={`${node.name}: ${reachWords(node, labels)}`}
                className="ci-hive-node"
                data-reach={node.reach ?? 'out'}
                data-lit={isLit(node)}
                data-dim={tied !== null && !tied.has(node.name)}
                style={{ animationDelay: `${node.order * ENTER_STEP_MS}ms` }}
                onPointerEnter={(event) => {
                  // why: a finger has no hover; its tap pins the project instead
                  if (event.pointerType !== 'touch') setHovered(node.name)
                }}
                onClick={() => setPinned((current) => (current === node.name ? null : node.name))}
              >
                {ringing && node.reach === 'changed' ? <circle r={radius} className="ci-hive-ring" /> : null}
                <circle r={radius} className="ci-hive-disc" style={{ transitionDelay: delayOf(node) }} />
                <path
                  d={iconPath(node.presentation.icon)}
                  transform={`scale(${(radius * ICON) / 24}) translate(-12 -12)`}
                  className="ci-hive-icon"
                  style={{ transitionDelay: delayOf(node) }}
                />
              </g>
            </g>
          )
        })}
      </svg>
      {sweeping ? (
        <span
          aria-hidden="true"
          className="ci-hive-beam"
          data-axis={geometry.down ? 'y' : 'x'}
          style={
            {
              animationDuration: `${SWEEP_MS}ms`,
              '--ci-hive-span': `${geometry.down ? geometry.height : geometry.width}px`,
            } as React.CSSProperties
          }
        />
      ) : null}
      {active === null || point === null ? null : (
        <div
          role="tooltip"
          className="pointer-events-none absolute z-10 w-max max-w-64 -translate-x-1/2 rounded bg-slate-900/95 px-2 py-1.5 text-xs text-white shadow dark:bg-slate-100/95 dark:text-slate-900"
          style={{
            left: min(max(point.x, min(128, geometry.width / 2)), geometry.width - min(128, geometry.width / 2)),
            ...(point.y > geometry.height / 2 ? { bottom: geometry.height - point.y + radius + 6 } : { top: point.y + radius + 6 }),
          }}
        >
          <p className="flex items-center gap-1.5 font-mono font-semibold" title={ICON_NAMES[active.presentation.icon]}>
            <InlineIcon kind={active.presentation.icon} className="h-3 w-3" />
            {active.presentation.label}
          </p>
          <p className="opacity-80">
            {reachWords(active, labels)}
            {active.reach === null ? '' : ` · ${active.tasks} task${active.tasks === 1 ? '' : 's'}`}
            {active.dependents === 0 ? '' : ` · ${active.dependents} depend on it`}
          </p>
          {active.why === null ? null : <p className="mt-0.5 text-[11px] break-words opacity-70">{active.why}</p>}
        </div>
      )}
    </div>
  )
}
