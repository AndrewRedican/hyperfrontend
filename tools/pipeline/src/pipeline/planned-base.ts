/**
 * The base a push to main is planned from: the newest first-parent ancestor of the head whose
 * main run published its plan. A push whose run was cancelled while it waited, or whose plan
 * failed, planned nothing, so its changes are planned again by the next push that is planned.
 *
 * @module pipeline/planned-base
 */

import { execFileSync } from 'node:child_process'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

/** How many first parents the walk asks about before it gives up and plans everything. */
export const PLANNED_BASE_DEPTH = 50

/** How the walk reads the history and the planned commits. */
export interface PlannedBaseOptions {
  /** The first-parent ancestors of the head, newest first, the head left out, at most `depth` of them. */
  readonly listFirstParents: (depth: number) => readonly string[]
  /** Whether a commit's main run published its plan. */
  readonly isPlanned: (sha: string) => Promise<boolean>
  /** How many ancestors are asked about at most. */
  readonly depth: number
}

/** Where the planned base is looked for and where the walk reports. */
export interface ResolveOptions {
  /** The workspace root, absolute. */
  readonly root: string
  /** Of the given commits, those a main run published a plan for: one question for the whole walk. */
  readonly planned: (commits: readonly string[]) => Promise<readonly string[]>
  /** Receives one line saying which base was taken, or why everything is planned. */
  readonly report: (line: string) => void
  /** Receives the line saying the planned base could not be read, which a CI host lists apart. */
  readonly notice: (message: string) => void
}

/**
 * The newest first-parent ancestor of the head that was planned.
 *
 * @param options - The history, the lookup of planned commits and the bound
 * @returns The ancestor's sha, or null when none within the bound was planned
 */
export async function plannedBase(options: PlannedBaseOptions): Promise<string | null> {
  for (const sha of options.listFirstParents(options.depth).slice(0, options.depth)) {
    if (await options.isPlanned(sha)) return sha
  }
  return null
}

/**
 * The first-parent ancestors of the head of a repository, newest first, the head left out.
 *
 * @param root - The repository root, absolute
 * @param depth - How many at most
 * @returns The shas, none when the head has no parent
 */
export function firstParents(root: string, depth: number): string[] {
  try {
    const listed = execFileSync('git', ['rev-list', '--first-parent', `--max-count=${depth}`, 'HEAD~1'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    return listed.split(/\r?\n/).filter((line) => line !== '')
  } catch {
    return []
  }
}

/**
 * The newest first-parent ancestor of the head a main run planned, or null to plan everything.
 *
 * @param options - The repository, the lookup of planned commits and where the outcome is reported
 * @returns The ancestor's sha, or null when none is found within the bound or the planned commits cannot be read
 */
export async function resolvePlannedBase(options: ResolveOptions): Promise<string | null> {
  const parents = firstParents(options.root, PLANNED_BASE_DEPTH)
  try {
    const planned = createSet(await options.planned(parents))
    const found = await plannedBase({
      listFirstParents: () => parents,
      isPlanned: async (sha) => planned.has(sha),
      depth: PLANNED_BASE_DEPTH,
    })
    options.report(
      found === null
        ? `none of the ${PLANNED_BASE_DEPTH} first parents before HEAD was planned: planning everything`
        : `planning from ${found}, the newest first parent a run planned`
    )
    return found
  } catch (error) {
    options.notice(`the planned base is unknown (${error instanceof Error ? error.message : String(error)}): planning everything`)
    return null
  }
}
