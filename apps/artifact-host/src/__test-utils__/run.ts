import type { ArtifactHostStores } from '../artifact-host'
import type { ArtifactHostSettings } from '../settings'
import type { StandInIssuer } from './issuer'
import { EventEmitter } from 'node:events'
import { after, afterEach, beforeEach } from 'node:test'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { assign } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseAll, promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { runService } from '@hyperfrontend/server'
import { memoryAuditLog, memoryBlobStore, memoryKeyValueStore, memoryMetadataStore } from '@hyperfrontend/server/store'
import { waitUntil } from '@hyperfrontend/testing'
import { defineArtifactHost } from '../artifact-host'
import { standInIssuers } from './issuer'

/** The tenant every spec publishes and reads unless it says otherwise. */
export const TENANT = 'acme'

/** The secrets of the specs' service keys. */
export const KEYS = {
  local: 'a-publishing-key-of-at-least-32-characters',
  reader: 'a-reading-key-of-at-least-32-characters!!',
  gauge: 'a-gauge-reading-key-of-at-least-32-chars!',
  elsewhere: 'a-key-of-another-tenant-of-32-characters',
}

/** The time every spec's clock starts at: 2026-12-07 00:00:00 UTC. */
export const NOW = 1796601600000

/** The settings a spec's service is built with: an issuer with two repositories, four keys, and two tenants. */
export const SETTINGS: ArtifactHostSettings = {
  issuers: [
    {
      host: 'ci',
      issuer: 'https://issuer.test',
      audience: 'artifact-host',
      jwksUri: 'https://issuer.test/keys',
      repositoryClaim: 'repository_id',
      maxTokenLifetimeMs: null,
      repositories: [
        {
          repositoryId: '42',
          tenant: TENANT,
          grants: [
            {
              name: 'publish',
              role: 'releases:publish',
              claims: { ref: 'refs/heads/main', workflow: 'acme/app/ci.yml', environment: 'artifact-host' },
            },
            { name: 'read', role: 'releases:read', claims: { ref: 'refs/heads/main', workflow: 'acme/app/read.yml' } },
          ],
        },
        {
          repositoryId: '43',
          tenant: 'other',
          grants: [{ name: 'publish', role: 'releases:publish', claims: { ref: 'refs/heads/main' } }],
        },
      ],
    },
  ],
  keys: [
    { name: 'local', variable: 'ARTIFACT_HOST_KEY_LOCAL', tenant: TENANT, role: 'releases:publish' },
    { name: 'reader', variable: 'ARTIFACT_HOST_KEY_READER', tenant: TENANT, role: 'releases:read' },
    { name: 'gauge', variable: 'ARTIFACT_HOST_KEY_GAUGE', tenant: TENANT, role: 'releases:read' },
    { name: 'elsewhere', variable: 'ARTIFACT_HOST_KEY_ELSEWHERE', tenant: 'other', role: 'releases:read' },
  ],
  tenants: [
    {
      tenant: TENANT,
      quotaBytes: 1073741824,
      names: [
        {
          name: 'clock',
          package: '@acme/clock-shell',
          visibility: 'public',
          publishers: ['ci:42:publish', 'key:local'],
          readers: [],
          withdrawn: ['0.9.0'],
        },
        {
          name: 'secret',
          package: '@acme/secret-shell',
          visibility: 'private',
          publishers: ['key:local'],
          readers: ['ci:42:read', 'key:reader'],
          withdrawn: [],
        },
        {
          name: 'gauge',
          package: '@acme/gauge-shell',
          visibility: 'private',
          publishers: ['key:local'],
          readers: ['key:gauge'],
          withdrawn: [],
        },
      ],
    },
    {
      tenant: 'other',
      quotaBytes: 1048576,
      names: [
        {
          name: 'clock',
          package: '@acme/clock-shell',
          visibility: 'public',
          publishers: ['ci:43:publish'],
          readers: ['key:elsewhere'],
          withdrawn: [],
        },
      ],
    },
  ],
  publishLimits: { perCredential: { limit: 10, perMs: 60000 }, perName: { limit: 60, perMs: 3600000 } },
}

/** The clock a spec's service runs on: a spec moves it by hand. */
export interface HandClock {
  /** The time, in milliseconds since the epoch. */
  now: number
}

/** A workload token a request sends as a bearer. */
export interface TokenCredential {
  /** The signed token. */
  readonly token: string
}

