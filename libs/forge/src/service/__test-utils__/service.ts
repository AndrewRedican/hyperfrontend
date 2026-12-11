import type { IncomingMessage } from 'node:http'
import type { ForgeOptions, ForgeStores } from '../runtime'
import type { ForgeSettings } from '../settings'
import type { StandInIssuers } from './issuer'
import { subscribe, unsubscribe } from 'node:diagnostics_channel'
import { EventEmitter } from 'node:events'
import { request } from 'node:http'
import { after, afterEach, beforeEach } from 'node:test'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { assign, entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise, promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { runService } from '@hyperfrontend/server'
import { defineForge } from '../define'
import { memoryStores } from './stores'

/** The settings a spec's instance runs with unless it says otherwise: one namespace and one provider. */
export const SETTINGS: ForgeSettings = {
  schema: 1,
  site: { name: 'Spec Forge' },
  owners: [],
  namespaces: ['acme'],
  signIn: [{ name: 'one', label: 'One', issuer: 'https://one.test', clientId: 'forge', scopes: ['openid'] }],
  outbound: [],
  credentials: [],
  hookSecrets: [],
}

/** A key ring the sessions accept: one key of 32 bytes. */
export const SESSION_KEYS = `k1:${Buffer.alloc(32, 7).toString('base64url')}`

/** The clock a spec's instance reads; a spec moves it by hand. */
export interface HandClock {
  /** Wall time in milliseconds. */
  now: number
}

/** What a spec may change about its instance. */
export interface SpecForgeSetup {
  /** The data directory. */
  readonly dataDir: string
  /** Variables laid over the defaults; an undefined value removes one. */
  readonly env?: Readonly<Record<string, string | undefined>>
  /** The settings; the specs' own when omitted. */
  readonly settings?: ForgeSettings
  /** Options laid over the specs' own: memory stores on the hand clock, and no shield. */
  readonly options?: Partial<ForgeOptions>
  /** The stores; memory stores on the hand clock when omitted. */
  readonly stores?: ForgeStores
  /** The hand clock; a new one at 2026-12-09 when omitted. */
  readonly clock?: HandClock
  /** Sends the stand-in process its stop signal this long after the run began, for a start that waits; never when omitted. */
  readonly stopAfterMs?: number
}

/** An answer of the instance. */
export interface SpecAnswer {
  /** The status. */
  readonly status: number
  /** The headers. */
  readonly headers: Headers
  /** The body as text. */
  readonly body: string
}

/** A spec's instance, running under a stand-in for its process. */
export interface SpecForge {
  /** The origin it answers on. */
  readonly origin: string
  /** Everything the runner wrote. */
  readonly written: string[]
  /** The stores it runs on. */
  readonly stores: ForgeStores
  /** Its clock. */
  readonly clock: HandClock
  /** Sends a request. */
  send(method: string, path: string, headers?: Readonly<Record<string, string>>, body?: string): Promise<SpecAnswer>
  /** The requests for a path and query its listener has taken in, each counted before the instance judges it, so one that then waits for a slot or a lock is counted while it waits. */
  arrivals(path: string): number
  /** Asks it to stop, as its platform would, and resolves with its exit code. */
  stop(): Promise<number>
}

/** A run that ended, with what it wrote. */
export interface SpecRun {
  /** The exit code. */
  readonly exitCode: number
  /** Everything the runner wrote. */
  readonly output: string
}

/** What Node publishes when a listener of the process takes a request in, before any handler is called. */
interface RequestStart {
  /** The request. */
  readonly request: IncomingMessage
}

/** A run of an instance under a stand-in for its process. */
interface Launched {
  /** The exit code, once the run has ended. */
  readonly exitCode: Promise<number>
  /** Everything the runner wrote. */
  readonly written: string[]
  /** Sends the stand-in process a signal. */
  readonly emit: (signal: string) => void
  /** The stores of the run. */
  readonly stores: ForgeStores
  /** The clock of the run. */
  readonly clock: HandClock
}

// note: The runs that have not ended, and those among them that were going when a test began: a hook started those, so they are the file's to stop.
const running = createSet<Launched>()
const held = createSet<Launched>()

/**
 * Stops the runs still going that a filter picks, as their platform would, and waits until each has ended.
 *
 * @param pick - Tells whether a run is stopped now.
 * @returns A promise that settles once every picked run has ended.
 */
async function stopLeft(pick: (run: Launched) => boolean): Promise<void> {
  const left = [...running].filter(pick)
  for (const run of left) run.emit('SIGTERM')
  await promiseAll(left.map((run) => run.exitCode))
}

// why: a test that throws or times out before its own stop leaves a listener, two schedules and perhaps a child, and a spec file's process that still holds one never exits
beforeEach(() => {
  for (const run of running) held.add(run)
})
afterEach(() => stopLeft((run) => !held.has(run)))
// why: an instance a hook started is stopped by the spec's own hook, which is never reached when the starting hook throws; and a test's leftover is still here when a hook of its suite threw first
after(() => stopLeft(() => true))

/**
 * Starts an instance under a stand-in for its process, and keeps the run until it has ended so that a hook can stop what a test leaves.
 *
 * @param setup - What differs from the specs' instance.
 * @returns The run's exit code, what it wrote, the signal it is sent, its stores and its clock.
 */
function launch(setup: SpecForgeSetup): Launched {
  const written: string[] = []
  const clock = setup.clock ?? { now: 1765238400000 }
  const output = {
    write: (text: string, done?: () => void): void => {
      written.push(text)
      done?.()
    },
  }
  const env: Record<string, string | undefined> = {
    PORT: '0',
    HOST: '127.0.0.1',
    FORGE_ORIGIN: 'http://127.0.0.1:8080',
    FORGE_DATA_DIR: setup.dataDir,
    FORGE_SESSION_KEYS: SESSION_KEYS,
    ...setup.env,
  }
  const fake = assign(new EventEmitter(), { env, platform: process.platform, stdout: output, stderr: output, exit: () => undefined })
  const stores = setup.stores ?? memoryStores(() => clock.now)
  const service = defineForge({
    settings: setup.settings ?? SETTINGS,
    openStores: () => stores,
    shield: null,
    now: () => clock.now,
    ...setup.options,
  })
  const run: Launched = {
    // why: a null build says the service runs from its sources, so no release is looked for beside the spec
    exitCode: runService(service, { process: fake, build: null }),
    written,
    emit: (signal) => fake.emit(signal),
    stores,
    clock,
  }
  running.add(run)
  void run.exitCode.then(() => {
    running.delete(run)
    held.delete(run)
  })
  return run
}

/**
 * Runs an instance that is expected to refuse to start.
 *
 * @param setup - What differs from the specs' instance.
 * @returns The exit code and what it wrote.
 *
 * @example A start refused for its settings
 * ```typescript
 * const run = await refusedForge({ dataDir, settings: { ...SETTINGS, namespaces: [] } })
 * ```
 */
export async function refusedForge(setup: SpecForgeSetup): Promise<SpecRun> {
  const run = launch(setup)
  const stopping = setup.stopAfterMs === undefined ? undefined : setTimeout(() => run.emit('SIGTERM'), setup.stopAfterMs)
  const exitCode = await run.exitCode
  if (stopping !== undefined) clearTimeout(stopping)
  return { exitCode, output: run.written.join('') }
}

/**
 * Sends a request with `node:http`, which, unlike `fetch`, adds no header of its own: a `Sec-Fetch-Mode` would make the transport take
 * every request for a browser's.
 *
 * @param origin - The instance's origin.
 * @param method - The HTTP method.
 * @param path - The path and query.
 * @param headers - The request's headers, sent as given.
 * @param body - The body, as text in Latin-1 for bytes, or none.
 * @returns The answer.
 */
function sendRaw(
  origin: string,
  method: string,
  path: string,
  headers: Readonly<Record<string, string>>,
  body: string | undefined
): Promise<SpecAnswer> {
  return createPromise((resolve, reject) => {
    const outgoing = request(
      `${origin}${path}`,
      { method, headers: { ...headers, ...(body === undefined ? {} : { 'Content-Length': `${Buffer.byteLength(body, 'latin1')}` }) } },
      (incoming) => {
        const chunks: Buffer[] = []
        incoming.on('data', (chunk: Buffer) => chunks.push(chunk))
        incoming.on('error', reject)
        incoming.on('end', () => {
          const answer = new Headers()
          for (const [name, value] of entries(incoming.headers)) for (const one of [value ?? []].flat()) answer.append(name, one)
          resolve({ status: incoming.statusCode as number, headers: answer, body: Buffer.concat(chunks).toString('utf8') })
        })
      }
    )
    outgoing.on('error', reject)
    outgoing.end(body === undefined ? undefined : Buffer.from(body, 'latin1'))
  })
}

/**
 * Waits for an instance's started line, polling what it wrote.
 *
 * @param written - What the runner wrote, as it grows.
 * @param exited - The exit code once the run has ended, else `undefined`.
 * @returns The line that names the port it listens on.
 */
async function startedLine(written: readonly string[], exited: () => number | undefined): Promise<string> {
  for (let waited = 0; waited < 20000; waited += 10) {
    const line = written.find((text) => text.startsWith('started port='))
    if (line !== undefined) return line
    const code = exited()
    if (code !== undefined) throw createError(`the instance exited with code ${code} before it started:\n${written.join('')}`)
    await createPromise<void>((resolve) => setTimeout(() => resolve(), 10))
  }
  throw createError(`the instance did not start within 20 s:\n${written.join('')}`)
}

/**
 * Starts an instance and waits for its started line.
 *
 * @param setup - What differs from the specs' instance.
 * @returns The running instance.
 *
 * @example A request to a spec's instance
 * ```typescript
 * const forge = await startForge({ dataDir: temp.path })
 * const answer = await forge.send('GET', '/readyz')
 * await forge.stop()
 * ```
 */
export async function startForge(setup: SpecForgeSetup): Promise<SpecForge> {
  const run = launch(setup)
  let exited: number | undefined
  void run.exitCode.then((code) => {
    exited = code
  })
  const started = await startedLine(run.written, () => exited)
  const port = started.slice('started port='.length).trim()
  const origin = `http://127.0.0.1:${port}`
  const arrived = createMap<string, number>()
  const count = (message: unknown): void => {
    const { socket, url } = (message as RequestStart).request
    if (`${socket.localPort}` === port) arrived.set(url as string, (arrived.get(url as string) ?? 0) + 1)
  }
  subscribe('http.server.request.start', count)
  void run.exitCode.then(() => unsubscribe('http.server.request.start', count))
  return {
    origin,
    written: run.written,
    stores: run.stores,
    clock: run.clock,
    send: (method, path, headers = {}, body = undefined) => sendRaw(origin, method, path, headers, body),
    arrivals: (path) => arrived.get(path) ?? 0,
    stop: () => {
      run.emit('SIGTERM')
      return run.exitCode
    },
  }
}

/** A provider as a spec names it. */
export interface SpecProvider {
  /** Its name in the routes. */
  readonly name: string
  /** Its issuer. */
  readonly issuer: string
}

/**
 * Signs a person in through a provider of a spec's instance: begins the flow, arranges the stand-in issuer's answer, completes the callback.
 *
 * @param forge - The running instance.
 * @param issuers - The stand-in issuers it was given.
 * @param provider - The provider's name and issuer.
 * @param claims - The id token's claims beside the issuer's own, `sub` among them.
 * @returns The session cookie, as a `Cookie` header holds it.
 *
 * @example An owner's session
 * ```typescript
 * const cookie = await signIn(forge, issuers, { name: 'one', issuer: 'https://one.test' }, { sub: 'owner-1' })
 * ```
 */
export async function signIn(
  forge: SpecForge,
  issuers: StandInIssuers,
  provider: SpecProvider,
  claims: Readonly<Record<string, unknown>>
): Promise<string> {
  const begun = await forge.send('GET', `/-/auth/${provider.name}/sign-in`, { 'Sec-Fetch-Site': 'same-origin' })
  const authorize = createURL(begun.headers.get('location') as string)
  const flow = (begun.headers.getSetCookie()[0] as string).split(';')[0] as string
  const code = `code-${(signedIn += 1)}`
  issuers.arrange(code, { nonce: authorize.searchParams.get('nonce') as string, claims })
  const state = authorize.searchParams.get('state') as string
  const done = await forge.send(
    'GET',
    `/-/auth/${provider.name}/callback?code=${code}&state=${state}&iss=${encodeURIComponent(provider.issuer)}`,
    { Cookie: flow }
  )
  const session = done.headers.getSetCookie().find((line) => !line.startsWith(flow.split('=')[0] as string))
  if (session === undefined) throw createError(`the sign-in was not completed: ${done.status} ${done.body}`)
  return session.split(';')[0] as string
}

// note: The codes of the sign-ins the specs arranged, so each is its own.
let signedIn = 0
