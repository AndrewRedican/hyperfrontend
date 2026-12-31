import type { FeedbackStores } from '../feedback'
import type { FeedbackSettings } from '../settings'
import { EventEmitter } from 'node:events'
import { after, afterEach, beforeEach } from 'node:test'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { assign } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseAll, promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { runService } from '@hyperfrontend/server'
import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { waitUntil } from '@hyperfrontend/testing'
import { defineFeedback } from '../feedback'

/** The time every spec's clock starts at: 2026-12-07 00:00:00 UTC. */
export const NOW = 1796601600000

/** A day, in milliseconds. */
export const DAY = 86400000

/** The keys of the specs: the gateway's and the operator's. */
export const KEYS = {
  gateway: 'a-key-of-the-gateway-of-32-characters-0',
  operator: 'a-key-of-the-operator-of-32-characters-0',
} as const

/** The origin the specs' site submits from. */
export const SITE = 'https://www.hyperfrontend.dev'

/** The settings of the specs' service: the deployed sections, small capacities and small counts, so a spec reaches each bound in a few requests. */
export const SETTINGS: FeedbackSettings = {
  tenant: 'hyperfrontend',
  operatorVariable: 'FEEDBACK_OPERATOR_KEY',
  surfaces: ['/', '/architecture', '/demos', '/docs'],
  retention: { ratingsDays: 30, reportsDays: 20, contactDays: 10 },
  capacity: { ratings: 200, reports: 100 },
  limits: {
    perAddress: { limit: 40, perMs: 3600000 },
    reportsPerAddress: { limit: 15, perMs: 3600000 },
    overall: { limit: 60, perMs: 3600000 },
  },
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
  /** The headers, by lower-case name. */
  readonly headers: Readonly<Record<string, string>>
  /** The body, parsed when it is JSON, else its text. */
  readonly body: unknown
}

/** A request a spec sends. */
export interface Sent {
  /** The method; GET when omitted. */
  readonly method?: string
  /** Whether the request comes through the gateway, with its key and the client it forwards; `true` for a public path when omitted. */
  readonly gateway?: boolean
  /** The client the gateway forwards: `203.0.113.7` when omitted. */
  readonly client?: string
  /** Whether it carries the operator's key: `true` for an operator's path when omitted. */
  readonly operator?: boolean
  /** The body, sent as JSON. */
  readonly body?: unknown
  /** Headers laid over the others. */
  readonly headers?: Readonly<Record<string, string>>
}

/** What a spec may change about a run. */
export interface RunOptions {
  /** Variables laid over the defaults; an undefined value removes one. */
  readonly env?: Readonly<Record<string, string | undefined>>
  /** The settings; the specs' when omitted. */
  readonly settings?: FeedbackSettings
  /** Stores that stand in for the memory ones, each where given. */
  readonly stores?: Partial<FeedbackStores>
  /** The source of random bytes; the system's when omitted. */
  readonly random?: (size: number) => Uint8Array
}

/** A feedback service running on memory stores under a stand-in process. */
export interface Running {
  /** Where it answers. */
  readonly origin: string
  /** The clock it reads. */
  readonly clock: SpecClock
  /** Its stores. */
  readonly stores: FeedbackStores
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
  readonly stores: FeedbackStores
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

// why: a test that throws or times out before its own stop leaves a listener and its schedules, and a spec file's process that still holds one never exits
beforeEach(() => {
  for (const run of launched) held.add(run)
})
afterEach(() => stopLeft((run) => !held.has(run)))
// why: a service a hook started is stopped by the spec's own hook, which is never reached when the starting hook throws
after(() => stopLeft(() => true))

/**
 * Starts the runner on the service with a stand-in process and memory stores, and keeps the run until it has ended so that a hook can stop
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
      // why: the stores are in memory, so the directory is read and never opened
      FEEDBACK_DATA_DIR: '/nowhere',
      FEEDBACK_GATEWAY_KEY: KEYS.gateway,
      FEEDBACK_ALLOWED_ORIGINS: SITE,
      FEEDBACK_OPERATOR_KEY: KEYS.operator,
      ...options.env,
    },
    platform: process.platform,
    stdout: output,
    stderr: output,
    exit: () => undefined,
  })
  const stores: FeedbackStores = {
    metadata: memoryMetadataStore(),
    close: () => promiseResolve(),
    ...options.stores,
  }
  const service = defineFeedback({
    settings: options.settings ?? SETTINGS,
    now: () => clock.now,
    openStores: () => stores,
    ...(options.random === undefined ? {} : { random: options.random }),
  })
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
 * Builds the headers of a request as a spec sends it.
 *
 * @param path - The path, which says whether it is the operator's.
 * @param sent - What the spec sends.
 * @returns The gateway's key and the forwarded client for a public path, the operator's key for an operator's path, and the spec's own headers over them.
 */
function headersOf(path: string, sent: Sent): Record<string, string> {
  const operatorPath = path.startsWith('/v1/operator/')
  return {
    ...((sent.gateway ?? !operatorPath) ? { 'X-Gateway-Key': KEYS.gateway, 'X-Forwarded-For': sent.client ?? '203.0.113.7' } : {}),
    ...((sent.operator ?? operatorPath) ? { 'X-Api-Key': KEYS.operator } : {}),
    ...(sent.body === undefined ? {} : { 'Content-Type': 'application/json' }),
    ...sent.headers,
  }
}

/**
 * Runs the feedback service until a spec stops it.
 *
 * @param options - What the spec changes.
 * @returns The running service.
 * @throws {Error} When it exits before it has started, with everything it wrote.
 */
export async function runFeedback(options: RunOptions = {}): Promise<Running> {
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
        headers: headersOf(path, sent),
        ...(sent.body === undefined ? {} : { body: typeof sent.body === 'string' ? sent.body : stringify(sent.body) }),
      })
      const text = await response.text()
      const json = (response.headers.get('content-type') ?? '').startsWith('application/json') && text.length > 0
      const headers: Record<string, string> = {}
      response.headers.forEach((value, name) => void (headers[name] = value))
      return { status: response.status, headers, body: json ? parse(text) : text }
    },
    stop: () => {
      run.emit('SIGTERM')
      return run.exitCode
    },
  }
}

/**
 * Runs the feedback service and resolves once it has refused to start.
 *
 * @param options - What the spec changes.
 * @returns The exit code and everything the runner wrote.
 */
export async function refuseFeedback(options: RunOptions): Promise<Refusal> {
  const run = launch(options)
  return { exitCode: await run.exitCode, output: run.written.join('') }
}
