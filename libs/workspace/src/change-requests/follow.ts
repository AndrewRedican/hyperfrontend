/**
 * Following a commit's run on the run-state service: the run is chosen among the commit's runs,
 * a change request's own first, and its newest attempt is read every five seconds until it is
 * over. Before any run exists, the host's queued runs say whether one is coming.
 *
 * @module change-requests/follow
 */

import type { ChangeRequest } from '@hyperfrontend/forge'
import type { AttemptState, RunSummary } from '@hyperfrontend/forge/runs'
import type { RunStateClient } from '@hyperfrontend/forge/runs/client'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { createReport, exitOf, isOver, runLine } from './report'

/** What is followed. */
export interface Followed {
  /** The run-state client of the repository. */
  readonly client: Pick<RunStateClient, 'runs' | 'queued' | 'attemptSince'>
  /** The commit, whole. */
  readonly commit: string
  /** The branch's open change request, or null. */
  readonly change: ChangeRequest | null
  /** Whether the state is printed once, without polling. */
  readonly once: boolean
}

/** Where following writes and how it waits. */
export interface FollowDeps {
  /** Writes a line of the run. */
  readonly say: (line: string) => void
  /** Writes a line of the command's own. */
  readonly note: (line: string) => void
  /** The clock, in milliseconds. */
  readonly now: () => number
  /** Waits until the next read; answers false when the wait was interrupted. */
  readonly pause: (ms: number) => Promise<boolean>
  /** Aborted once following is interrupted, as Ctrl-C does: what is read after that is not acted on. */
  readonly signal: AbortSignal
}

/** How long between two reads, matching the service's cache. */
export const POLL_MS = 5000

/** How long a commit may go without a run or a queued run before following gives up. */
export const PATIENCE_MS = 30 * 60 * 1000

/** How many reads in a row may fail. */
const MAX_FAILURES = 3

/** The exit code of an interruption. */
export const INTERRUPTED = 130

/** Reads once, saying why a read failed and counting the failures in a row; null for a read that failed, so it reads nothing null. */
type Tried = <T extends object>(read: () => Promise<T>) => Promise<T | null>

/** What both halves of following share. */
interface Following extends FollowDeps {
  /** What is followed. */
  readonly followed: Followed
  /** Reads once. */
  readonly tried: Tried
  /** How many reads in a row failed. */
  readonly failures: () => number
}

/**
 * Every run of a commit, page after page.
 *
 * @param client - The run-state client
 * @param commit - The commit whose runs are listed
 * @param after - Where the page starts, or null for the first
 * @returns Every run of the commit, in the order the pages list them
 */
async function runsOf(client: Followed['client'], commit: string, after: string | null = null): Promise<readonly RunSummary[]> {
  const page = await client.runs(after === null ? { commit } : { commit, after })
  return page.next === null ? page.runs : [...page.runs, ...(await runsOf(client, commit, page.next))]
}

/**
 * The run to follow: the change request's own, else a main run, else any, the newest of them.
 *
 * @param runs - The commit's runs
 * @param change - The branch's change request, or null
 * @returns The run, or null where the commit has none
 *
 * @example A commit with a push run and its pull request's run
 * ```typescript
 * chosenRun(runs, { ...change, id: '42' }) // => the newest run of kind change whose header names change 42
 * ```
 */
export function chosenRun(runs: readonly RunSummary[], change: ChangeRequest | null): RunSummary | null {
  const pools = [
    change === null ? [] : runs.filter((run) => run.kind === 'change' && run.header.change?.id === change.id),
    runs.filter((run) => run.kind === 'main'),
    runs,
  ]
  const pool = pools.find((runs) => runs.length > 0)
  if (pool === undefined) return null
  return [...pool].sort((a, b) => b.header.startedAt - a.header.startedAt || b.ref.attempt - a.ref.attempt)[0] as RunSummary
}

