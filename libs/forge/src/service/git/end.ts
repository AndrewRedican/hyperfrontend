/* lint-disable workspace/lib-require-jsdoc-example */
import type { ServiceClock, ServiceEvent } from '@hyperfrontend/server'
import { spawn } from 'node:child_process'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'

/** A child as `endChild` uses it: its pid, whether it has ended, how it is signalled itself, and its `close` event. */
export interface EndableChild {
  /** Its process id, or `undefined` for one that never spawned. */
  readonly pid?: number | undefined
  /** Its exit code once it has exited, else `null`. */
  readonly exitCode: number | null
  /** The signal it was ended by, else `null`. */
  readonly signalCode: NodeJS.Signals | null
  /** Sends it a signal, and it alone: how a Windows child that outlived its tree kill is ended. */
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
  /** Sends a signal to every process of the group a child leads, off Windows, where each child is started as the leader of a group of its own, and answers whether any process of it was there; `0` sends none and only asks. */
  readonly signalGroup: (pid: number, signal: NodeJS.Signals | 0) => boolean
  /** The timers. */
  readonly clock: ServiceClock
  /** Where a child that outlives every way of ending it is reported. */
  readonly report: (event: ServiceEvent) => void
}

// note: How long a child is given after it was told to end, before it is killed or reported: the transport spike measured a stopped child ignoring SIGTERM.
export const KILL_GRACE_MS = 2000

/**
 * Ends a child the platform's own way, once. Off Windows the group it leads is sent `SIGTERM`, then `SIGKILL` 2 s later unless the child
 * has closed with no process of its group left, and a child that exited is ended so while any process of its group is: a signal to the child alone leaves what it started running, and a `git fetch` whose
 * remote had fallen silent was measured to leave its `git-remote-http` holding the child's output open, so that the child never closed. On Windows its whole tree is killed,
 * since ending the launcher would leave the real Git and its `pack-objects` running. The tree kill has 2 s to settle: when it has
 * settled or run out of time and the child is still open, the child itself is killed, and a child still open 2 s after that is reported
 * `child-unkillable`, once. A child that never spawned has no process to end and is left alone, as is one that exited on Windows.
 *
 * @param child - The Git child to end, or a stand-in with its members.
 * @param deps - The platform, the tree kill, the group's signal, the timers and the report.
 */
export function endChild(child: EndableChild, deps: EndDeps): void {
  const { pid } = child
  if (pid === undefined) return
  const exited = child.exitCode !== null || child.signalCode !== null
  if (deps.platform !== 'win32') {
    // why: a Git that exited while a process it started still holds its output never closes, and only its group reaches that process
    if (exited && !deps.signalGroup(pid, 0)) return
    deps.signalGroup(pid, 'SIGTERM')
    const timer = deps.clock.setTimeout(() => deps.signalGroup(pid, 'SIGKILL'), KILL_GRACE_MS)
    // why: a process of the group that holds none of the child's pipes outlives its close and still gets SIGKILL; a group with none left is never signalled again, since its id can go to another process
    child.once('close', () => {
      if (!deps.signalGroup(pid, 0)) deps.clock.clearTimeout(timer)
    })
    return
  }
  if (exited) return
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
  void deps.killTree(pid).then(killChild, killChild)
}

/**
 * Sends a signal to every process of a group, by the id of the process that leads it. A group whose last process has gone has nothing
 * left to end, so a signal that reaches none is no error.
 *
 * @param pid - The id of the group's leader.
 * @param signal - What every process of the group is sent, or `0` to send none and only ask whether any is there.
 * @param kill - Sends a signal to a process id, a negative one naming a group: the process's own when omitted.
 * @returns Whether a process of the group was there to take it.
 */
export function signalProcessGroup(
  pid: number,
  signal: NodeJS.Signals | 0,
  kill: (target: number, sent: NodeJS.Signals | 0) => void = (target, sent) => process.kill(target, sent)
): boolean {
  try {
    kill(-pid, signal)
    return true
  } catch {
    // why: the group is gone, or was never one, and either way no process of it is left running
    return false
  }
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
