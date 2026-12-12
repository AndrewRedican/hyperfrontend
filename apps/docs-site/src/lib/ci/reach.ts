import type { Execution } from './execution'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'

/**
 * How a change came to a project of a run: `changed` when a file of its own changed, `reached` when a change elsewhere reaches it
 * through what it reads, and `carried` when it is in the run for another reason, such as a version the registry lacks or a task
 * another project needs first.
 */
export type Reach = 'changed' | 'reached' | 'carried'

/** How a change came to one project, with the plan's own sentence for it. */
export interface ProjectReach {
  /** How the change came to it */
  reach: Reach
  /** The plan's reason, in its words */
  why: string
  /** The project whose changed file reached it, for a reached project whose reason names a file some project owns; else null */
  through: string | null
}

/** The rules that put a task in a plan without any change having reached it. */
const CARRIED_RULES: readonly string[] = ['registry-drift', 'pipeline-task', 'folded', 'full-plan']

/** How far each reach outranks the others. */
const RANK: Record<Reach, number> = { carried: 0, reached: 1, changed: 2 }

/**
 * The project a file belongs to: the one with the deepest root that holds it, the workspace's root project holding the rest.
 *
 * @param file - A file, workspace-relative
 * @param roots - Each project's root, workspace-relative
 * @returns The project's name, or null when no root holds the file
 */
function ownerOf(file: string, roots: ReadonlyMap<string, string>): string | null {
  let owner: string | null = null
  let depth = -1
  for (const [project, root] of roots) {
    const holds = root === '.' ? 0 : file.startsWith(`${root}/`) ? root.length : -1
    if (holds > depth) [owner, depth] = [project, holds]
  }
  return owner
}

/**
 * How a change came to each project of a run, from the reasons its plan gave for the project's tasks. A changed input is the
 * project's own change when the project owns the file, or when the project whose task rides in its chain does; any other reason a
 * change stands behind makes the project reached, through the project owning the file the reason names. Without the roots, every
 * changed input counts as the project's own and no reached project names another.
 *
 * @param execution - The execution, whose tasks carry the plan's reasons
 * @param roots - Each project's root, or null when the workspace graph could not be read
 * @returns The reach of every project with a chain
 */
export function projectReach(execution: Execution, roots: ReadonlyMap<string, string> | null): Map<string, ProjectReach> {
  const found = createMap<string, ProjectReach>()
  for (const chain of execution.chains)
    for (const task of chain.tasks)
      for (const reason of task.reasons) {
        const owner = reason.file === null || roots === null ? null : ownerOf(reason.file, roots)
        const own =
          reason.rule === 'changed-input' &&
          (roots === null || owner === chain.project || owner === task.id.slice(0, task.id.lastIndexOf(':')))
        const reach: Reach = own ? 'changed' : CARRIED_RULES.includes(reason.rule) ? 'carried' : 'reached'
        const held = found.get(chain.project)
        if (held === undefined || RANK[reach] > RANK[held.reach])
          found.set(chain.project, { reach, why: reason.message, through: reach === 'reached' ? owner : null })
      }
  return found
}
