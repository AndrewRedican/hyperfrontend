import type { EdgeKind, ExplorerDocument, Role } from './model'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { abs, max, min, sqrt } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { IMPORT_KINDS, targetResolver } from './graph-view'

/** One project of the honeycomb. */
export interface HiveProject {
  /** The project's name */
  name: string
  /** How many projects depend on it, directly or through others: how core it is */
  dependents: number
  /** The projects it depends on directly */
  dependencies: readonly string[]
}

/** Where one project sits in the honeycomb, in cell pitches. */
export interface HiveCell {
  /** How far along the honeycomb: zero for the most core project, growing with every column */
  along: number
  /** How far off the honeycomb's middle line, negative to one side */
  across: number
}

/** The kinds of edge that make one project lean on another: what it imports, and what its manifest or its configuration declares. */
const DEPENDENCY_KINDS: readonly EdgeKind[] = [...IMPORT_KINDS, 'manifest', 'declared']

/** The roles of the files whose edges count: what a project ships and how it is built, and not what tests or lints it. */
const DEPENDENCY_ROLES: readonly Role[] = ['production', 'build-config']

/** The distance between two columns of a honeycomb whose cells are one pitch apart. */
const COLUMN_PITCH = sqrt(3) / 2

/**
 * The project a plan runs another's tasks under: the library, for the end-to-end project that tests it and rides in its chain.
 *
 * @param name - A project's name
 * @param names - Every project's name
 * @returns The library, or the project itself
 */
export function chainOf(name: string, names: ReadonlySet<string>): string {
  return name.startsWith('e2e-') && names.has(name.slice('e2e-'.length)) ? name.slice('e2e-'.length) : name
}

/**
 * The projects of the honeycomb, most core first: every project of the workspace graph, each end-to-end project folded into the
 * library whose chain it runs in, with any project of the run the graph lacks. Without a graph they are the run's own, in its order.
 *
 * @param document - The workspace graph, or null when it could not be read
 * @param run - The projects of the run, in the order the scheduler serves them
 * @returns The projects, the one most others depend on first, then by name
 */
export function hiveProjects(document: ExplorerDocument | null, run: readonly string[]): HiveProject[] {
  if (document === null) return run.map((name) => ({ name, dependents: 0, dependencies: [] }))
  const names = createSet(document.projects.map((project) => project.name))
  const resolve = targetResolver(document)
  const dependencies = createMap<string, Set<string>>()
  const dependents = createMap<string, Set<string>>()
  for (const name of [...names, ...run]) {
    dependencies.set(chainOf(name, names), createSet())
    dependents.set(chainOf(name, names), createSet())
  }
  for (const link of document.links) {
    if (!DEPENDENCY_KINDS.includes(link.kind) || !DEPENDENCY_ROLES.includes(link.role)) continue
    const target = resolve(link.target)
    if (!target.startsWith('project:')) continue
    const [source, needed] = [chainOf(link.source, names), chainOf(target.slice('project:'.length), names)]
    if (source === needed || !dependencies.has(source) || !dependencies.has(needed)) continue
    dependencies.get(source)?.add(needed)
    dependents.get(needed)?.add(source)
  }
  const reach = (name: string): number => {
    const seen = createSet<string>()
    const pending = [name]
    while (pending.length > 0)
      for (const dependent of dependents.get(pending.pop() as string) ?? [])
        if (dependent !== name && !seen.has(dependent)) {
          seen.add(dependent)
          pending.push(dependent)
        }
    return seen.size
  }
  return [...dependencies]
    .map(([name, needed]) => ({ name, dependents: reach(name), dependencies: [...needed].sort() }))
    .sort((left, right) => right.dependents - left.dependents || left.name.localeCompare(right.name))
}

/**
 * How many cells a column of the honeycomb holds. The columns widen by one cell from a single one, then alternate between the widest
 * and one less, so every cell sits in the gap between two of the column before it.
 *
 * @param column - The column, from zero
 * @param widest - The most cells a column may hold
 * @returns Its capacity: odd for an even column, even for an odd one
 */
function capacityOf(column: number, widest: number): number {
  const room = min(column + 1, widest)
  return room % 2 === (column + 1) % 2 ? room : room - 1
}

/**
 * The cells of a honeycomb that grows from one cell: the first in a column of its own, each column after it one cell wider up to the
 * widest, and in every column the earliest member nearest the middle line, the rest alternating outwards. Members given most core
 * first therefore run from the tip along the honeycomb, the more core of each column at its middle.
 *
 * @param count - How many cells
 * @param widest - The most cells a column may hold, two at least
 * @returns One cell per member, in the members' order
 */
export function hiveCells(count: number, widest: number): HiveCell[] {
  const cells: HiveCell[] = []
  for (let column = 0; cells.length < count; column += 1) {
    const held = min(capacityOf(column, max(2, widest)), count - cells.length)
    // why: an even column sits on the middle line and whole pitches off it, an odd one half a pitch off, which is what nests the two
    const offset = column % 2 === 0 ? 0 : 0.5
    const places = from({ length: held + 1 }, (_, index) => [offset + index, offset - 1 - index])
      .flat()
      .sort((left, right) => abs(left) - abs(right) || left - right)
    for (const across of places.slice(0, held)) cells.push({ along: column * COLUMN_PITCH, across })
  }
  return cells
}

/** How far a honeycomb's cells reach, in cell pitches, centre to centre. */
export interface HiveExtent {
  /** The farthest cell along */
  along: number
  /** The farthest cell to one side of the middle line, as a negative */
  least: number
  /** The farthest cell to the other side */
  most: number
}

/**
 * How far some cells reach.
 *
 * @param cells - Where the members of a honeycomb stand
 * @returns The farthest along and to either side, zero for no cell
 */
export function hiveExtent(cells: readonly HiveCell[]): HiveExtent {
  return cells.reduce<HiveExtent>(
    (extent, cell) => ({
      along: max(extent.along, cell.along),
      least: min(extent.least, cell.across),
      most: max(extent.most, cell.across),
    }),
    { along: 0, least: 0, most: 0 }
  )
}
