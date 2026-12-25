/**
 * The two commands the hooks add to the command line. `hooks run <hook>` is what a stub starts,
 * and by hand it rehearses the hook without committing or pushing; `push` runs the steps the
 * configuration lists under `push` and then pushes, so a commit those steps make is part of what
 * the push carries; a push that sends another branch by name is refused before any step runs.
 * A push of the current branch then finds or opens its change request on the host, when
 * `--change-request` or the settings ask for it; any other push opens nothing.
 *
 * @module git-hooks/command
 */

import type { Writable } from 'node:stream'
import type { ProgressSink } from '../progress/terminal'
import type { HookName, HookStep } from './config'
import type { LoadedHooks } from './load'
import type { HookHost, HookRun } from './run'
import type { SkipSources } from './skips'
import { spawn } from 'node:child_process'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { credentialOf } from '../change-requests/credential'
import { readPushFlags } from '../change-requests/flags'
import { gitReader } from '../change-requests/git'
import { untilInterrupted } from '../change-requests/interrupt'
import { openAfterPush, opensChangeRequest } from '../change-requests/push'
import { createTerminal } from '../progress/terminal'
import { asksForHelp, readFlag } from '../runner/overrides'
import { refusal } from '../runner/refusal'
import { GIT_HOOKS, PUSH_STEPS } from './config'
import { loadHooks } from './load'
import { launchOf } from './program'
import { pushedAway, pushedByName, pushedLines, refusedPush, refusedSteps } from './pushed'
import { runHook } from './run'
import { namesOf, skipReason, unknownSkips } from './skips'
import { fullyStaged, gitIn, restage } from './staged'

/** What the command line expects. */
export const HOOKS_USAGE = 'usage: hf hooks run <hook> [--only=<step[,step]>] [--skip=<step[,step]>] [arguments of the hook ...]'

/** What the command line expects. */
export const PUSH_USAGE =
  'usage: hf push [--change-request | --no-change-request] [--base=<branch>] [--title=<text>] [--body-file=<path>] [arguments of git push ...]'

/** Where a command of the hooks runs and writes. */
export interface HooksSession {
  /** The workspace root, absolute. */
  readonly root: string
  /** The stream the step list goes to. */
  readonly sink: ProgressSink
}

/** How a program is started. */
interface StartOptions {
  /** The environment, this process's when none is given. */
  readonly env?: NodeJS.ProcessEnv
  /** Whether the platform shell starts it. */
  readonly shell?: boolean
  /** What it reads on standard input; this process's standard input when none is given. */
  readonly input?: Buffer | null
}

/** A `hooks run` read from the command line. */
interface RunRequest {
  /** The hook. */
  readonly hook: HookName
  /** The arguments Git gave the hook. */
  readonly args: readonly string[]
  /** The steps `--only` names. */
  readonly only: readonly string[]
  /** The steps `--skip` names. */
  readonly skip: readonly string[]
}

// why: a bundler cannot prove that spreading a list has no effect, so the spread sits inside a call it may drop whole
/** The hooks the command line runs by name. */
const RUNNABLE: readonly string[] = /*#__PURE__*/ (() => [...GIT_HOOKS, PUSH_STEPS])()

/** The flags `hooks run` takes. */
const RUN_FLAGS = ['only', 'skip']

/**
 * Reads the arguments of `hooks run`.
 *
 * @param argv - The arguments after `hooks`
 * @returns The hook, Git's arguments and the steps selected or skipped
 * @throws {Error} A refusal for another subcommand, a hook that is not one, or a flag it does not take
 */
function parseRun(argv: readonly string[]): RunRequest {
  const [subcommand, hook, ...rest] = argv
  if (subcommand !== 'run') throw refusal('the hooks are run with hf hooks run <hook>')
  if (hook === undefined || !RUNNABLE.includes(hook)) throw refusal(`name the hook to run: ${RUNNABLE.join(', ')}`)
  const flags: Record<string, readonly string[]> = { only: [], skip: [] }
  const args: string[] = []
  for (const arg of rest) {
    if (!arg.startsWith('--')) {
      args.push(arg)
      continue
    }
    const { name, value } = readFlag(arg)
    if (!RUN_FLAGS.includes(name) || value === true) throw refusal(`hooks run takes --only=<steps> and --skip=<steps>, got ${arg}`)
    flags[name] = namesOf(value)
  }
  return { hook: hook as HookName, args, only: flags['only'] as readonly string[], skip: flags['skip'] as readonly string[] }
}

