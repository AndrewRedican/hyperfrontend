import type { ChainStatus, Execution, ExecutionTask, StateCounts } from './execution'
import type { HiveCell, HiveExtent } from './hive'
import type { Presentation } from './labels'
import type { Environment, ExplorerDocument } from './model'
import type { Reach } from './reach'
import type { Category } from './vocabulary'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { countStates } from './execution'
import { chainOf, hiveCells, hiveExtent, hiveProjects } from './hive'
import { presentProject } from './labels'
import { projectReach } from './reach'
import { CATEGORIES, categoryOf } from './vocabulary'

/** One project of the honeycomb, with what a run did with it. */
export interface HiveNode {
  /** The project's name */
  name: string
  /** Its short label and icon */
  presentation: Presentation
  /** Where it sits */
  cell: HiveCell
  /** Its place among the projects, the most core first */
  order: number
  /** How many projects depend on it, directly or through others */
  dependents: number
  /** The projects it depends on directly */
  dependencies: readonly string[]
  /** How the change came to it, or null for a project the run left out */
  reach: Reach | null
  /** The plan's reason for it, or null for a project the run left out */
  why: string | null
  /** The project of the honeycomb whose change reached it, or null */
  through: string | null
  /** Where its chain stands on each runner that has one */
  chains: Partial<Record<Environment, ChainStatus>>
  /** How many tasks the run planned for it, over every runner */
  tasks: number
}

/** A run drawn on the honeycomb of the workspace's projects. */
export interface Hive {
  /** The projects, most core first */
  nodes: HiveNode[]
  /** How far their cells reach */
  extent: HiveExtent
  /** How many projects the change came to each way, and how many the run left out */
  counts: Record<Reach | 'out', number>
}

/**
 * A run on the honeycomb: every project of the workspace placed by how core it is, with how the change came to each one the run
 * holds, the chain it ran on every runner, and the project whose change reached it.
 *
 * @param execution - The run to draw, with the reasons of its plan
 * @param document - The workspace graph, or null when it could not be read
 * @param widest - The most projects a column of the honeycomb may hold
 * @returns The projects with their cells, and how many stand each way
 */
export function buildHive(execution: Execution, document: ExplorerDocument | null, widest: number): Hive {
  const projects = hiveProjects(document, [...createSet(execution.chains.map((chain) => chain.project))])
  const cells = hiveCells(projects.length, widest)
  const known = createMap((document?.projects ?? []).map((project) => [project.name, project] as const))
  const names = createSet(known.keys())
  const reach = projectReach(
    execution,
    document === null ? null : createMap([...known].map(([name, project]) => [name, project.root] as const))
  )
  const placed = createSet(projects.map((project) => project.name))
  const counts: Hive['counts'] = { changed: 0, reached: 0, carried: 0, out: 0 }
  const nodes = projects.map((project, order): HiveNode => {
    const chains = execution.chains.filter((chain) => chain.project === project.name)
    const found = reach.get(project.name) ?? null
    const through = found?.through === null || found?.through === undefined ? null : chainOf(found.through, names)
    counts[found?.reach ?? 'out'] += 1
    const statuses: HiveNode['chains'] = {}
    for (const chain of chains) statuses[chain.environment] = chain.status
    return {
      name: project.name,
      presentation: presentProject(project.name, known.get(project.name)?.type, known.get(project.name)?.root),
      cell: cells[order] as HiveCell,
      order,
      dependents: project.dependents,
      dependencies: project.dependencies,
      reach: found?.reach ?? null,
      why: found?.why ?? null,
      through: through !== null && through !== project.name && placed.has(through) ? through : null,
      chains: statuses,
      tasks: chains.reduce((total, chain) => total + chain.tasks.length, 0),
    }
  })
  return { nodes, extent: hiveExtent(cells), counts }
}

/** One cell of the matrix: the tasks of one category of target on one runner. */
export interface MatrixCell {
  /** How many tasks */
  total: number
  /** How they stand */
  counts: StateCounts
}

/**
 * The matrix of an execution: for every category of target, how many tasks each runner ran and how they stand.
 *
 * @param tasks - Every task
 * @returns The cells by category then environment, for the categories present
 */
export function taskMatrix(tasks: readonly ExecutionTask[]): [Category, Map<Environment, MatrixCell>][] {
  const rows = createMap<Category, Map<Environment, MatrixCell>>()
  for (const task of tasks) {
    const category = categoryOf(task.target)
    const row = rows.get(category) ?? createMap<Environment, MatrixCell>()
    const cell = row.get(task.environment) ?? { total: 0, counts: countStates([]) }
    cell.total += 1
    cell.counts[task.state] += 1
    row.set(task.environment, cell)
    rows.set(category, row)
  }
  return CATEGORIES.filter((category) => rows.has(category)).map((category) => [
    category,
    rows.get(category) as Map<Environment, MatrixCell>,
  ])
}
