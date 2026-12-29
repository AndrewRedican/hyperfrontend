import type { EnvironmentShape, EnvironmentValues } from '../environment/contract'
import type { ServiceEvent } from './events'
import type { LinesContext, RunContext, RunDeps, ServiceDefinition, ServiceProcess, StartedService } from './run-contract'
import type { FatalCause, FatalFields } from './run-lines'
import type { RunSink } from './run-sink'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise, promiseReject, promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { LONGEST_TIMER_MS, systemClock } from './clock'
import { errorName, formatEvent } from './events'
import { checkRelease, freezeDeep, immutableDigest, readStamp } from './run-build'
import { FAULT_LIMIT, FLUSH_MS, FORCE_AFTER_MS, isStartedService, readDefinition } from './run-definition'
import {
  bootMessage,
  fatalBlock,
  faultFields,
  issueLines,
  listLines,
  SECTION_DIFFERS,
  stackFrames,
  startedLine,
  STOPPED_LINE,
  stoppingLine,
  UNUSABLE_START,
} from './run-lines'
import { NO_SINK, openSink } from './run-sink'

/** Where a run stands: before its started line, after it, between a cause to stop and the exit, or flushing its streams on the way out. */
type Phase = 'booting' | 'running' | 'stopping' | 'exiting'

/** A listener the runner installed, and the event it listens for. */
type Installed = readonly [event: string, listener: (...values: unknown[]) => void]

/**
 * Returns the definition as given. It exists for inference: `start` gets its values typed from `environment` wherever the definition is written.
 * It neither validates nor freezes: `runService` is the one place where a definition is judged.
 *
 * @param definition - The environment, the start function and the bounds of a service.
 * @returns The same object.
 *
 * @example The whole of a service, in the file its main imports
 * ```typescript
 * import { defineService, health, startService } from '@hyperfrontend/server'
 * import { asPort, defineEnvironment, optional } from '@hyperfrontend/server/environment'
 *
 * export const service = defineService({
 *   environment: defineEnvironment({ http: { PORT: optional(asPort({ allowZero: true }), 8080) } }),
 *   start: (values, context) => startService({ port: values.http.PORT, steps: [health()] }, { report: context.report }),
 * })
 * ```
 */
export function defineService<Shape extends EnvironmentShape>(definition: ServiceDefinition<Shape>): ServiceDefinition<Shape> {
  return definition
}

/**
 * Picks the process a run acts on.
 *
 * @param deps - The boundaries `runService` was given.
 * @returns The injected process, or the global `process` when none was.
 *
 * @example A run over a fake and a run over the real thing
 * ```typescript
 * processOf({ process: fake }) // => fake
 * processOf({}) // => process
 * ```
 */
export function processOf(deps: RunDeps): ServiceProcess {
  return deps.process ?? process
}

/**
 * Runs a service as the whole of a process: checks a built release, loads the environment, starts, prints the started line, waits for a cause to stop, stops, and ends the process.
 * It resolves with the exit code after asking the process to exit with it, and never rejects. It is the only function of the package that installs fault and `disconnect` listeners on the process, and it holds the process until it ends it; `waitForShutdown` must not be used beside it, and a process runs one runner.
 * While a service runs it keeps one timer pending on the clock, so a spec on the real clock stops the service it started, or its process stays alive.
 *
 * @param definition - The service: its environment, its start function, and optionally its immutable section and its two times. Any other member makes it a definition that cannot be run, as a faulty member does: a `fatal cause=definition` block that names it, and exit code 1.
 * @param deps - The process, the clock, the build stamp and the file system; the real ones when omitted.
 * @returns A promise for the exit code: 0 for a stop that was asked for and closed with no fault, 78 for a release, a section or an environment this deployment cannot start with, 1 for everything else.
 *
 * @example The whole main of a service
 * ```typescript
 * import { runService } from '@hyperfrontend/server'
 * import { service } from './service'
 *
 * void runService(service)
 * // standard output: started port=8080
 * // on SIGTERM:      stopping cause=signal signal=SIGTERM, then stopped, and exit code 0
 * ```
 *
 * @example Driving a service whole in a spec, without touching the process
 * ```typescript
 * import { EventEmitter } from 'node:events'
 * import { defineService, runService } from '@hyperfrontend/server'
 * import { defineEnvironment } from '@hyperfrontend/server/environment'
 *
 * const lines: string[] = []
 * const output = { write: (text: string, done?: () => void) => (lines.push(text), done?.()) }
 * const fake = Object.assign(new EventEmitter(), { env: {}, platform: 'linux', stdout: output, stderr: output, exit: () => undefined })
 * const job = defineService({ environment: defineEnvironment({}), start: () => ({ close: async () => undefined }) })
 * const code = runService(job, { process: fake, build: null })
 * await new Promise((resolve) => setImmediate(resolve))
 * fake.emit('SIGTERM')
 * await code // 0, with lines: 'started\n', 'stopping cause=signal signal=SIGTERM\n', 'stopped\n', '', ''
 * ```
 */
