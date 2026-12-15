import type { LogsStores } from '../logs'
import type { LogsSettings } from '../settings'
import { EventEmitter } from 'node:events'
import { after, afterEach, beforeEach } from 'node:test'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { assign } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseAll, promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { runService } from '@hyperfrontend/server'
import { memoryLineStore } from '@hyperfrontend/server/store'
import { waitUntil } from '@hyperfrontend/testing'
import { defineLogs } from '../logs'

/** The time every spec's clock starts at: 2026-12-07 00:00:00 UTC. */
export const NOW = 1796601600000

/** The keys of the specs' callers. */
export const KEYS = {
  statistics: 'a-key-of-statistics-of-32-characters-0',
  shield: 'a-key-of-the-shield-of-32-characters-0',
  operator: 'a-key-of-the-operator-of-32-characters-0',
} as const

/** The settings of the specs' service: two writers and the operator, a week and the fewest lines the settings allow. */
export const SETTINGS: LogsSettings = {
  tenant: 'hyperfrontend',
  callers: [
    { name: 'statistics', variable: 'LOGS_KEY_STATISTICS', role: 'writer' },
    { name: 'shield', variable: 'LOGS_KEY_SHIELD', role: 'writer' },
    { name: 'operator', variable: 'LOGS_KEY_OPERATOR', role: 'operator' },
  ],
  retention: { days: 7, lines: 1000 },
}

/** The clock of a spec's service, which the spec moves by hand. */
export interface SpecClock {
  /** The time, in milliseconds since the epoch. */
  now: number
}

/** How a service that refused to start ended. */
export interface Refusal {
  /** The exit code. */
  readonly exitCode: number
  /** Everything the runner wrote. */
  readonly output: string
}

/** What the service answered. */
export interface Answer {
  /** The status. */
  readonly status: number
  /** The body, parsed when it is JSON, else `null`. */
  readonly body: unknown
}

/** A request a spec sends. */
export interface Sent {
  /** The method; GET when omitted. */
  readonly method?: string
  /** Whose key it carries: none when omitted. */
  readonly key?: keyof typeof KEYS
  /** The body, sent as JSON. */
  readonly body?: unknown
}

/** What a spec may change about a run. */
export interface RunOptions {
  /** Variables laid over the defaults; an undefined value removes one. */
  readonly env?: Readonly<Record<string, string | undefined>>
  /** The settings; the specs' when omitted. */
  readonly settings?: LogsSettings
  /** Stores that stand in for the memory one, each where given. */
  readonly stores?: Partial<LogsStores>
}

/** A log service running on a memory store under a stand-in process. */
export interface Running {
  /** Where it answers. */
  readonly origin: string
  /** The clock it reads. */
  readonly clock: SpecClock
  /** Its store. */
  readonly stores: LogsStores
  /** What the runner wrote. */
  readonly written: string[]
  /** Sends a request. */
  send(path: string, sent?: Sent): Promise<Answer>
  /** Stops the service, as the platform would, and resolves with its exit code. */
  stop(): Promise<number>
}

/** A run under a stand-in process. */
interface Launched {
  /** The exit code. */
  readonly exitCode: Promise<number>
  /** What the runner wrote. */
  readonly written: string[]
  /** Sends the process a signal. */
  readonly emit: (signal: string) => void
  /** The clock. */
  readonly clock: SpecClock
  /** The stores. */
  readonly stores: LogsStores
}

// note: The runs that have not ended, and those among them that were going when a test began: a hook started those, so they are the file's to stop.
const launched = createSet<Launched>()
const held = createSet<Launched>()

/**
 * Stops the runs still going that a filter picks, as their platform would, and waits until each has ended.
 *
 * @param pick - Tells whether a run is stopped now.
 * @returns A promise that settles once every picked run has ended.
 */
