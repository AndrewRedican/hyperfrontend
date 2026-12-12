/**
 * The commands that read what runs left in place of running anything: `rehearse` runs every leg
 * of a plan with each task's outcome said by the command line or by a run's recorded results, and
 * shows what the run would publish; `compare` sets two recorded runs side by side. Both read a
 * directory a run left: the pipeline directory of a run on this machine, or the artifacts of a
 * workflow run as `gh run download` unpacks them, each in a directory of its own name.
 *
 * @module bin/replay
 */

import type { Recorded } from '../src/pipeline/compare'
import type { Plan, RunResults } from '../src/pipeline/model'
import type { ReadLegResults } from '../src/pipeline/siblings'
import { existsSync, readFileSync } from 'node:fs'
import { basename, isAbsolute, join } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { values as valuesOf } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { githubArtifactFile } from '../src/host/github/artifacts'
import { HOST_LAYOUT } from '../src/host/layout'
import { compareRuns } from '../src/pipeline/compare'
import { Environment } from '../src/pipeline/model'
import { rehearsalLines, rehearse } from '../src/pipeline/rehearse'

/** The artifact a workflow run uploads its plan as, and the file inside it. */
const PLAN_ARTIFACT = join('pipeline-plan', 'plan.json')

/**
 * The reader of the results a leg's job left, through the CI host the process runs on.
 *
 * @returns The reader, or null off a host that hands a run's artifacts
 */
export function hostLegResults(): ReadLegResults | null {
  const artifactFile = githubArtifactFile(process.env, fetch)
  if (artifactFile === null) return null
  return async (leg) => {
    const { artifact, file } = HOST_LAYOUT.legResults(leg)
    return parse(await artifactFile(artifact, file)) as RunResults
  }
}

/** What the commands share with the pipeline's command line. */
export interface ReplayContext {
  /** The workspace root, absolute. */
  readonly root: string
  /** Writes a line of the command's output. */
  readonly say: (line: string) => void
  /** Plans the working tree as a run on the main branch would, for a rehearsal that names no plan. */
  readonly planNow: () => Promise<Plan>
}

/** What the command line says of a rehearsal. */
export interface RehearsalArguments {
  /** A directory a run left, whose plan is rehearsed and whose results are replayed. */
  readonly from?: string
  /** A plan file to rehearse. */
  readonly plan?: string
  /** The tasks that fail, each `<leg>:<task id>`. */
  readonly fail?: readonly string[]
  /** The tasks at whose start their leg is stopped, each `<leg>:<task id>`. */
  readonly stop?: readonly string[]
  /** The legs whose job leaves no results. */
  readonly lose?: readonly string[]
}

/** What the command line can ask of the files runs left. */
export interface ReplayCommands {
  /** Rehearses a plan and prints each leg, what became of each publish and what the publish gate said. */
  rehearse(asked: RehearsalArguments): Promise<void>
  /** Prints two recorded runs side by side. */
  compare(left: string | undefined, right: string | undefined): void
}

/**
 * The commands over what runs left.
 *
 * @param context - The workspace root, the output and the planner
 * @returns `rehearse` and `compare`, each printing through the context
 */
export function replayCommands(context: ReplayContext): ReplayCommands {
  const { root, say } = context
  const resolved = (path: string): string => (isAbsolute(path) ? path : join(root, path))
  const firstOf = <Value>(directory: string, paths: readonly string[]): Value | null => {
    const found = paths.map((path) => resolved(join(directory, path))).find((path) => existsSync(path))
    return found === undefined ? null : (parse(readFileSync(found, 'utf8')) as Value)
  }
  const recordedAt = (directory: string): Recorded => {
    const results = valuesOf(Environment).flatMap((leg) => {
      const { artifact, file } = HOST_LAYOUT.legResults(leg)
      return firstOf<RunResults>(directory, [file, join(artifact, file)]) ?? []
    })
    return { name: basename(directory), plan: firstOf<Plan>(directory, ['plan.json', PLAN_ARTIFACT]), results }
  }
  return {
    rehearse: async (asked) => {
      const record = asked.from === undefined ? null : recordedAt(asked.from)
      if (record !== null && record.plan === null) throw createError(`${asked.from} holds no plan.json`)
      const planned =
        record?.plan ?? (asked.plan === undefined ? await context.planNow() : (parse(readFileSync(resolved(asked.plan), 'utf8')) as Plan))
      const shown = await rehearse(planned, { fail: asked.fail, stop: asked.stop, lose: asked.lose, recorded: record?.results })
      for (const line of [...rehearsalLines(planned, shown), ...shown.said]) say(line)
    },
    compare: (left, right) => {
      if (left === undefined || right === undefined) throw createError('compare needs --left <dir> and --right <dir>')
      for (const line of compareRuns(recordedAt(left), recordedAt(right))) say(line)
    },
  }
}
