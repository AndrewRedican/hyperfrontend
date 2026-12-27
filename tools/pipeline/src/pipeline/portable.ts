/**
 * The outputs that must be the same bytes on every platform. A task that builds one records the
 * digest of each of its files in the directory its leg hands it, the leg keeps the record in the
 * task's result, and once the legs have ended their records are compared with each other: a
 * deliberate change passes, since every leg builds it, and a platform that builds other bytes
 * fails the run. A task that kept an earlier run's outcome is compared by what it recorded there.
 *
 * @module pipeline/portable
 */

import type { RunOutcome } from './execute'
import type { Environment, PortableOutputs, RunResults } from './model'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { entries, fromEntries, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { compareText } from '@hyperfrontend/workspace/graph'
import { taskLogPath } from '@hyperfrontend/workspace/progress'
import { Outcome } from './model'

/** The variable that names, to a task of a leg, the directory its records go to: absolute, and not yet created. */
export const PORTABLE_VARIABLE = 'HF_PIPELINE_PORTABLE'

/** Where the job that always runs leaves what the comparison came to, workspace-relative, for the step that ends the attempt. */
export const PORTABLE_VERDICT = '.hf/pipeline/portable.json'

/** The extension of a record: the output's name before it, the digest of each file by path inside. */
const RECORD_EXTENSION = '.json'

/** One output as one leg built it. */
export interface PortableRecord {
  /** The leg that built it. */
  readonly environment: Environment
  /** The task that built it. */
  readonly task: string
  /** The output's name. */
  readonly name: string
  /** The SHA-256 of each file of the output, by path. */
  readonly digests: Readonly<Record<string, string>>
}

/** What comparing the legs' records says. */
export interface PortableAgreement {
  /** Whether no output was built to other bytes on another leg. */
  readonly passed: boolean
  /** How many outputs more than one leg built, which alone can be compared. */
  readonly compared: number
  /** What it says, a line or more for each output. */
  readonly lines: readonly string[]
}

/** The records of a run, as far as they could be read. */
export interface RunRecords {
  /** What each leg's tasks recorded, here or in the run they really ran in. */
  readonly records: readonly PortableRecord[]
  /** A line for each earlier run that could not be read. */
  readonly lines: readonly string[]
}

/** What the comparison of a run came to, as the job that always runs leaves it for the run's state. */
export interface PortableVerdict {
  /** Whether no output was built to other bytes on another leg. */
  readonly passed: boolean
  /** How many outputs more than one leg built. */
  readonly compared: number
  /** When the comparison started, epoch milliseconds. */
  readonly startedAt: number
  /** When it ended, epoch milliseconds. */
  readonly endedAt: number
}

/** Reads the results an earlier run's leg left, or rejects with why they cannot be read. */
export type ReadEarlierResults = (run: number, environment: Environment) => Promise<RunResults>

/**
 * The directory a task's records go to.
 *
 * @param task - The task's id
 * @param portableDirectory - The directory every task's records lie under, workspace-relative and POSIX
 * @returns The path, workspace-relative and POSIX
 */
export function portablePathOf(task: string, portableDirectory: string): string {
  // why: a task's records lie where its log would, named as the log is, so a task id reaches a path one way only
  return taskLogPath(task, portableDirectory).slice(0, -'.log'.length)
}

/**
 * A task's outcome with the outputs it recorded, where it succeeded and left any.
 *
 * @param outcome - What the task ended as
 * @param directory - The directory the task was handed, absolute
 * @returns The outcome, with `portable` where the directory holds a record
 */
export function withPortable(outcome: RunOutcome, directory: string): RunOutcome {
  if (outcome.outcome !== Outcome.Success || !existsSync(directory)) return outcome
  const records = readdirSync(directory)
    .filter((file) => file.endsWith(RECORD_EXTENSION))
    .sort(compareText)
  if (records.length === 0) return outcome
  const portable: PortableOutputs = fromEntries(
    records.map((file) => [
      file.slice(0, -RECORD_EXTENSION.length),
      parse(readFileSync(join(directory, file), 'utf8')) as Readonly<Record<string, string>>,
    ])
  )
  return { ...outcome, portable }
}

/**
 * The records a leg's results hold, of every task or of the tasks named.
 *
 * @param results - What the leg left
 * @param tasks - The ids of the tasks whose records are wanted, or null for every task
 * @returns One record for each output of each such task
 */
function recordsOf(results: RunResults, tasks: ReadonlySet<string> | null): PortableRecord[] {
  return results.tasks
    .filter((task) => tasks === null || tasks.has(task.id))
    .flatMap((task) =>
      entries(task.portable ?? {}).map(([name, digests]) => ({ environment: results.environment, task: task.id, name, digests }))
    )
}

/**
 * The records of a run: what each leg's tasks recorded, and for the tasks that kept an earlier
 * run's outcome, what they recorded in the run they really ran in. An earlier run that cannot be
 * read is said in a line and adds nothing.
 *
 * @param legs - What each leg of the run left
 * @param readEarlier - Reads the results an earlier run's leg left
 * @returns The records, and a line for each earlier run that could not be read
 */
export async function portableRecords(legs: readonly RunResults[], readEarlier: ReadEarlierResults): Promise<RunRecords> {
  const records: PortableRecord[] = []
  const lines: string[] = []
  for (const leg of legs) {
    records.push(...recordsOf(leg, null))
    const runs = [...createSet(leg.tasks.flatMap((task) => (typeof task.inherited?.run === 'number' ? [task.inherited.run] : [])))]
    for (const run of runs) {
      const inherited = createSet(leg.tasks.filter((task) => task.inherited?.run === run).map((task) => task.id))
      try {
        records.push(...recordsOf(await readEarlier(run, leg.environment), inherited))
      } catch (error) {
        lines.push(
          `what run ${run} recorded on ${leg.environment} cannot be read, so its tasks are not compared: ${(error as Error).message}`
        )
      }
    }
  }
  return { records, lines }
}

/**
 * Compares one output as the legs built it.
 *
 * @param title - The task and the output's name
 * @param built - The output's record of each leg that built it
 * @returns Whether every leg built the same bytes, with the files that differ where one did not
 */
function compareOutput(title: string, built: readonly PortableRecord[]): PortableAgreement {
  const legs = built.map((record) => record.environment).join(', ')
  if (built.length === 1) return { passed: true, compared: 0, lines: [`${title}: only ${legs} built it, so there is nothing to compare`] }
  const paths = [...createSet(built.flatMap((record) => keys(record.digests)))].sort(compareText)
  const differing = paths.filter((path) => createSet(built.map((record) => record.digests[path])).size > 1)
  if (differing.length === 0) return { passed: true, compared: 1, lines: [`${title}: ${paths.length} files, the same bytes on ${legs}`] }
  return {
    passed: false,
    compared: 1,
    lines: [
      `${title}: not the same bytes on ${legs}`,
      ...differing.map(
        (path) => `  ${path}: ${built.map((record) => `${record.environment} ${record.digests[path] ?? 'absent'}`).join(', ')}`
      ),
    ],
  }
}

/**
 * Compares what the legs recorded: an output passes when every leg that built it built the same
 * bytes, and an output one leg alone built has nothing to be compared with.
 *
 * @param records - The records of every leg
 * @returns Whether every output agrees and how many could be compared, with a line for each output and one for each file that differs
 */
export function comparePortable(records: readonly PortableRecord[]): PortableAgreement {
  if (records.length === 0) {
    return { passed: true, compared: 0, lines: ['No task recorded an output that must be the same on every platform'] }
  }
  const titleOf = (record: PortableRecord): string => `${record.task} ${record.name}`
  const compared = [...createSet(records.map(titleOf))].sort(compareText).map((title) =>
    compareOutput(
      title,
      records.filter((record) => titleOf(record) === title)
    )
  )
  return {
    passed: compared.every((output) => output.passed),
    compared: compared.reduce((total, output) => total + output.compared, 0),
    lines: compared.flatMap((output) => output.lines),
  }
}