/**
 * Starts a program from the workspace root on this process's streams.
 *
 * @param root - The workspace root, absolute
 * @param file - The executable, or the command line of a shim
 * @param args - Its arguments
 * @param options - The environment, and whether a shell starts it
 * @returns The exit code, 1 for a program that cannot be started
 */
function started(root: string, file: string, args: readonly string[], options: StartOptions): Promise<number> {
  const { input = null, ...spawnOptions } = options
  return createPromise((resolve) => {
    const child = spawn(file, args, {
      ...spawnOptions,
      cwd: root,
      stdio: input === null ? 'inherit' : ['pipe', 'inherit', 'inherit'],
      windowsHide: true,
    })
    child.on('error', () => resolve(1))
    child.on('close', (code) => resolve(code ?? 1))
    if (input === null) return
    // why: spawned with a pipe for standard input, the child always has a stream there
    const stdin = child.stdin as Writable
    // why: a step that never reads its input may end before it is written, and the broken pipe is no failure of the hook
    stdin.on('error', () => undefined)
    stdin.end(input)
  })
}

/**
 * How the steps of a hook run in this process: each in a child on the terminal, from the
 * workspace root, with the step's variables over the environment.
 *
 * @param session - The workspace root and the stream written to
 * @param input - The bytes every step reads on standard input, or null for this process's standard input
 * @returns The host the runner is given
 */
function processHost(session: HooksSession, input: Buffer | null): HookHost {
  const git = gitIn(session.root)
  return {
    start: (step: HookStep, args) => {
      const launch = launchOf([...step.run, ...args], process, process.platform)
      return started(session.root, launch.file, launch.args, {
        env: { ...process.env, ...step.env },
        shell: launch.shell,
        input,
      })
    },
    now: () => performance.now(),
    terminal: createTerminal(session.sink, process.env),
    fullyStaged: () => fullyStaged(git),
    restage: (before) => restage(git, before),
  }
}

/**
 * Runs the steps of pre-push, each reading on standard input the lines Git wrote to the hook.
 * Where the push carries a branch whose commit is not the one checked out, the steps, which judge
 * the working tree, would judge something other than what reaches the remote: none runs, and the
 * push is refused with a message saying why and how to push. A push of tags, notes or any other
 * ref that is no branch, or of deletions, runs the steps as a push of the commit checked out.
 *
 * @param run - The hook, its steps, Git's arguments and which steps are skipped
 * @param session - The workspace root and the stream written to
 * @returns The exit code: 0 when every step that ran succeeded, 1 otherwise or when the push is refused
 */
async function runPrePush(run: HookRun, session: HooksSession): Promise<number> {
  const input = await pushedLines(process.stdin, run.args)
  const host = processHost(session, input)
  const pushed = pushedAway(input?.toString('utf8') ?? '', gitIn(session.root))
  const running = run.steps.map((step) => step.name).filter((step) => run.skipOf(step) === null)
  // why: where the person left every step out, nothing would judge the working tree, so there is nothing to refuse
  if (pushed.away.length === 0 || running.length === 0) return runHook(run, host)
  host.terminal.line(refusedPush(running, pushed))
  return 1
}

/**
 * Runs the push steps of `hf push`, which commit on the branch checked out. Where the arguments
 * of `git push` send a branch by another name, those commits would stay behind, so none runs and
 * the push is refused with a message saying why and how to push.
 *
 * @param run - The push steps, and which are skipped
 * @param host - Starts each step and writes to the terminal
 * @param pushArgs - The arguments `hf push` hands `git push`
 * @param session - The workspace root and the stream written to
 * @returns The exit code: 0 when every step that ran succeeded, 1 otherwise or when the push is refused
 */
async function runPushSteps(run: HookRun, host: HookHost, pushArgs: readonly string[], session: HooksSession): Promise<number> {
  const pushed = pushedByName(pushArgs, gitIn(session.root))
  const running = run.steps.map((step) => step.name).filter((step) => run.skipOf(step) === null)
  // why: where every push step is left out, nothing commits on the branch checked out, and the pre-push hook judges what Git sends
  if (pushed.away.length === 0 || running.length === 0) return runHook(run, host)
  host.terminal.line(refusedSteps(running, pushed))
  return 1
}

/**
 * Runs the steps a configuration lists under a name, less the ones skipped.
 *
 * @param request - The hook, Git's arguments and the steps selected or skipped
 * @param session - The workspace root and the stream written to
 * @param loaded - The configuration and this clone's preferences
 * @param pushArgs - For the push steps of `hf push`, the arguments it hands `git push`; null otherwise
 * @returns The exit code: 0 when every step that ran succeeded or the hook has none, 1 otherwise
 */
