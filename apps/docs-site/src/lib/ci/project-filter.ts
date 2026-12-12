import type { ExecutionTask } from './execution'
import type { ProjectGroup } from './projects'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

/** A project a filter keeps, with which of its tasks the filter names. */
export interface ProjectMatch {
  /** The project */
  group: ProjectGroup
  /** The targets of its tasks that a word of the filter names; empty when the words name the project alone, or when there are none */
  targets: ReadonlySet<string>
}

/**
 * Whether a word names a task: the task's target holds it, or it carries the colon of a task id and the id holds it.
 *
 * @param word - One word of the filter, in lower case
 * @param task - The task, with its id and its target
 * @returns True when the word names the task
 */
function namesTask(word: string, task: Pick<ExecutionTask, 'id' | 'target'>): boolean {
  return task.target.toLowerCase().includes(word) || (word.includes(':') && task.id.toLowerCase().includes(word))
}

/**
 * The projects a reader's words keep. The words are split at white space and compared without regard to case. A project is kept
 * when every word is found in its name, in the short name it is listed under, or in a task of it; a word is found in a task when
 * the task's target holds it, or when the word is all or part of a task id such as `lib-a:build`. So `network test` keeps the
 * projects with `network` in their name that have a test task, and names that task in each.
 *
 * @param groups - The projects, in the order they are listed
 * @param query - What the reader typed; blank keeps every project and names no task
 * @returns The projects kept, in the order given, each with the targets the words name
 *
 * @example
 * ```ts
 * filterProjects(groupProjects(execution), 'network test').map((match) => [match.group.project, [...match.targets]])
 * // [['lib-network-protocol', ['test']]]
 * ```
 */
export function filterProjects(groups: readonly ProjectGroup[], query: string): ProjectMatch[] {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word !== '')
  return groups.flatMap((group) => {
    const names = [group.project.toLowerCase(), group.presentation.label.toLowerCase()]
    const tasks = group.lanes.flatMap((lane) => [...lane.chain.tasks])
    if (!words.every((word) => names.some((name) => name.includes(word)) || tasks.some((task) => namesTask(word, task)))) return []
    return [{ group, targets: createSet(tasks.filter((task) => words.some((word) => namesTask(word, task))).map((task) => task.target)) }]
  })
}
