/**
 * `hf watch`: follows the run of a branch's last pushed commit, or of a commit named, on the
 * run-state service `hooks.config.ts` names, and prints one line per change until it is over.
 * The branch's change request, where the host has one, says which of the commit's runs is its own.
 *
 * @module change-requests/watch
 */

import type { ChangeRequest } from '@hyperfrontend/forge'
import type { RunStateFetch } from '@hyperfrontend/forge/runs/client'
import type { ChangeRequestSettings } from '../git-hooks/config'
import type { FollowDeps } from './follow'
import type { GitRead } from './git'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as pauseUntil } from 'node:timers/promises'
import { runStateClient } from '@hyperfrontend/forge/runs/client'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createPromise, promiseRace } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { HOOKS_CONFIG, loadHooks } from '../git-hooks/load'
import { readFlag } from '../runner/overrides'
import { refusal } from '../runner/refusal'
import { credentialOf } from './credential'
import { follow, INTERRUPTED } from './follow'
import { gitReader, pushRemoteOf } from './git'
import { changeRequestsAt } from './host'

/** What the command line expects. */
export const WATCH_USAGE = 'usage: hf watch [--branch=<branch>] [--commit=<sha>] [--once]'

/** Where `hf watch` runs and writes. */
export interface WatchSession {
  /** The workspace root, absolute. */
  readonly root: string
  /** Writes a line of the run. */
  readonly say: (line: string) => void
  /** Writes a line of the command's own. */
  readonly note: (line: string) => void
}

/** What `hf watch` was asked. */
interface WatchRequest {
  /** The branch named, or null for the current one. */
  readonly branch: string | null
  /** The commit named, or null for the branch's last pushed one. */
  readonly commit: string | null
  /** Whether the state is printed once. */
  readonly once: boolean
}

/** The commit a branch was last pushed at. */
interface Pushed {
  /** The commit, or the empty text where the branch has none. */
  readonly commit: string
  /** How many local commits are not pushed. */
  readonly ahead: number
}

/** The clock, the wait and the interruption a watch runs with. */
export type WatchDeps = Pick<FollowDeps, 'now' | 'pause' | 'signal'>

/** The exit code of a watch that found nothing to follow. */
const NOTHING = 2

/**
 * Reads the arguments of `hf watch`.
 *
 * @param argv - The arguments after `watch`
 * @returns The branch, the commit and whether to poll
 * @throws {Error} A refusal for an argument it does not take
 */
function parseWatch(argv: readonly string[]): WatchRequest {
  const request = { branch: null as string | null, commit: null as string | null, once: false }
  for (const arg of argv) {
    // how: a positional argument reads as a flag of no name, which nothing takes
    const { name, value } = arg.startsWith('--') ? readFlag(arg) : { name: '', value: true }
    if (name === 'once' && value === true) request.once = true
    else if ((name === 'branch' || name === 'commit') && typeof value === 'string' && value !== '') request[name] = value
    else throw refusal(`watch takes --branch=<branch>, --commit=<sha> and --once, got ${arg}`)
  }
  return request
}

/**
 * The open change request of a branch, found as `hf push` finds the host; none where anything
 * on the way is missing or fails, or once the watch is interrupted.
 *
 * @param git - Asks the repository
 * @param branch - The branch whose change request is looked for
 * @param settings - The settings of `hooks.config.ts`
 * @param root - The repository, absolute
 * @param signal - Aborted once the watch is interrupted: the credential helper is ended and the host's answer is not waited for
 * @returns The change request, or null
 */
async function changeOf(
  git: GitRead,
  branch: string,
  settings: ChangeRequestSettings,
  root: string,
  signal: AbortSignal
): Promise<ChangeRequest | null> {
  const remote = pushRemoteOf(git, branch)
  if (remote === null) return null
  const reach = { hosts: settings.hosts, variables: process.env, credential: (origin: string) => credentialOf(root, origin, { signal }) }
  const found = changeRequestsAt(git(['remote', 'get-url', '--push', remote]), reach).then(({ value: changes }) =>
    changes === null ? null : changes.find(branch).catch(() => null)
  )
  // how: the adapter's requests take no signal, so an interruption stops the wait for them instead
  const interrupted = createPromise<null>((resolve) => signal.addEventListener('abort', () => resolve(null), { once: true }))
  return promiseRace([found, interrupted])
}

/**
 * The whole id of the commit a watch names, which may be short or in capitals.
 *
 * @param git - Asks the repository
 * @param named - The commit as it was named
 * @returns The commit's whole id in lower case, or the empty text where the repository holds no such commit
 */
function commitOf(git: GitRead, named: string): string {
  return git(['rev-parse', '--verify', '--quiet', '--end-of-options', `${named}^{commit}`])
}