async function stopLeft(pick: (run: Launched) => boolean): Promise<void> {
  const left = [...launched].filter(pick)
  for (const run of left) run.emit('SIGTERM')
  await promiseAll(left.map((run) => run.exitCode))
}

// why: a test that throws or times out before its own stop leaves a listener and its schedule, and a spec file's process that still holds one never exits
beforeEach(() => {
  for (const run of launched) held.add(run)
})
afterEach(() => stopLeft((run) => !held.has(run)))
// why: a service a hook started is stopped by the spec's own hook, which is never reached when the starting hook throws; and a test's leftover is still here when a hook of its suite threw first
after(() => stopLeft(() => true))

/**
 * Starts the runner on the service with a stand-in process and a memory store, and keeps the run until it has ended so that a hook can stop
 * what a test leaves.
 *
 * @param options - What the spec changes.
 * @returns The run.
 */
function launch(options: RunOptions): Launched {
  const written: string[] = []
  const clock = { now: NOW }
  const output = {
    write: (text: string, done?: () => void): void => {
      written.push(text)
      done?.()
    },
  }
  const fake = assign(new EventEmitter(), {
    env: {
      PORT: '0',
      HOST: '127.0.0.1',
      LOGS_DATA_DIR: '/nowhere',
      LOGS_KEY_STATISTICS: KEYS.statistics,
      LOGS_KEY_SHIELD: KEYS.shield,
      LOGS_KEY_OPERATOR: KEYS.operator,
      ...options.env,
    },
    platform: process.platform,
    stdout: output,
    stderr: output,
    exit: () => undefined,
  })
  const stores: LogsStores = { lines: memoryLineStore(), close: () => promiseResolve(), ...options.stores }
  const service = defineLogs({ settings: options.settings ?? SETTINGS, now: () => clock.now, openStores: () => stores })
  const run: Launched = {
    // why: a null build says the service runs from its sources, so no release is looked for beside the spec
    exitCode: runService(service, { process: fake, build: null }),
    written,
    emit: (signal) => fake.emit(signal),
    clock,
    stores,
  }
  launched.add(run)
  void run.exitCode.then(() => {
    launched.delete(run)
    held.delete(run)
  })
  return run
}

/**
 * Runs the log service until a spec stops it.
 *
 * @param options - What the spec changes.
 * @returns The running service.
 * @throws {Error} When it exits before it has started, with everything it wrote.
 */
export async function runLogs(options: RunOptions = {}): Promise<Running> {
  const run = launch(options)
  let exited: number | undefined
  void run.exitCode.then((code) => {
    exited = code
  })
  const started = await waitUntil(
    () => {
      if (exited !== undefined) throw createError(`the service exited with code ${exited} before it started:\n${run.written.join('')}`)
      return run.written.find((line) => line.startsWith('started port='))
    },
    { timeout: 10000 }
  )
  const origin = `http://127.0.0.1:${started.slice('started port='.length).trim()}`
  return {
    origin,
    clock: run.clock,
    stores: run.stores,
    written: run.written,
    send: async (path, sent = {}) => {
      const response = await fetch(createURL(path, origin), {
        method: sent.method ?? 'GET',
        headers: {
          ...(sent.key === undefined ? {} : { 'X-Api-Key': KEYS[sent.key] }),
          ...(sent.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(sent.body === undefined ? {} : { body: stringify(sent.body) }),
      })
      const text = await response.text()
      const json = (response.headers.get('content-type') ?? '').startsWith('application/json') && text.length > 0
      return { status: response.status, body: json ? parse(text) : null }
    },
    stop: () => {
      run.emit('SIGTERM')
      return run.exitCode
    },
  }
}

/**
 * Runs the log service and resolves once it has refused to start.
 *
 * @param options - What the spec changes.
 * @returns The exit code and everything the runner wrote.
 */
export async function refuseLogs(options: RunOptions): Promise<Refusal> {
  const run = launch(options)
  return { exitCode: await run.exitCode, output: run.written.join('') }
}