/** One of the specs' keys a request sends. */
export interface KeyCredential {
  /** The key's name among the specs' secrets. */
  readonly key: keyof typeof KEYS
}

/** How a request proves who sends it: a workload token, a key's name, or nothing. */
export type Credential = TokenCredential | KeyCredential | null

/** What the service answered. */
export interface Answer {
  /** The status of the answer. */
  readonly status: number
  /** The body: a JSON document parsed, any other body as its bytes, or null for none. */
  readonly body: unknown
  /** The body's bytes as they came. */
  readonly bytes: Buffer
  /** The headers of the answer. */
  readonly headers: Headers
}

/** What a spec may change about a run of the service. */
export interface RunOptions {
  /** Environment variables laid over the run's defaults; an undefined value removes the variable. */
  readonly env?: Readonly<Record<string, string | undefined>>
  /** The settings the service is built with; those of the specs when omitted. */
  readonly settings?: ArtifactHostSettings
  /** Stores that stand in for the memory ones, each where given. */
  readonly stores?: Partial<ArtifactHostStores>
  /** The bytes free on the volume; a terabyte when omitted, and the file system's own count of the data directory for null. */
  readonly freeBytes?: (() => number) | null
}

/** A request a spec sends. */
export interface Sent {
  /** The method; GET when omitted. */
  readonly method?: string
  /** Who sends it. */
  readonly credential?: Credential
  /** The body, sent with its length. */
  readonly body?: Uint8Array
  /** Headers laid over the defaults. */
  readonly headers?: Readonly<Record<string, string>>
}

/** An artifact host running on memory stores, with a stand-in issuer and a stand-in for its process. */
export interface Running {
  /** The address the service answers on. */
  readonly origin: string
  /** The clock the service, its counts and its token verifier read. */
  readonly clock: HandClock
  /** The stores the service runs on. */
  readonly stores: ArtifactHostStores
  /** The stand-in issuer. */
  readonly issuer: StandInIssuer
  /** Everything the runner wrote to its standard streams. */
  readonly written: string[]
  /** Signs a workload token of the specs' repository, which the grant `publish` matches unless the claims say otherwise. */
  token(claims?: Readonly<Record<string, unknown>>, lifetimeSeconds?: number): string
  /** Sends a request. */
  send(path: string, sent?: Sent): Promise<Answer>
  /** Publishes a tarball under a name and version of the specs' tenant. */
  publish(name: string, version: string, body: Uint8Array, credential?: Credential, tenant?: string): Promise<Answer>
  /** Asks the service to stop, as its platform would, and resolves with its exit code. */
  stop(): Promise<number>
}

/** How a service that refused to start ended. */
export interface Refusal {
  /** The exit code of the run. */
  readonly exitCode: number
  /** Everything the runner wrote to its standard streams. */
  readonly output: string
}

/** A run of the service under a stand-in for its process. */
interface Launched {
  /** The exit code of the run. */
  readonly exitCode: Promise<number>
  /** Everything the runner wrote. */
  readonly written: string[]
  /** Sends the stand-in process a signal. */
  readonly emit: (signal: string) => void
  /** The clock of the run. */
  readonly clock: HandClock
  /** The stores of the run. */
  readonly stores: ArtifactHostStores
  /** The issuer of the run. */
  readonly issuer: StandInIssuer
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
// why: a service a hook started is stopped by the spec's own hook, which is never reached when the starting hook throws; and a test's leftover is still here when a hook of its suite threw first
after(() => stopLeft(() => true))

/**
 * Starts the runner on the service with a stand-in for the process, memory stores and a stand-in issuer, and keeps the run until it has
 * ended so that a hook can stop what a test leaves.
 *
 * @param options - What the spec changes about the run.
 * @returns The run.
 */
function launch(options: RunOptions): Launched {
  const written: string[] = []
  const clock = { now: NOW }
  const now = (): number => clock.now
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
      ARTIFACT_HOST_DATA_DIR: '/nowhere',
      ARTIFACT_HOST_KEY_LOCAL: KEYS.local,
      ARTIFACT_HOST_KEY_READER: KEYS.reader,
      ARTIFACT_HOST_KEY_GAUGE: KEYS.gauge,
      ARTIFACT_HOST_KEY_ELSEWHERE: KEYS.elsewhere,
      ...options.env,
    },
    platform: process.platform,
    stdout: output,
    stderr: output,
    exit: () => undefined,
  })
  const stores: ArtifactHostStores = {
    metadata: memoryMetadataStore({}, { now }),
    audit: memoryAuditLog({}, { now }),
    keyValue: memoryKeyValueStore({}, { now }),
    blobs: memoryBlobStore({ maxBytes: 67108864 }, { now }),
    close: () => promiseResolve(),
    ...options.stores,
  }
  const made = standInIssuers(now)
  const issuer = made.create('https://issuer.test')
  const service = defineArtifactHost({
    settings: options.settings ?? SETTINGS,
    now,
    openStores: () => stores,
    ...(options.freeBytes === null ? {} : { freeBytes: options.freeBytes ?? ((): number => 1099511627776) }),
    identity: {
      http: made.http,
      clock: {
        now,
        setTimeout: (callback, ms) => setTimeout(callback, ms),
        clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      },
    },
  })
  const run: Launched = {
    // why: a null build says the service runs from its sources, so no release is looked for beside the spec
    exitCode: runService(service, { process: fake, build: null }),
    written,
    emit: (signal) => fake.emit(signal),
    clock,
    stores,
    issuer,
  }
  launched.add(run)
  void run.exitCode.then(() => {
    launched.delete(run)
    held.delete(run)
  })
  return run
}

