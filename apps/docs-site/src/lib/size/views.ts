import type { LoadedSizes, SizeFile, SizeReportView } from './report'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

/**
 * What the size pages draw from a report: the byte figures as text, the
 * formats table, the two hierarchies the treemap switches between, and the
 * squarified layout that places a level's boxes.
 *
 * Shipped sizes (raw, gzip, brotli of a file as the tarball holds it) and
 * loaded sizes (minified, min+gzip, min+brotli of code a consumer loads) are
 * never added together or drawn in one view.
 */

/** The decimal units a byte figure is written in. */
const UNITS = ['B', 'kB', 'MB', 'GB'] as const

/**
 * A size in bytes in decimal units with three significant digits, as npm writes one.
 *
 * @param bytes - A non-negative count
 * @returns The size as text
 *
 * @example
 * ```typescript
 * [999, 52418, 29140327].map(formatSize) // => ['999 B', '52.4 kB', '29.1 MB']
 * ```
 */
export function formatSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`
  let power = 1000
  let index = 1
  while (bytes >= power * 999.5 && index < UNITS.length - 1) {
    power *= 1000
    index += 1
  }
  return `${(bytes / power).toPrecision(3)} ${UNITS[index]}`
}

/** One row of the formats table. */
export interface FormatRow {
  /** The row's label. */
  readonly label: string
  /** How many files the row holds. */
  readonly files: number
  /** Raw, gzip and brotli summed over every file of the row. */
  readonly shipped: readonly [number, number, number]
  /** Minified, min+gzip and min+brotli summed over the row's loaded files, each minified alone; null where it has none. */
  readonly loaded: readonly [number, number, number] | null
}

/** A row of the formats table: the files whose format, or whose role, is the value. */
interface FormatRule {
  /** The row's label. */
  readonly label: string
  /** The member of a file the row reads. */
  readonly member: 'format' | 'role'
  /** The value that puts a file in the row. */
  readonly value: string
}

/** The rows of the formats table, in order. */
const FORMAT_ROWS: readonly FormatRule[] = [
  { label: 'ESM', member: 'format', value: 'esm' },
  { label: 'CJS', member: 'format', value: 'cjs' },
  { label: 'IIFE', member: 'format', value: 'iife' },
  { label: 'UMD', member: 'format', value: 'umd' },
  { label: 'Declarations', member: 'role', value: 'types' },
  { label: 'Docs', member: 'role', value: 'docs' },
  { label: 'Executables', member: 'role', value: 'binary' },
]

/**
 * The formats table of a report: every row with at least one file.
 *
 * @param report - The version's size analysis
 * @returns The rows, in the table's fixed order
 */
export function formatRows(report: SizeReportView): FormatRow[] {
  return FORMAT_ROWS.flatMap(({ label, member, value }) => {
    const files = report.files.filter((file) => file[member] === value)
    if (files.length === 0) return []
    const loaded = files.flatMap((file) => (file.loaded === null ? [] : [file.loaded]))
    const sum = (pick: (file: SizeFile) => number): number => files.reduce((total, file) => total + pick(file), 0)
    const sumLoaded = (pick: (sizes: LoadedSizes) => number): number => loaded.reduce((total, sizes) => total + pick(sizes), 0)
    return [
      {
        label,
        files: files.length,
        shipped: [sum((file) => file.raw), sum((file) => file.gzip ?? file.raw), sum((file) => file.brotli ?? file.raw)] as const,
        loaded:
          loaded.length === 0 ? null : ([sumLoaded((s) => s.min), sumLoaded((s) => s.minGzip), sumLoaded((s) => s.minBrotli)] as const),
      },
    ]
  })
}

/** A box of the treemap: a group, or a file at the leaves. */
export interface SizeNode {
  /** What the box is called. */
  readonly name: string
  /** The role that colours it: a file's role, or the role a whole group shares. */
  readonly role: string
  /** Its three figures of the hierarchy's kind: raw, gzip, brotli or minified, min+gzip, min+brotli. */
  readonly sizes: readonly [number, number, number]
  /** Its boxes one level down, none for a file. */
  readonly children: readonly SizeNode[]
}

/** The two hierarchies the treemap switches between. */
export type Hierarchy = 'shipped' | 'loaded'

/**
 * A group of boxes, its figures the sums of theirs, largest first.
 *
 * @param name - What the box is called
 * @param role - The role that colours it
 * @param children - Its boxes
 * @returns A box holding the others
 */
function group(name: string, role: string, children: SizeNode[]): SizeNode {
  const sizes = [0, 1, 2].map((index) => children.reduce((total, child) => total + (child.sizes[index] as number), 0)) as [
    number,
    number,
    number,
  ]
  return { name, role, sizes, children: [...children].sort((left, right) => right.sizes[0] - left.sizes[0]) }
}

/**
 * Groups boxes by a key, each group a box of its own.
 *
 * @param nodes - The boxes
 * @param keyOf - The group a box belongs to
 * @param roleOf - The role that colours a group
 * @returns One box per key
 */
function groupBy(nodes: readonly SizeNode[], keyOf: (node: SizeNode) => string, roleOf: (key: string) => string): SizeNode[] {
  const keys = [...createSet(nodes.map(keyOf))]
  return keys.map((key) =>
    group(
      key,
      roleOf(key),
      nodes.filter((node) => keyOf(node) === key)
    )
  )
}

/**
 * The directory of a path, `.` for a file at the package's root.
 *
 * @param path - A path in the package
 * @returns Its directory
 */
function directoryOf(path: string): string {
  return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '.'
}

/**
 * What npm ships: role, then directory, then file, sized by raw, gzip or brotli. An executable has no compressed figure and is drawn at its raw size in all three.
 *
 * @param report - The version's size analysis
 * @returns The root box
 */
export function shippedTree(report: SizeReportView): SizeNode {
  const files: SizeNode[] = report.files.map((file) => ({
    name: file.path,
    role: file.role,
    sizes: [file.raw, file.gzip ?? file.raw, file.brotli ?? file.raw],
    children: [],
  }))
  const roles = groupBy(
    files,
    (node) => node.role,
    (role) => role
  ).map((byRole) =>
    group(
      byRole.name,
      byRole.role,
      groupBy(
        byRole.children,
        (node) => directoryOf(node.name),
        () => byRole.role
      )
    )
  )
  return group(report.name, 'package', roles)
}

/** The parts of a bundle, as the treemap's second level names them. */
const BUNDLE_PARTS: Readonly<Record<string, string>> = { own: 'own', shared: 'shared', workspace: 'workspace', npm: 'npm' }

/**
 * What a bundle pays: entry, then its own, shared, workspace and npm parts, then file, sized by the loaded sizes of the files each entry's bundle keeps.
 *
 * @param report - The version's size analysis
 * @returns The root box; an entry without a bundle is left out
 */
export function loadedTree(report: SizeReportView): SizeNode {
  const byPath = createMap(report.files.map((file) => [file.path, file] as const))
  const entries = report.entries.flatMap((entry) => {
    if (entry.bundle === null) return []
    const files: SizeNode[] = entry.bundle.files.flatMap((path) => {
      const file = byPath.get(path)
      if (file === undefined || file.loaded === null) return []
      return [{ name: path, role: file.role, sizes: [file.loaded.min, file.loaded.minGzip, file.loaded.minBrotli] as const, children: [] }]
    })
    const parts = groupBy(
      files,
      (node) => BUNDLE_PARTS[node.role] ?? 'other',
      (part) => part
    )
    return [group(entry.subpath, 'entry', parts)]
  })
  return group(report.name, 'package', entries)
}

/** A box placed in its parent's rectangle. */
export interface PlacedBox<Item> {
  /** What the box holds. */
  readonly item: Item
  /** Its left edge. */
  readonly x: number
  /** Its top edge. */
  readonly y: number
  /** Its width. */
  readonly width: number
  /** Its height. */
  readonly height: number
}

/**
 * The worst aspect ratio of a row of areas laid along a side.
 *
 * @param areas - The row's areas
 * @param side - The length of the side they share
 * @returns The largest ratio of long to short edge among them
 */
function worst(areas: readonly number[], side: number): number {
  const sum = areas.reduce((total, area) => total + area, 0)
  const [largest, smallest] = [max(...areas), min(...areas)]
  return max((side * side * largest) / (sum * sum), (sum * sum) / (side * side * smallest))
}

/**
 * Places boxes in a rectangle with the squarified algorithm: each box's area is its share of the values, and boxes stay as square as the
 * rows allow, so areas compare and labels fit.
 *
 * @param items - The boxes, largest first
 * @param valueOf - A box's value; a box of zero is left out
 * @param width - The rectangle's width
 * @param height - The rectangle's height
 * @returns Every box with a value, placed
 */
export function squarify<Item>(items: readonly Item[], valueOf: (item: Item) => number, width: number, height: number): PlacedBox<Item>[] {
  const sized = items.filter((item) => valueOf(item) > 0)
  const total = sized.reduce((sum, item) => sum + valueOf(item), 0)
  const placed: PlacedBox<Item>[] = []
  if (total === 0 || width <= 0 || height <= 0) return placed
  const scale = (width * height) / total
  let rect = { x: 0, y: 0, width, height }
  let row: Item[] = []
  const areaOf = (item: Item): number => valueOf(item) * scale
  const layRow = (): void => {
    const areas = row.map(areaOf)
    const sum = areas.reduce((all, area) => all + area, 0)
    const horizontal = rect.width >= rect.height
    const thickness = sum / (horizontal ? rect.height : rect.width)
    let offset = 0
    for (const [index, item] of row.entries()) {
      const length = (areas[index] as number) / thickness
      placed.push(
        horizontal
          ? { item, x: rect.x, y: rect.y + offset, width: thickness, height: length }
          : { item, x: rect.x + offset, y: rect.y, width: length, height: thickness }
      )
      offset += length
    }
    rect = horizontal
      ? { x: rect.x + thickness, y: rect.y, width: rect.width - thickness, height: rect.height }
      : { x: rect.x, y: rect.y + thickness, width: rect.width, height: rect.height - thickness }
    row = []
  }
  for (const item of sized) {
    const side = min(rect.width, rect.height)
    if (row.length > 0 && worst([...row, item].map(areaOf), side) > worst(row.map(areaOf), side)) layRow()
    row.push(item)
  }
  if (row.length > 0) layRow()
  return placed
}
