import type { IncomingHttpHeaders } from 'node:http'
import type { StandIn } from './upstreams'
import { EventEmitter } from 'node:events'
import { request } from 'node:http'
import { after, afterEach, before, beforeEach } from 'node:test'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { assign } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise, promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { runService } from '@hyperfrontend/server'
import { waitUntil } from '@hyperfrontend/testing'
import { defineGateway } from '../gateway'
import { standIn } from './upstreams'

/** The time every spec's clock starts at: 2026-12-07 00:00:00 UTC. */
export const NOW = 1796601600000

/** The host a request for the run-state stand-in names. */
export const RUNS_HOST = 'runs.example'

/** The host a request for the statistics stand-in names. */
export const STATS_HOST = 'stats.example'

/** The host a request for the feedback stand-in names. */
export const FEEDBACK_HOST = 'feedback.example'

/** The key the specs give the gateway for the run-state stand-in. */
export const RUNS_KEY = 'a-gateway-key-of-run-state-of-32-characters'

/** The three stand-ins the gateway of a spec file forwards to. */
export interface Upstreams {
  /** The run-state stand-in. */
  readonly runs: StandIn
  /** The statistics stand-in. */
  readonly stats: StandIn
  /** The feedback stand-in. */
  readonly feedback: StandIn
}

/** How a gateway that refused to start ended. */
export interface Refusal {
  /** The exit code. */
  readonly exitCode: number
  /** Everything the runner wrote. */
  readonly output: string
}

/** A request a spec sends. */
export interface Sent {
  /** The method; GET when omitted. */
  readonly method?: string
  /** The `Host` it names. */
  readonly host?: string
  /** Headers besides the host. */
  readonly headers?: Readonly<Record<string, string>>
  /** The body; none when omitted. */
  readonly body?: Buffer
}

/** What the gateway answered. */
export interface Answer {
  /** The status. */
  readonly status: number
  /** The headers. */
  readonly headers: IncomingHttpHeaders
  /** The body as it arrived. */
  readonly body: Buffer
}

/** What a spec may change about a run. */
export interface RunOptions {
  /** Variables laid over the defaults; an undefined value removes one. */
  readonly env?: Readonly<Record<string, string | undefined>>
}

