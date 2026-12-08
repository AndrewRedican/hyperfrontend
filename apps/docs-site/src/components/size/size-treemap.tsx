'use client'

import type { SizeReportView } from '@/lib/size/report'
import type { Hierarchy, SizeNode } from '@/lib/size/views'
import { formatSize, loadedTree, shippedTree, squarify } from '@/lib/size/views'
import { useEffect, useMemo, useState } from 'react'
import { floor, max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** Props for {@link SizeTreemap}. */
export interface SizeTreemapProps {
  /** The report drawn */
  report: SizeReportView
}

/** The metrics of each hierarchy, in the order a box's figures hold them. */
const METRICS: Readonly<Record<Hierarchy, readonly string[]>> = {
  shipped: ['raw', 'gzip', 'brotli'],
  loaded: ['minified', 'min+gzip', 'min+brotli'],
}

/** What each hierarchy shows, for its toggle. */
const HIERARCHY_LABELS: Readonly<Record<Hierarchy, string>> = { shipped: 'What npm ships', loaded: 'What a bundle pays' }

/** The roles a box takes its colour from, with the label the legend gives each. */
const LEGEND: readonly (readonly [string, string])[] = [
  ['own', 'own code'],
  ['shared', 'shared between entries'],
  ['workspace', 'bundled workspace packages'],
  ['npm', 'bundled npm packages'],
  ['types', 'declarations'],
  ['docs', 'docs'],
  ['binary', 'executables'],
  ['other', 'everything else'],
]

/** The drawing's size, in its own units. */
const WIDTH = 960
const HEIGHT = 420

/**
 * The class that colours a box: its role where the palette has one, else the neutral of everything else.
 *
 * @param role - A file's role, or a group's
 * @returns The class name
 */
function roleClass(role: string): string {
  return LEGEND.some(([known]) => known === role) ? `size-role-${role}` : 'size-role-other'
}

/**
 * The squarified treemap of a report, with two hierarchies a toggle switches
 * between, each with its own three metrics, so a shipped and a loaded figure
 * are never offered together. A box is entered with a click or Enter, and
 * left by the breadcrumb or Escape; each level is also a table for a screen
 * reader, which is where the figures of boxes too small to label are read.
 * @param props - See {@link SizeTreemapProps}.
 * @param props.report - The report drawn
 * @returns The treemap with its controls, legend and table.
 */
export function SizeTreemap({ report }: SizeTreemapProps) {
  const [hierarchy, setHierarchy] = useState<Hierarchy>('shipped')
  const [metric, setMetric] = useState(0)
  const [path, setPath] = useState<readonly SizeNode[]>([])
  const [hovered, setHovered] = useState<SizeNode | null>(null)
  const root = useMemo(() => (hierarchy === 'shipped' ? shippedTree(report) : loadedTree(report)), [hierarchy, report])
  const level = path[path.length - 1] ?? root
  const boxes = squarify(level.children, (node) => node.sizes[metric] ?? 0, WIDTH, HEIGHT)
  const metricName = METRICS[hierarchy][metric] as string

  useEffect(() => {
    setPath([])
  }, [root])

  useEffect(() => {
    const leave = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setPath((current) => current.slice(0, -1))
    }
    window.addEventListener('keydown', leave)
    return () => window.removeEventListener('keydown', leave)
  }, [])

  const enter = (node: SizeNode): void => {
    if (node.children.length > 0) setPath([...path, node])
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 text-sm" role="group" aria-label="Treemap controls">
        {(['shipped', 'loaded'] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            aria-pressed={hierarchy === kind}
            className={`rounded-md border px-3 py-1 ${hierarchy === kind ? 'border-slate-900 font-semibold dark:border-white' : 'border-slate-300 dark:border-slate-600'}`}
            onClick={() => {
              setHierarchy(kind)
              setMetric(0)
            }}
          >
            {HIERARCHY_LABELS[kind]}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-2">
          Sized by
          <select
            className="rounded-md border border-slate-300 bg-transparent px-2 py-1 dark:border-slate-600"
            value={metric}
            onChange={(event) => setMetric(Number(event.target.value))}
          >
            {METRICS[hierarchy].map((name, index) => (
              <option key={name} value={index}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <nav className="mt-3 text-sm" aria-label="Treemap level">
        <button type="button" className="underline" onClick={() => setPath([])}>
          {root.name}
        </button>
        {path.map((node, index) => (
          <span key={`${node.name}-${index}`}>
            {' / '}
            <button type="button" className="underline" onClick={() => setPath(path.slice(0, index + 1))}>
              {node.name}
            </button>
          </span>
        ))}
      </nav>

      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="mt-2 w-full" role="img" aria-label={`Treemap of ${level.name} by ${metricName}`}>
        {boxes.map(({ item, x, y, width, height }) => (
          <g
            key={item.name}
            className={`${roleClass(item.role)} cursor-pointer`}
            tabIndex={item.children.length > 0 ? 0 : -1}
            role={item.children.length > 0 ? 'button' : undefined}
            aria-label={`${item.name}, ${formatSize(item.sizes[metric] ?? 0)} ${metricName}`}
            onClick={() => enter(item)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') enter(item)
            }}
            onMouseEnter={() => setHovered(item)}
            onMouseLeave={() => setHovered(null)}
          >
            <rect x={x + 1} y={y + 1} width={max(width - 2, 0)} height={max(height - 2, 0)} rx={4} fill="var(--size-role)" />
            {width > 90 && height > 28 && (
              <text x={x + 8} y={y + 20} className="fill-white text-[13px] font-medium" pointerEvents="none">
                {item.name.length > width / 8 ? `${item.name.slice(0, floor(width / 8) - 1)}…` : item.name}
              </text>
            )}
          </g>
        ))}
      </svg>

      <p className="mt-2 min-h-6 text-sm text-slate-600 dark:text-slate-400" aria-live="polite">
        {hovered === null
          ? 'Point at a box for its sizes; a box with more inside opens on a click or Enter, and Escape goes back up.'
          : `${hovered.name} (${hovered.role}): ${METRICS[hierarchy].map((name, index) => `${name} ${formatSize(hovered.sizes[index] ?? 0)}`).join(', ')}`}
      </p>

      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-700 dark:text-slate-300" aria-label="Legend">
        {LEGEND.map(([role, label]) => (
          <li key={role} className="flex items-center gap-1.5">
            <span className={`${roleClass(role)} inline-block h-3 w-3 rounded-sm`} style={{ backgroundColor: 'var(--size-role)' }} />
            {label}
          </li>
        ))}
      </ul>

      <table className="sr-only">
        <caption>{`${level.name}, ${HIERARCHY_LABELS[hierarchy].toLowerCase()}`}</caption>
        <thead>
          <tr>
            <th scope="col">Box</th>
            <th scope="col">Role</th>
            {METRICS[hierarchy].map((name) => (
              <th key={name} scope="col">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {level.children.map((node) => (
            <tr key={node.name}>
              <th scope="row">{node.name}</th>
              <td>{node.role}</td>
              {node.sizes.map((size, index) => (
                <td key={METRICS[hierarchy][index]}>{formatSize(size)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
