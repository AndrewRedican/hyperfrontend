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
  /** Ends a process and its descendants on Windows, settling once the attempt is over. */
  readonly killTree: (pid: number) => Promise<void>
  /** The timers. */
  readonly clock: ServiceClock
  /** Where a child that outlives every way of ending it is reported. */
  readonly report: (event: ServiceEvent) => void
}

// note: How long a child is given after it was told to end, before it is killed or reported: the transport spike measured a stopped child ignoring SIGTERM.
export const KILL_GRACE_MS = 2000

/**
 * Ends a child the platform's own way, once. Off Windows it is sent `SIGTERM`, then `SIGKILL` 2 s later unless it has closed. On Windows
 * its whole tree is killed, since ending the launcher would leave the real Git and its `pack-objects` running. The tree kill has 2 s to
 * settle: when it has settled or run out of time and the child is still open, the child itself is killed, and a child still open 2 s
 * after that is reported `child-unkillable`, once.
 *
 * @param child - The Git child to end, or a stand-in with its members.
 * @param deps - The platform, the tree kill, the timers and the report.
 */
export function endChild(child: EndableChild, deps: EndDeps): void {
  if (child.exitCode !== null || child.signalCode !== null) return
  if (deps.platform !== 'win32') {
    child.kill('SIGTERM')
    const timer = deps.clock.setTimeout(() => child.kill('SIGKILL'), KILL_GRACE_MS)
    child.once('close', () => deps.clock.clearTimeout(timer))
    return
  }
  let closed = false
  let killed = false
  // how: the tree kill and its time limit both come here, and the first to come while the child is open ends the child itself
  const killChild = (): void => {
    if (closed || killed) return
    killed = true
    deps.clock.clearTimeout(timer)
    child.kill('SIGKILL')
    timer = deps.clock.setTimeout(
      () => deps.report({ type: 'failure', code: 'child-unkillable', name: 'Error', method: null, route: null, path: null }),
      KILL_GRACE_MS
    )
  }
  let timer = deps.clock.setTimeout(killChild, KILL_GRACE_MS)
  child.once('close', () => {
    closed = true
    deps.clock.clearTimeout(timer)
  })
  void deps.killTree(child.pid as number).then(killChild, killChild)
}

/**
 * Builds the default tree kill: `taskkill.exe /PID <pid> /T /F` from the system's own directory, spawned with an argument array and
 * itself ended when it is still running 2 s later. The system's directory is the child environment's `SystemRoot`, with no fallback:
 * without it the spawn fails and the kill resolves with the child still open, which `endChild` then kills by itself.
 *
 * @param systemRoot - The `SystemRoot` of the children's environment.
 * @returns The tree kill, which resolves once `taskkill` has closed or failed to spawn.
 */
export function defaultKillTree(systemRoot: string | undefined): (pid: number) => Promise<void> {
  return (pid) =>
    createPromise<void>((resolve) => {
      const killer = spawn(`${systemRoot}\\System32\\taskkill.exe`, ['/PID', `${pid}`, '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
        // why: once the child itself has been killed, its process id can go to another process, which a taskkill still running would end
        signal: AbortSignal.timeout(KILL_GRACE_MS),
      })
      killer.once('error', () => undefined)
      killer.once('close', () => resolve())
    })
}
