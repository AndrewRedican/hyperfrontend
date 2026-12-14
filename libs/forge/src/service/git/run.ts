/* lint-disable workspace/lib-require-jsdoc-example */
import type { ChildProcess } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import type { DataLayout } from '../data-dir'
import type { EndDeps } from './end'
import type { ConfigPair, OutboundRoute } from './env'
import { spawn } from 'node:child_process'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { endChild, signalProcessGroup } from './end'
import { childEnvironment } from './env'

/** One Git call, as every caller states it. */
export interface GitCall {
  /** Git's arguments, after the command and its leading arguments. Never a shell: each is one argument. */
  readonly args: readonly string[]
  /** The id of the repository the call names, counted among its calls in flight and refused before it spawns while it closes; `null` for none. */
  readonly repository: string | null
  /** The checked `Git-Protocol` of a transport call. */
  readonly protocol?: string | null
  /** Whether the call contacts a remote, which alone gets the outbound route. */
  readonly outbound?: boolean
  /** Configuration pairs of the call's own, after the instance's. */
  readonly pairs?: readonly ConfigPair[]
}

/** A streamed call: its output a stream for the transport or `raw`. */
export interface StreamedCall extends GitCall {
  /** Whether the child's input is piped, for a request body. */
  readonly input: boolean
}

/** A buffered call: bounded in time and in output. */
export interface BufferedCall extends GitCall {
  /** The longest it may run, in milliseconds; past it the child is ended and the call rejects. */
  readonly timeoutMs: number
  /** The most bytes of standard output kept. */
  readonly capBytes: number
  /** Past the cap: `reject` (the default) ends the child and rejects; `truncate` ends it and resolves with the output cut at the cap. */
  readonly onCap?: 'reject' | 'truncate'
  /** Whether the last 2,000 bytes of standard error are kept, as background work keeps them; ignored when omitted. */
  readonly keepStderr?: boolean
  /** Bytes written to the child's input; none when omitted. */
  readonly input?: Uint8Array
  /** Ends the child and rejects the call with `git-aborted` once it aborts, as a turn told to stop does; a call given one that has aborted spawns nothing. */
  readonly signal?: AbortSignal
}

/** What a buffered call resolves to. */
export interface GitResult {
  /** The exit code, or `null` for a child a signal ended. */
  readonly code: number | null
  /** The standard output, whole or cut at the cap. */
  readonly stdout: Buffer
  /** Whether the output was cut at the cap. */
  readonly truncated: boolean
  /** The last 2,000 bytes of standard error, when kept; empty otherwise. */
  readonly stderr: string
}

/** Every Git process of an instance goes through this. */
export interface GitRunner {
  /** Runs a buffered call. */
  run(call: BufferedCall): Promise<GitResult>
  /** Spawns a streamed call for the transport and `raw`: standard error ignored, the input piped when asked. */
  spawn(call: StreamedCall): ChildProcess
  /** Ends a child the platform's own way. */
  end(child: ChildProcess): void
  /** The calls naming a repository whose child still runs. */
  inFlight(repository: string): number
  /** Marks a repository closing: every call naming it is refused before it spawns, for the life of the process unless reopened. */
  close(repository: string): void
  /** Takes a closing mark away, when a deletion did not go ahead. */
  reopen(repository: string): void
  /** Whether a repository is closing. */
  closing(repository: string): boolean
}

/** What the runner is built from. */
export interface GitRunnerDeps extends Omit<EndDeps, 'signalGroup'> {
  /** Sends a signal to the group a child leads, off Windows; the system's own when omitted. */
  readonly signalGroup?: EndDeps['signalGroup']
  /** The command and the arguments before Git's own. */
  readonly command: readonly [string, ...string[]]
  /** The data directory's layout. */
  readonly layout: DataLayout
  /** The service's own environment. */
  readonly inherited: Readonly<Record<string, string | undefined>>
  /** The route of calls that contact a remote. */
  readonly outbound: OutboundRoute
}

// note: The standard error a background call keeps, for its record of a failure.
const STDERR_KEPT = 2000

/**
 * Tells whether an error is the refusal of a call naming a repository that is closing.
 *
 * @param error - Anything thrown.
 * @returns `true` for that refusal.
 */
export function isRepositoryClosing(error: unknown): boolean {
  return error instanceof Error && error.message === 'repository-closing'
}