/**
 * Waits for the commit's run, saying once what the host has queued for it.
 *
 * @param following - The client, the commit, where lines go and how reads are tried
 * @returns The run, or the exit code that ends the command
 */
async function runOf(following: Following): Promise<RunSummary | number> {
  const { followed, tried, failures, say, note, now, pause, signal } = following
  const { client, commit, change, once } = followed
  const sha = commit.slice(0, 7)
  const waiting = createSet<string>()
  let seen = now()
  for (;;) {
    const runs = await tried(() => runsOf(client, commit))
    if (signal.aborted) return INTERRUPTED
    const run = runs === null ? null : chosenRun(runs, change)
    if (run !== null) return run
    const queued = runs === null ? null : await tried(() => client.queued())
    if (signal.aborted) return INTERRUPTED
    if (queued !== null) {
      const mine = queued.find((each) => each.commit === commit)
      if (mine !== undefined) seen = now()
      const line =
        mine === undefined
          ? `waiting: no run of ${sha} yet`
          : `waiting: ${mine.workflow} queued on the host since ${createDate(mine.queuedAt).toISOString()}`
      if (!waiting.has(line)) say(line)
      waiting.add(line)
    }
    if (once || failures() >= MAX_FAILURES) return 2
    if (now() - seen >= PATIENCE_MS) {
      note(`hf watch: no run of ${sha} started in 30 minutes`)
      return 2
    }
    if (!(await pause(POLL_MS))) return INTERRUPTED
  }
}

/**
 * Reads the run's attempt until it is over, printing each change.
 *
 * @param run - The run chosen
 * @param following - The client, where lines go and how reads are tried
 * @returns The exit code that ends the command
 */
async function attemptOf(run: RunSummary, following: Following): Promise<number> {
  const { followed, tried, failures, say, pause, signal } = following
  const { ref } = run
  const report = createReport(say)
  let tag: string | null = null
  say(runLine(run))
  for (;;) {
    const answer = await tried(async () => {
      const since = await followed.client.attemptSince(ref, tag)
      if (since.changed && since.state === null)
        throw createError(`the run-state service holds no attempt ${ref.attempt} of run ${ref.run}`)
      return since
    })
    // why: an attempt seen ending after Ctrl-C would otherwise answer its own outcome for a command the user stopped
    if (signal.aborted) return INTERRUPTED
    if (answer !== null && answer.changed) {
      const state = answer.state as AttemptState
      tag = answer.tag
      report.update(state)
      if (isOver(state)) {
        report.end(state)
        return exitOf(state)
      }
    }
    if (failures() >= MAX_FAILURES || (followed.once && answer === null)) return 2
    if (followed.once) return 3
    if (!(await pause(POLL_MS))) return INTERRUPTED
  }
}

/**
 * Follows a commit's run until it is over, or prints it once.
 *
 * @param followed - The client, the commit, the change request and whether to poll
 * @param deps - Where lines go, the clock and the wait
 * @returns 0 for a success; 1 for another outcome or an abandoned attempt; 2 for no run or failed reads; 3 for an attempt not over under `once`; 130 when interrupted, whatever a read in flight then answers
 *
 * @example Following the run of the last pushed commit
 * ```typescript
 * const code = await follow(
 *   { client, commit: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678', change: null, once: false },
 *   { say: console.log, note: console.error, now: Date.now, pause: (ms) => pauseFor(ms, signal), signal }
 * )
 * // => 0 once the run succeeded, after its lines
 * ```
 */
export async function follow(followed: Followed, deps: FollowDeps): Promise<number> {
  let failures = 0
  const tried: Tried = async (read) => {
    try {
      const value = await read()
      failures = 0
      return value
    } catch (error) {
      failures += 1
      deps.note(`hf watch: ${error instanceof Error ? error.message : String(error)}`)
      return null
    }
  }
  const following: Following = { ...deps, followed, tried, failures: () => failures }
  const run = await runOf(following)
  return typeof run === 'number' ? run : attemptOf(run, following)
}