async function runNamed(
  request: RunRequest,
  session: HooksSession,
  loaded: LoadedHooks,
  pushArgs: readonly string[] | null = null
): Promise<number> {
  const { config, local } = loaded
  const host = processHost(session, null)
  const sources: SkipSources = { env: process.env, local, only: request.only, skip: request.skip }
  for (const line of unknownSkips(config, sources)) host.terminal.line(line)
  const steps = config[request.hook] ?? []
  if (steps.length === 0) return 0
  const run: HookRun = { hook: request.hook, steps, args: request.args, skipOf: (step) => skipReason(request.hook, step, sources) }
  if (request.hook === 'pre-push') return runPrePush(run, session)
  return pushArgs === null ? runHook(run, host) : runPushSteps(run, host, pushArgs, session)
}

/**
 * Runs `hooks run <hook>`: the steps of a hook, in order, as the stub of that hook starts them.
 * The steps of pre-push read on standard input the lines Git wrote to the hook; a push of a branch
 * whose commit is not the one checked out runs none of them and is refused, naming each branch
 * and commit, every step not run, and how to push.
 *
 * @param argv - The arguments after `hooks`
 * @param session - The workspace root and the stream written to
 * @returns The exit code: 0 when every step that ran succeeded, 1 otherwise
 * @throws {Error} A refusal for arguments it cannot read or a configuration it cannot load
 *
 * @example Rehearsing a push without the long step
 * ```typescript
 * import { runHooksCommand } from '@hyperfrontend/workspace/git-hooks'
 *
 * const code = await runHooksCommand(['run', 'pre-push', '--skip=pipeline'], { root: process.cwd(), sink: process.stderr })
 * // => 0 when the other steps of pre-push succeeded; the list says pipeline was skipped by --skip
 * ```
 */
export function runHooksCommand(argv: readonly string[], session: HooksSession): Promise<number> {
  const request = parseRun(argv)
  return loadHooks(session.root).then((loaded) => runNamed(request, session, loaded))
}

/**
 * Runs `push`: the configuration's `push` steps, then `git push` with the arguments given. The
 * steps commit on the branch checked out, so a push whose refspec sends another branch by name,
 * such as main from a feature branch, runs no step, pushes nothing and exits with 1. The
 * pre-push hook then runs as on any push, on the commits the push carries. When both succeeded
 * and the push was of the current branch, its change request is found, or opened with
 * `--title`, the text `--body-file` names (`-` is standard input), or the branch's commits, to
 * `--base` or the remote's default branch; one line says which. Asked for help, it prints its
 * usage and runs nothing.
 *
 * @param argv - The arguments after `push`: its own flags, and the rest passed to `git push`
 * @param session - The workspace root and the stream written to
 * @returns The exit code of the first step that failed, else of `git push`, else 1 for a push of another branch or a change request that could not be opened
 * @throws {Error} A refusal for a flag written without its `=`, a flag of a change request on a push that opens none, a body file that cannot be read, or a configuration it cannot load
 *
 * @example Pushing a branch for the first time and opening its pull request
 * ```typescript
 * import { runPushCommand } from '@hyperfrontend/workspace/git-hooks'
 *
 * const code = await runPushCommand(['--set-upstream', 'origin', 'feature', '--change-request', '--body-file=PR.md'], {
 *   root: process.cwd(),
 *   sink: process.stderr,
 * })
 * // => 0 once the push steps succeeded, git pushed, and the line hf push: change request <url> was written
 * ```
 */
export async function runPushCommand(argv: readonly string[], session: HooksSession): Promise<number> {
  if (asksForHelp(argv)) {
    session.sink.write(`${PUSH_USAGE}\n`)
    return 0
  }
  const flags = readPushFlags(argv)
  const { root, sink } = session
  const loaded = await loadHooks(root)
  opensChangeRequest(flags, loaded.config.changeRequests)
  const stepped = await runNamed({ hook: PUSH_STEPS, args: [], only: [], skip: [] }, session, loaded, flags.rest)
  if (stepped !== 0) return stepped
  const pushed = await started(root, 'git', ['push', ...flags.rest], {})
  if (pushed !== 0) return pushed
  const settings = loaded.config.changeRequests
  return untilInterrupted((signal) =>
    openAfterPush({
      flags,
      settings,
      git: gitReader(root),
      variables: process.env,
      credential: (origin) => credentialOf(root, origin, { signal, patienceMs: settings?.credentialTimeoutMs }),
      say: (line) => void sink.write(`${line}\n`),
    })
  )
}