/**
 * The commit a branch was last pushed at, and how many local commits it is ahead.
 *
 * @param git - Asks the repository
 * @param branch - The branch whose last push is looked for
 * @returns The commit, the empty text where the branch has none, and the local commits not pushed
 */
function pushedOf(git: GitRead, branch: string): Pushed {
  const remote = pushRemoteOf(git, branch)
  const local = git(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}^{commit}`])
  const pushed = remote === null ? '' : git(['rev-parse', '--verify', '--quiet', `refs/remotes/${remote}/${branch}^{commit}`])
  // how: a branch with a push remote is a local branch, so only the copy of what was pushed can be missing
  if (pushed === '') return { commit: local, ahead: 0 }
  return { commit: pushed, ahead: +git(['rev-list', '--count', `${pushed}..${local}`]) }
}

/**
 * Runs `hf watch` with the clock and the wait given.
 *
 * @param argv - The arguments after `watch`
 * @param session - The workspace root and where lines go
 * @param deps - The clock, the wait and the interruption
 * @returns The exit code, as `follow` answers it, 2 where there is nothing to follow, or 130 once interrupted
 * @throws {Error} A refusal for an argument it does not take, or a configuration it cannot load
 *
 * @example Printing the state of a commit's run once, named by its short id, with the system clock
 * ```typescript
 * declare const session: WatchSession
 *
 * const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()
 * await watchWith(['--once', `--commit=${commit}`], session, { now: Date.now, pause: async () => true, signal: new AbortController().signal })
 * // => 3 while the run goes, after its lines
 * ```
 */
export async function watchWith(argv: readonly string[], session: WatchSession, deps: WatchDeps): Promise<number> {
  const request = parseWatch(argv)
  const { root, say, note } = session
  const settings = existsSync(join(root, HOOKS_CONFIG)) ? (await loadHooks(root)).config.changeRequests : undefined
  const runState = settings?.runState
  if (settings === undefined || runState === undefined) {
    note('hf watch: no run-state service: set changeRequests.runState in hooks.config.ts')
    return NOTHING
  }
  const git = gitReader(root)
  const branch = request.branch ?? (git(['symbolic-ref', '--quiet', '--short', 'HEAD']) || null)
  if (request.commit === null && branch === null) {
    note('hf watch: no branch to watch: name one with --branch=<branch>, or a commit with --commit=<sha>')
    return NOTHING
  }
  const pushed = request.commit === null ? pushedOf(git, branch as string) : { commit: commitOf(git, request.commit), ahead: 0 }
  if (pushed.commit === '') {
    note(request.commit === null ? `hf watch: no commit of ${branch} to watch` : `hf watch: no commit ${request.commit} in this repository`)
    return NOTHING
  }
  if (pushed.ahead > 0) say(`watching ${pushed.commit.slice(0, 7)}, the last pushed; ${pushed.ahead} local commits are not pushed`)
  const { origin, tenant, host } = runState
  const { signal } = deps
  const change = branch === null ? null : await changeOf(git, branch, settings, root, signal)
  if (signal.aborted) return INTERRUPTED
  // why: a read in flight when Ctrl-C comes is ended with it, so the command does not wait for its answer
  const fetch: RunStateFetch = (address, init) =>
    globalThis.fetch(address, { ...init, signal: AbortSignal.any([signal, init.signal].filter((each) => each !== undefined)) })
  return follow(
    {
      client: runStateClient({ service: origin, tenant, host, audience: origin, ciHost: null }, { fetch }),
      commit: pushed.commit,
      change,
      once: request.once,
    },
    { say, note, ...deps }
  )
}

/**
 * Runs `hf watch`: follows a commit's run, polling every five seconds, until it is over; Ctrl-C
 * ends it quietly with 130, without waiting for a read or a credential helper in flight.
 *
 * @param argv - The arguments after `watch`
 * @param session - The workspace root and where lines go
 * @returns The exit code
 * @throws {Error} A refusal for an argument it does not take, or a configuration it cannot load
 *
 * @example Following the run of the branch just pushed
 * ```typescript
 * await runWatchCommand([], { root: process.cwd(), say: console.log, note: console.error })
 * // => 0 once the run succeeded
 * ```
 */
export async function runWatchCommand(argv: readonly string[], session: WatchSession): Promise<number> {
  const interrupted = new AbortController()
  const stop = (): void => interrupted.abort()
  // why: a line written after Ctrl-C would land after the shell's prompt
  const quiet = (write: (line: string) => void) => (line: string) => {
    if (!interrupted.signal.aborted) write(line)
  }
  process.once('SIGINT', stop)
  try {
    return await watchWith(
      argv,
      { root: session.root, say: quiet(session.say), note: quiet(session.note) },
      { now: dateNow, pause: (ms) => pauseUntil(ms, true, { signal: interrupted.signal }).catch(() => false), signal: interrupted.signal }
    )
  } finally {
    process.off('SIGINT', stop)
  }
}
