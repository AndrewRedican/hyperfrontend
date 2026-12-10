/* lint-disable workspace/lib-require-jsdoc-example */
import type { ServiceClock, ServiceEvent } from '@hyperfrontend/server'
import { spawn } from 'node:child_process'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'

/** A child as `endChild` uses it: its pid, whether it has ended, how it is signalled, and its `close` event. */
export interface EndableChild {
  /** Its process id, or `undefined` for one that never spawned. */
  readonly pid?: number | undefined
  /** Its exit code once it has exited, else `null`. */
  readonly exitCode: number | null
  /** The signal it was ended by, else `null`. */
  readonly signalCode: NodeJS.Signals | null
  /** Sends it a signal. */
  kill(signal: NodeJS.Signals): boolean
  /** Listens once for its `close`. */
  once(event: 'close', listener: () => void): unknown
}

/** How a child is ended. */
export interface EndDeps {
  /** The platform the child was spawned for. */
  readonly platform: NodeJS.Platform
  /** Ends a process and its descendants on Windows, resolving once the attempt is over. */
  readonly killTree: (pid: number) => Promise<void>
  /** The timers. */
  readonly clock: ServiceClock
  /** Where a child that outlives its tree kill is reported. */
  readonly report: (event: ServiceEvent) => void
}

// note: How long a child is given after it was told to end, before it is killed or reported: the transport spike measured a stopped child ignoring SIGTERM.
export const KILL_GRACE_MS = 2000

/**
 * Ends a child the platform's own way, once. Off Windows it is sent `SIGTERM`, then `SIGKILL` 2 s later unless it has closed. On Windows
 * its whole tree is killed, since ending the launcher would leave the real Git and its `pack-objects` running, and a child still open 2 s
 * after that is reported `child-unkillable`.
 *
 * @param child - The Git child to end, or a stand-in with its members.
 * @param deps - The platform, the tree kill, the timers and the report.
 */
export function endChild(child: EndableChild, deps: EndDeps): void {
  if (child.exitCode !== null || child.signalCode !== null) return
  let closed = false
  child.once('close', () => {
    closed = true
  })
  if (deps.platform === 'win32') {
    void deps.killTree(child.pid as number).then(() => {
      deps.clock.setTimeout(() => {
        if (!closed) deps.report({ type: 'failure', code: 'child-unkillable', name: 'Error', method: null, route: null, path: null })
      }, KILL_GRACE_MS)
    })
    return
  }
  child.kill('SIGTERM')
  const timer = deps.clock.setTimeout(() => child.kill('SIGKILL'), KILL_GRACE_MS)
  child.once('close', () => deps.clock.clearTimeout(timer))
}

/**
 * Builds the default tree kill: `taskkill.exe /PID <pid> /T /F` from the system's own directory, spawned with an argument array. The
 * system's directory is the child environment's `SystemRoot`, with no fallback: without it the spawn fails, the kill resolves, and the
 * child that is left is reported.
 *
 * @param systemRoot - The `SystemRoot` of the children's environment.
 * @returns The tree kill, which resolves once `taskkill` has closed or failed to spawn.
 */
export function defaultKillTree(systemRoot: string | undefined): (pid: number) => Promise<void> {
  return (pid) =>
    createPromise<void>((resolve) => {
      const killer = spawn(`${systemRoot}\\System32\\taskkill.exe`, ['/PID', `${pid}`, '/T', '/F'], { stdio: 'ignore', windowsHide: true })
      killer.once('error', () => undefined)
      killer.once('close', () => resolve())
    })
}