/**
 * Builds the one way an instance runs Git: an argument array and no shell, the children's home as the working directory, an environment
 * built and never inherited, each call that names a repository counted while its child runs. Off Windows each child leads a process group
 * of its own, which is what ending it signals.
 *
 * @param deps - The command, the layout, the service's environment, the outbound route, and how a child is ended.
 * @returns The runner every Git call of the instance goes through.
 */
export function createGitRunner(deps: GitRunnerDeps): GitRunner {
  const running = createMap<string, number>()
  const closingIds = createSet<string>()
  const [command, ...leading] = deps.command
  const ending: EndDeps = { ...deps, signalGroup: deps.signalGroup ?? signalProcessGroup }
  const start = (call: GitCall, stdio: readonly ['pipe' | 'ignore', 'pipe', 'pipe' | 'ignore']): ChildProcess => {
    if (call.repository !== null && closingIds.has(call.repository)) throw createError('repository-closing')
    const child = spawn(command, [...leading, ...call.args], {
      cwd: deps.layout.gitHome,
      env: childEnvironment({
        platform: deps.platform,
        layout: deps.layout,
        inherited: deps.inherited,
        protocol: call.protocol ?? null,
        outbound: call.outbound === true ? deps.outbound : null,
        pairs: call.pairs ?? [],
      }),
      stdio: [...stdio],
      windowsHide: true,
      // why: off Windows a child leads a process group of its own, so ending it ends what it started too: a fetch's remote helper, a gc's repack
      detached: deps.platform !== 'win32',
    })
    const { repository } = call
    if (repository !== null) {
      running.set(repository, (running.get(repository) ?? 0) + 1)
      child.once('close', () => running.set(repository, (running.get(repository) as number) - 1))
    }
    return child
  }
  const end = (child: ChildProcess): void => endChild(child, ending)
  const run = (call: BufferedCall): Promise<GitResult> =>
    createPromise<GitResult>((resolve, reject) => {
      if (call.signal?.aborted === true) throw createError('git-aborted')
      const child = start(call, [call.input === undefined ? 'ignore' : 'pipe', 'pipe', call.keepStderr === true ? 'pipe' : 'ignore'])
      const output = child.stdout as Readable
      const chunks: Buffer[] = []
      let size = 0
      let stderr = ''
      let settled = false
      const settle = (outcome: () => void): void => {
        if (settled) return
        settled = true
        deps.clock.clearTimeout(timer)
        call.signal?.removeEventListener('abort', abort)
        // why: output can still arrive after a cap or a time limit settled the call; the stream keeps flowing without the listener, so the child drains and exits
        output.off('data', collect)
        outcome()
      }
      const timer = deps.clock.setTimeout(() => {
        end(child)
        settle(() => reject(createError('git-timed-out')))
      }, call.timeoutMs)
      const collect = (chunk: Buffer): void => {
        size += chunk.length
        chunks.push(chunk)
        if (size <= call.capBytes) return
        end(child)
        const stdout = Buffer.concat(chunks).subarray(0, call.capBytes)
        settle(() =>
          call.onCap === 'truncate' ? resolve({ code: null, stdout, truncated: true, stderr }) : reject(createError('git-output-too-large'))
        )
      }
      const abort = (): void => {
        end(child)
        settle(() => reject(createError('git-aborted')))
      }
      call.signal?.addEventListener('abort', abort, { once: true })
      output.on('data', collect)
      child.stderr?.on('data', (chunk: Buffer) => {
        stderr = `${stderr}${chunk.toString('utf8')}`.slice(-STDERR_KEPT)
      })
      child.once('error', (error) => settle(() => reject(error)))
      child.once('close', (code: number | null) => settle(() => resolve({ code, stdout: Buffer.concat(chunks), truncated: false, stderr })))
      if (call.input !== undefined) {
        const stdin = child.stdin as Writable
        stdin.on('error', () => undefined)
        stdin.end(call.input)
      }
    })
  return freeze({
    run,
    spawn: (call: StreamedCall) => start(call, [call.input ? 'pipe' : 'ignore', 'pipe', 'ignore']),
    end,
    inFlight: (repository: string) => running.get(repository) ?? 0,
    close: (repository: string) => {
      closingIds.add(repository)
    },
    reopen: (repository: string) => {
      closingIds.delete(repository)
    },
    closing: (repository: string) => closingIds.has(repository),
  })
}
