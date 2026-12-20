/**
 * What the change between two revisions selects of one target, as the `affected` and `version-check`
 * commands read it: the selection itself, and the projects of the tasks it runs.
 *
 * @module bin/affected
 */

import type { AffectedSet, WorkspaceGraph } from '@hyperfrontend/workspace/graph'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { baseRecords, changeSet, selectAffected } from '@hyperfrontend/workspace/graph'

/** What the selection of a target is made from. */
export interface AffectedOptions {
  /** The workspace root, absolute. */
  readonly root: string
  /** The graph of the working tree. */
  readonly graph: WorkspaceGraph
  /** The revision the change is measured from. */
  readonly base: string
  /** The revision it is measured to, or null for the working tree. */
  readonly head: string | null
  /** Which target's tasks are selected. */
  readonly target: string
}

/** What the change selects of a target. */
export interface Affected {
  /** The selection, every task decided with its reasons. */
  readonly set: AffectedSet
  /** The projects whose task the selection runs, in its order. */
  readonly projects: readonly string[]
}

/**
 * What the change between two revisions selects of a target.
 *
 * @param options - The workspace, its graph, the two revisions and the target
 * @returns The selection and the projects of the tasks it runs
 * @throws {Error} When no project has the target
 *
 * @example The libraries whose version a pull request must check
 * ```typescript
 * affectedOf({ root, graph, base: 'origin/main', head: 'HEAD', target: 'version-check' }).projects // => ['lib-forge', 'lib-workspace']
 * ```
 */
export function affectedOf(options: AffectedOptions): Affected {
  const { root, graph, base, head, target } = options
  const changes = changeSet(root, base, head)
  const set = selectAffected({ graph, changes, targets: [target], ...baseRecords(root, changes) }).get(target)
  if (set === undefined) throw createError(`no target ${target}`)
  return { set, projects: set.selected.map((decision) => decision.task.slice(0, decision.task.lastIndexOf(':'))) }
}