/**
 * Writes the headers a credential is sent with.
 *
 * @param credential - Who sends the request.
 * @returns The one header, or none.
 */
function credentialHeaders(credential: Credential): Record<string, string> {
  if (credential === null) {
    return {}
  }
  return 'token' in credential ? { Authorization: `Bearer ${credential.token}` } : { 'X-Api-Key': KEYS[credential.key] }
}

/**
 * Runs the service until a spec stops it.
 *
 * @param options - What the spec changes about the run.
 * @returns The running service.
 * @throws {Error} When the service exits before it has started, with everything it wrote.
 */
export async function runArtifactHost(options: RunOptions = {}): Promise<Running> {
  const run = launch(options)
  let exited: number | undefined
  void run.exitCode.then((code) => {
    exited = code
  })
  const started = await waitUntil(
    () => {
      // why: a service that refuses to boot has said why on its streams, and that is the failure worth reading
      if (exited !== undefined) throw createError(`the service exited with code ${exited} before it started:\n${run.written.join('')}`)
      return run.written.find((line) => line.startsWith('started port='))
    },
    { timeout: 10000 }
  )
  const origin = `http://127.0.0.1:${started.slice('started port='.length).trim()}`
  const send: Running['send'] = async (path, sent = {}) => {
    const response = await fetch(createURL(path, origin), {
      method: sent.method ?? 'GET',
      headers: { ...credentialHeaders(sent.credential ?? null), ...sent.headers },
      ...(sent.body === undefined ? {} : { body: Buffer.from(sent.body) }),
    })
    const bytes = Buffer.from(await response.arrayBuffer())
    const json = (response.headers.get('content-type') ?? '').startsWith('application/json') && bytes.length > 0
    return {
      status: response.status,
      body: json ? parse(bytes.toString('utf8')) : bytes.length === 0 ? null : bytes,
      bytes,
      headers: response.headers,
    }
  }
  let signed = 0
  return {
    origin,
    clock: run.clock,
    stores: run.stores,
    issuer: run.issuer,
    written: run.written,
    // why: every token carries an id of its own, as an issuer's do, so that each counts as a credential of its own
    token: (claims = {}, lifetimeSeconds) =>
      run.issuer.sign(
        {
          aud: 'artifact-host',
          jti: `token-${(signed += 1)}`,
          repository_id: '42',
          ref: 'refs/heads/main',
          workflow: 'acme/app/ci.yml',
          environment: 'artifact-host',
          ...claims,
        },
        lifetimeSeconds
      ),
    send,
    publish: (name, version, body, credential = { key: 'local' }, tenant = TENANT) =>
      send(`/v1/${tenant}/releases/${name}/${version}`, {
        method: 'PUT',
        credential,
        body,
        headers: { 'Content-Type': 'application/gzip' },
      }),
    stop: () => {
      // why: the runner holds the process until the service is stopped; once it has stopped nothing listens for the signal
      run.emit('SIGTERM')
      return run.exitCode
    },
  }
}

/**
 * Runs the service and resolves once it has refused to start.
 *
 * @param options - What the spec changes about the run.
 * @returns The exit code and everything the runner wrote.
 */
export async function refuseArtifactHost(options: RunOptions): Promise<Refusal> {
  const run = launch(options)
  return { exitCode: await run.exitCode, output: run.written.join('') }
}