export function runService<Shape extends EnvironmentShape>(definition: ServiceDefinition<Shape>, deps: RunDeps = {}): Promise<number> {
  const proc = processOf(deps)
  const clock = deps.clock ?? systemClock
  // why: the definition is read once and behind a guard, so a getter that throws ends the run as a fatal block and never as a rejection
  const reading = readDefinition<Shape>(definition)
  const service = reading.service
  const controller = new AbortController()
  const installed: Installed[] = []
  let phase: Phase = 'booting'
  let started: StartedService | null = null
  let stopCode = 0
  let stoppingSince = 0
  let stopFaults = 0
  let lastFault: readonly [unknown] | null = null
  let timer: readonly [unknown] | null = null
  let sink: RunSink = NO_SINK
  return createPromise<number>((resolve) => {
    const print = (stream: 'stdout' | 'stderr', text: string): void => {
      try {
        proc[stream].write(text)
      } catch {
        // why: a stream that throws on a write is closed, and a line that cannot be written must not become a fault of the runner
      }
      sink.take(text)
    }
    const disarm = (): void => {
      if (timer !== null) {
        clock.clearTimeout(timer[0])
        timer = null
      }
    }
    // how: the phases follow one another and each has one timer, so the runner keeps one pending from the start to the exit and nothing else
    const arm = (fire: () => void, ms: number): void => {
      disarm()
      timer = [
        clock.setTimeout(() => {
          timer = null
          fire()
        }, ms),
      ]
    }
    const exit = (code: number, block?: string): void => {
      if (phase === 'exiting') {
        return
      }
      phase = 'exiting'
      let left = false
      const leave = (): void => {
        if (!left) {
          left = true
          disarm()
          // why: the listeners stay through the flush, so a signal or a fault that arrives during it is ignored here and never falls to Node's defaults
          installed.forEach(([event, listener]) => proc.removeListener(event, listener))
          proc.exit(code)
          resolve(code)
        }
      }
      // how: without a sink this is the leave itself, so a service that ships nothing ends in the turn its streams do
      const shipped = (): void => sink.flushed(leave)
      const flushErrors = (): void => {
        try {
          proc.stderr.write('', shipped)
        } catch {
          shipped()
        }
      }
      // why: a reader that stopped reading never lets the callbacks arrive, and the process must still end
      arm(leave, FLUSH_MS)
      if (block !== undefined) {
        print('stderr', block)
      }
      sink.flush()
      try {
        proc.stdout.write('', flushErrors)
      } catch {
        flushErrors()
      }
    }
    const fatal = (cause: FatalCause, fields: FatalFields, detail: readonly string[], code: number): void =>
      exit(code, fatalBlock(cause, fields, detail))
    const close = (service: StartedService): void => {
      let closing: Promise<unknown>
      try {
        closing = promiseResolve(service.close())
      } catch (error) {
        closing = promiseReject(error)
      }
      closing.then(
        () => {
          if (phase !== 'exiting') {
            print('stdout', STOPPED_LINE)
            exit(stopCode)
          }
        },
        (error: unknown) => fatal('stop-failed', faultFields(error), stackFrames(error), 1)
      )
    }
    const stop = (line: string, code: number): void => {
      phase = 'stopping'
      stopCode = code
      stoppingSince = clock.now()
      print('stdout', line)
      controller.abort()
      // how: arming the stop timer clears the start timer or the hold, whichever was pending
      arm(() => fatal('stop-timeout', {}, [], 1), reading.stopTimeoutMs)
      // how: a service that was running is closed now, and one that was booting when its start settles
      if (started !== null) {
        close(started)
      }
    }
    const onSignal = (signal: string): void => {
      if (phase === 'booting' || phase === 'running') {
        stop(stoppingLine('signal', signal), 0)
      } else if (clock.now() - stoppingSince >= FORCE_AFTER_MS) {
        // how: once the exit began this writes nothing and changes nothing, as for every other ending
        fatal('forced', { signal }, [], 1)
      }
    }
    const onFault = (cause: 'uncaught-exception' | 'unhandled-rejection', value: unknown): void => {
      // why: under --unhandled-rejections=strict Node hands one rejection to the uncaughtException listener and then to the unhandledRejection listener
      if (phase === 'exiting' || (lastFault !== null && Object.is(lastFault[0], value))) {
        return
      }
      lastFault = [value]
      if (phase === 'stopping') {
        // why: a fault while stopping costs the clean exit code and nothing else, so requests in flight keep their grace under the stop timer
        stopCode = 1
        stopFaults += 1
        // why: with standard error closed every block comes back as one more fault, so only the first few are written
        if (stopFaults <= FAULT_LIMIT) {
          print('stderr', fatalBlock(cause, faultFields(value), stackFrames(value)))
        }
        return
      }
      // why: a message can quote a request once requests are served, so it is printed only ahead of the started line
      print('stderr', fatalBlock(cause, faultFields(value), [...(phase === 'booting' ? bootMessage(value) : []), ...stackFrames(value)]))
      stop(stoppingLine('fault'), 1)
    }
    const listen = (event: string, listener: (...values: unknown[]) => void): void => {
      installed.push([event, listener])
      proc.on(event, listener)
    }

    if (service === null) {
      return fatal('definition', reading.fields, reading.detail, 1)
    }
    for (const signal of proc.platform === 'win32' ? ['SIGINT', 'SIGTERM', 'SIGBREAK'] : ['SIGINT', 'SIGTERM']) {
      listen(signal, () => onSignal(signal))
    }
    listen('disconnect', () => {
      if (phase === 'booting' || phase === 'running') {
        stop(stoppingLine('disconnect'), 0)
      }
    })
    listen('uncaughtException', (error, origin) =>
      onFault(origin === 'unhandledRejection' ? 'unhandled-rejection' : 'uncaught-exception', error)
    )
    listen('unhandledRejection', (reason) => onFault('unhandled-rejection', reason))

    const stamp = deps.build === undefined ? (readStamp(globalThis) ?? null) : deps.build
    let release: string | null = null
    if (stamp !== null) {
      const checked = checkRelease(stamp, deps.files)
      if (checked.issues.length > 0) {
        return fatal('release', checked.fields, checked.issues, 78)
      }
      if (service.immutable !== undefined && immutableDigest(service.immutable) !== checked.immutable) {
        return fatal('immutable', {}, listLines([SECTION_DIFFERS]), 78)
      }
      release = checked.release
    }
    try {
      freezeDeep(service.immutable)
    } catch (error) {
      // why: an accessor of the section may throw and a section may nest deeper than the stack, and neither is a fault of a service that never started
      return fatal('definition', { name: errorName(error) }, [], 1)
    }
    let values: EnvironmentValues<Shape>
    try {
      const issues = service.environment.check(proc.env)
      if (issues.length > 0) {
        // why: the block is written from the structured issues, which carry no value, and never from a thrown message
        return fatal('environment', {}, issueLines(issues), 78)
      }
      values = service.environment.load(proc.env)
    } catch (error) {
      return fatal('environment', { name: errorName(error) }, [], 78)
    }
    const lines = service.lines
    if (lines !== undefined) {
      const linesContext: LinesContext = freeze({
        report: (event: ServiceEvent): void => {
          try {
            // why: past the runner's own print, which would hand the sink the fault of shipping to it
            proc.stdout.write(`${formatEvent(event)}\n`)
          } catch {
            // why: the sink reports at any time, and neither an event nor a closed stream may become a fault of the process
          }
        },
      })
      const opened = openSink(() => lines(values, linesContext))
      sink = opened.sink
      if (opened.fault !== null) {
        print('stdout', opened.fault)
      }
    }
    const context: RunContext = freeze({
      signal: controller.signal,
      report: (event: ServiceEvent): void => {
        if (phase !== 'exiting') {
          let line: string
          try {
            line = `${formatEvent(event)}\n`
          } catch {
            // why: a sink never fails the exchange that reported to it, and an event that cannot be read is no line
            return
          }
          print('stdout', line)
        }
      },
    })
    arm(() => {
      // why: a start that ran out of time is a stop while booting, so it gets the signal and the stop time to release what it opened
      print('stderr', fatalBlock('start-timeout', {}, []))
      stop(stoppingLine('start-timeout'), 1)
    }, reading.startTimeoutMs)
    const hold = (): void => arm(hold, LONGEST_TIMER_MS)
    // why: the start runs inside a promise so that a throw and a rejection arrive the same way
    createPromise<unknown>((settle) => settle(service.start(values, context))).then(
      (value) => {
        if (phase === 'exiting') {
          return
        }
        if (!isStartedService(value)) {
          // why: a start that fails after it was told to stop is not a second failure
          return phase === 'stopping' ? exit(stopCode) : fatal('start-failed', { name: 'TypeError' }, [UNUSABLE_START], 1)
        }
        if (phase === 'stopping') {
          return close(value)
        }
        started = value
        phase = 'running'
        // why: nothing of the runner's would hold the event loop while a service runs, and one with no listener would end with code 0 unasked
        hold()
        print('stdout', startedLine(value.port, release))
      },
      (error: unknown) =>
        phase === 'stopping' ? exit(stopCode) : fatal('start-failed', faultFields(error), [...bootMessage(error), ...stackFrames(error)], 1)
    )
  })
}
