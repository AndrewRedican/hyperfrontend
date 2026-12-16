import type { EnvironmentContract, EnvironmentRecord, EnvironmentShape, EnvironmentValues } from '../environment/contract'
import type { LineSink } from '../lines/ship'
import type { ReleaseFileSystem } from '../manifest/release-files'
import type { ClockDeps } from './clock'
import type { ServiceEvent } from './events'
import type { ServiceBuildStamp } from './run-build'

/** A JSON value: what an immutable section is made of. */
export type JsonValue = string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue }

/** What a start function receives besides its values. Frozen. */
export interface RunContext {
  /** Aborts when the service is asked to stop, before `close()` is called: on a signal, a closed IPC channel, a fault, or a start that ran out of time. A service ends its own timers and work in flight on it. Work that waits on it is rejected when it aborts, and a rejection nobody handles is a fault, which makes every stop exit with code 1: catch it. */
  readonly signal: AbortSignal
  /** Writes an event to standard output as one `formatEvent` line. Hand it to `startService` as `deps.report`. It takes events only: a line of the service's own is the service's to write, as a whole line that starts with none of the words `started`, `stopping`, `stopped` and `fatal`. */
  readonly report: (event: ServiceEvent) => void
}

/** What a start function resolves to: something that can be stopped. A `ServiceHandle` is one. */
export interface StartedService {
  /** The port the service listens on, 1 to 65535, printed in the started line. A service without a listener omits it. */
  readonly port?: number
  /** Stops everything the service started, in the service's own order, and resolves when it has stopped. Called at most once. A service stops in this order: its own timers, then its own work in flight, aborted and awaited, then the `ServiceHandle`, whose `close()` waits for exchanges only. */
  close(): Promise<void>
}

/** What a definition's `lines` receives besides its values. Frozen. */
export interface LinesContext {
  /** Writes an event of the sink's own, such as a store it cannot reach, to standard output as one `formatEvent` line. The line goes to that stream alone and never to the sink, whenever it is reported, and it is still written, as far as the stream takes it, while the process exits. */
  readonly report: (event: ServiceEvent) => void
}

/** A service as `runService` runs it. A member that is none of these is a definition that cannot be run. */
export interface ServiceDefinition<Shape extends EnvironmentShape> {
  /** The environment the service reads. It is checked before `start` runs, and `start` receives its values. */
  readonly environment: EnvironmentContract<Shape>
  /** Builds and starts the service from valid values. It runs once. The runner can close only what it resolves: when it fails after it acquired something, it releases that before it throws. */
  readonly start: (values: EnvironmentValues<Shape>, context: RunContext) => StartedService | Promise<StartedService>
  /** Opens the sink the runner hands every line it writes once the environment has loaded, beside its streams and never instead of them: `openLines` of `@hyperfrontend/server/lines` opens one, given the context's `report` for its own faults, and `null` is none. It runs once, before `start`, and must return the sink itself, not a promise. The runner flushes the sink as it exits, within the two seconds its streams have. A sink changes neither an exit code nor the order of a stop, and one that fails, or a function that throws, costs the service its shipped lines and nothing else. */
  readonly lines?: (values: EnvironmentValues<Shape>, context: LinesContext) => LineSink | null
  /** The immutable section the service runs with: a JSON value. The runner freezes it, and a built service refuses to boot when it is not the section it was built with. Write it as a literal or type it with a `type` alias: TypeScript does not accept an `interface` as a JSON object type. */
  readonly immutable?: JsonValue
  /** Time allowed for `start` to settle, in milliseconds; 30000 when omitted. When it runs out the service is stopped as while booting: the signal aborts and `start` has `stopTimeoutMs` to settle. */
  readonly startTimeoutMs?: number
  /** Time allowed from the first cause to stop until `close()` has settled, in milliseconds; 15000 when omitted. Keep it above the service's `graceMs`. */
  readonly stopTimeoutMs?: number
}

/** A stream the runner writes lines to. `process.stdout` is one. */
export interface ProcessOutput {
  /** Writes text and calls `done` once the text has been handed to the operating system. */
  write(text: string, done?: () => void): unknown
}

/** The process as the runner uses it. The global `process` is one; a spec passes a fake. */
export interface ServiceProcess {
  /** The environment the contract is checked against. */
  readonly env: EnvironmentRecord
  /** The platform name; `win32` adds the `SIGBREAK` listener. */
  readonly platform: string
  /** Where the started, stopping and stopped lines and the events go. */
  readonly stdout: ProcessOutput
  /** Where fatal lines go. */
  readonly stderr: ProcessOutput
  /** Adds a listener for a signal, `disconnect`, `uncaughtException` or `unhandledRejection`. */
  on(event: string, listener: (...values: unknown[]) => void): unknown
  /** Removes a listener `on` added. */
  removeListener(event: string, listener: (...values: unknown[]) => void): unknown
  /** Ends the process with the code. */
  exit(code: number): unknown
}

/** Injectable boundaries of the runner, defaulted for production. */
export interface RunDeps extends ClockDeps {
  /** The process; the global `process` when omitted. */
  readonly process?: ServiceProcess
  /** The build stamp; read from `globalThis` when omitted. `null` says the service runs from source. */
  readonly build?: ServiceBuildStamp | null
  /** File access for the release check of a built service; the file system when omitted. */
  readonly files?: ReleaseFileSystem
}