/** A gateway running under a stand-in process. */
export interface Running {
  /** Where it answers. */
  readonly origin: string
  /** The port it answers on. */
  readonly port: number
  /** What the runner wrote. */
  readonly written: string[]
  /** Sends a request. */
  send(path: string, sent?: Sent): Promise<Answer>
  /** Stops the gateway, as the platform would, and resolves with its exit code. */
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

// why: a test that throws or times out before its own stop leaves a listener, and a spec file's process that still holds one never exits
beforeEach(() => {
  for (const run of launched) held.add(run)
})
afterEach(() => stopLeft((run) => !held.has(run)))
// why: a gateway a hook started is stopped by the spec's own hook, which is never reached when the starting hook throws
after(() => stopLeft(() => true))

/**
 * Starts the three stand-ins before the spec file's tests and stops them after, once every gateway the file started has stopped.
 *
 * @returns The stand-ins, filled in once the hook has run.
 */
export function useUpstreams(): Upstreams {
  const upstreams = {} as Upstreams
  before(async () => {
    assign(upstreams, { runs: await standIn('run-state'), stats: await standIn('statistics'), feedback: await standIn('feedback') })
  })
  after(async () => {
    await stopLeft(() => true)
    await promiseAll([upstreams.runs?.close(), upstreams.stats?.close(), upstreams.feedback?.close()])
  })
  return upstreams
}

/**
 * Starts the runner on the gateway with a stand-in process, forwarding to the stand-ins, and keeps the run until it has ended so that a hook
 * can stop what a test leaves.
 *
 * @param upstreams - The stand-ins.
 * @param options - What the spec changes.
 * @returns The run.
 */
function launch(upstreams: Upstreams, options: RunOptions): Launched {
  const written: string[] = []
  const output = {
    write: (text: string, done?: () => void): void => {
      written.push(text)
      done?.()
    },
  }
  const fake = assign(new EventEmitter(), {
    // why: port 0 lets the operating system pick a free port, and the loopback interface keeps the listener off the network
    env: {
      PORT: '0',
      HOST: '127.0.0.1',
      GATEWAY_ORIGIN_RUN_STATE: upstreams.runs.origin,
      GATEWAY_HOST_RUN_STATE: RUNS_HOST,
      GATEWAY_KEY_RUN_STATE: RUNS_KEY,
      GATEWAY_ORIGIN_STATISTICS: upstreams.stats.origin,
      GATEWAY_HOST_STATISTICS: STATS_HOST,
      GATEWAY_ORIGIN_FEEDBACK: upstreams.feedback.origin,
      GATEWAY_HOST_FEEDBACK: FEEDBACK_HOST,
      ...options.env,
    },
    platform: process.platform,
    stdout: output,
    stderr: output,
    exit: () => undefined,
  })
  const run: Launched = {
    // why: a null build says the service runs from its sources, so no release is looked for beside the spec
    exitCode: runService(defineGateway({ now: () => NOW }), { process: fake, build: null }),
    written,
    emit: (signal) => fake.emit(signal),
  }
  launched.add(run)
  void run.exitCode.then(() => {
    launched.delete(run)
    held.delete(run)
  })
  return run
}

/**
 * Sends one request over plain HTTP, naming whatever host it is told to, which `fetch` would not.
 *
 * @param port - The gateway's port on the loopback interface.
 * @param path - The target.
 * @param sent - The method, the host, the headers and the body.
 * @returns What came back.
 */
function sendTo(port: number, path: string, sent: Sent): Promise<Answer> {
  return createPromise<Answer>((resolve, reject) => {
    const outgoing = request(
      {
        host: '127.0.0.1',
        port,
        path,
        method: sent.method ?? 'GET',
        setHost: false,
        agent: false,
        headers: {
          ...(sent.host === undefined ? {} : { host: sent.host }),
          ...(sent.body === undefined ? {} : { 'content-length': `${sent.body.length}` }),
          ...sent.headers,
        },
      },
      (response) => {
        const chunks: Buffer[] = []
        response.on('data', (chunk: Buffer) => chunks.push(chunk))
        response.on('end', () => resolve({ status: response.statusCode as number, headers: response.headers, body: Buffer.concat(chunks) }))
        response.on('error', reject)
      }
    )
    outgoing.on('error', reject)
    if (sent.body !== undefined && sent.headers?.['expect'] !== undefined) {
      const body = sent.body
      outgoing.once('continue', () => outgoing.end(body))
      outgoing.flushHeaders()
    } else {
      outgoing.end(sent.body)
    }
  })
}

/**
 * Runs the gateway in front of the stand-ins until a spec stops it.
 *
 * @param upstreams - The stand-ins.
 * @param options - What the spec changes.
 * @returns The running gateway.
 * @throws {Error} When it exits before it has started, with everything it wrote.
 */
export async function runGateway(upstreams: Upstreams, options: RunOptions = {}): Promise<Running> {
  const run = launch(upstreams, options)
  let exited: number | undefined
  void run.exitCode.then((code) => {
    exited = code
  })
  const started = await waitUntil(
    () => {
      if (exited !== undefined) throw createError(`the gateway exited with code ${exited} before it started:\n${run.written.join('')}`)
      return run.written.find((line) => line.startsWith('started port='))
    },
    { timeout: 10000 }
  )
  const port = Number(started.slice('started port='.length).trim())
  return {
    origin: `http://127.0.0.1:${port}`,
    port,
    written: run.written,
    send: (path, sent = {}) => sendTo(port, path, sent),
    stop: () => {
      run.emit('SIGTERM')
      return run.exitCode
    },
  }
}

/**
 * Runs the gateway and resolves once it has refused to start.
 *
 * @param upstreams - The stand-ins.
 * @param options - What the spec changes.
 * @returns The exit code and everything the runner wrote.
 */
export async function refuseGateway(upstreams: Upstreams, options: RunOptions): Promise<Refusal> {
  const run = launch(upstreams, options)
  return { exitCode: await run.exitCode, output: run.written.join('') }
}

/**
 * Waits for the line the runner writes for a request whose path holds a text.
 *
 * @param gateway - The running gateway.
 * @param path - Text the request's path holds.
 * @returns The line, without its end.
 */
export function requestLine(gateway: Running, path: string): Promise<string> {
  return waitUntil(() => gateway.written.find((line) => line.startsWith('request ') && line.includes(` path=${path} `))?.trimEnd(), {
    timeout: 10000,
  })
}
