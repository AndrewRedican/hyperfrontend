import type {
  AttemptEnd,
  AttemptRef,
  LegReport,
  PhaseReport,
  RunHeader,
  RunPlan,
  RunStatePaths,
  TaskReport,
} from '@hyperfrontend/forge/runs'
import type { RunStateStores } from '../run-state'
import type { RunStateSettings } from '../settings'
import type { StandInIssuer } from './issuer'
import { EventEmitter } from 'node:events'
import { after, afterEach, beforeEach } from 'node:test'
import { runStatePaths } from '@hyperfrontend/forge/runs'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { assign } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseAll, promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { runService } from '@hyperfrontend/server'
import { memoryAuditLog, memoryKeyValueStore, memoryMetadataStore } from '@hyperfrontend/server/store'
import { waitUntil } from '@hyperfrontend/testing'
import { defineRunState } from '../run-state'
import { CHANGE_HEADER, COMMIT, END, MAIN_HEADER, MAIN_PLAN, NOW, PLAN, RUN_PAGES } from './documents'
import { standInIssuers } from './issuer'

/** The site the running service lets read it from a browser. */
export const SITE = 'https://site.example'

/** The tenant every spec writes and reads unless it says otherwise. */
export const TENANT = 'acme-app'

/** The secret of the one service key of the specs' settings. */
export const KEY_SECRET = 'a-service-key-of-at-least-32-characters'

/** The key the specs' gateway is known by: the running service refuses a request without it, so `send` presents it unless a spec says otherwise. */
export const GATEWAY_SECRET = 'a-gateway-key-the-specs-know-it-by-00040'

/** The secret of the webhook of the specs' repository on the host `ci`. */
export const WEBHOOK_SECRET = 'a-webhook-secret-of-at-least-32-characters'

/** The workflow files whose runs the specs' webhook lists. */
export const WORKFLOWS: readonly string[] = ['.ci/workflows/change.yml', '.ci/workflows/main.yml']

/** The settings a spec's service is built with: an issuer that numbers its tries, one that does not, a key, a public and a private tenant. */
export const SETTINGS: RunStateSettings = {
  issuers: [
    {
      host: 'ci',
      issuer: 'https://issuer.test',
      audience: 'run-state',
      jwksUri: 'https://issuer.test/keys',
      repositoryClaim: 'repository_id',
      runClaim: 'run_id',
      attemptClaim: 'run_attempt',
      maxTokenLifetimeMs: null,
      repositories: [
        {
          repositoryId: '42',
          tenant: TENANT,
          runPagePrefix: RUN_PAGES,
          phases: ['plan', 'release'],
          coverageLeg: 'linux',
          webhook: { variable: 'RUN_STATE_WEBHOOK_ACME', workflows: WORKFLOWS },
          grants: [
            {
              name: 'main',
              role: 'runs:main',
              refClaim: 'ref',
              refPattern: 'refs/heads/main',
              definitionClaim: 'workflow',
              definitionPattern: '*/ci-main.yml@refs/heads/main',
              commitClaim: 'sha',
            },
            {
              name: 'change',
              role: 'runs:change',
              refClaim: 'ref',
              refPattern: 'refs/pull/{change}/merge',
              definitionClaim: 'workflow',
              definitionPattern: '*/ci-pr.yml@*',
              commitClaim: null,
            },
          ],
        },
        {
          repositoryId: '43',
          tenant: 'acme-private',
          runPagePrefix: RUN_PAGES,
          phases: [],
          coverageLeg: 'linux',
          grants: [
            {
              name: 'main',
              role: 'runs:main',
              refClaim: 'ref',
              refPattern: 'refs/heads/main',
              definitionClaim: 'workflow',
              definitionPattern: '*/ci-main.yml@refs/heads/main',
              commitClaim: null,
            },
          ],
        },
      ],
    },
    {
      host: 'loose',
      issuer: 'https://loose.test',
      audience: 'run-state',
      jwksUri: 'https://loose.test/keys',
      repositoryClaim: 'project_id',
      runClaim: 'pipeline_id',
      attemptClaim: null,
      maxTokenLifetimeMs: 120000,
      repositories: [
        {
          repositoryId: '42',
          tenant: TENANT,
          runPagePrefix: RUN_PAGES,
          phases: ['plan'],
          coverageLeg: 'linux',
          grants: [
            {
              name: 'main',
              role: 'runs:main',
              refClaim: 'ref',
              refPattern: 'main',
              definitionClaim: 'config',
              definitionPattern: '*/.ci.yml',
              commitClaim: null,
            },
          ],
        },
      ],
    },
  ],
  keys: [{ name: 'keyed-ci', variable: 'RUN_STATE_KEY_KEYED', host: 'keyed', tenant: TENANT, runPagePrefix: RUN_PAGES, phases: ['plan'] }],
  publicTenants: [TENANT],
  writeLimits: { perCredential: { limit: 600, perMs: 60000 }, perRun: { limit: 6000, perMs: 60000 } },
}

/** The clock a spec's service runs on: a spec moves it by hand. */
export interface HandClock {
  /** The time, in milliseconds since the epoch. */
  now: number
}

/** The two stand-in issuers of a spec's service. */
export interface SpecIssuers {
  /** The issuer that numbers its tries: the host `ci`. */
  readonly ci: StandInIssuer
  /** The issuer that does not: the host `loose`. */
  readonly loose: StandInIssuer
}

/** How a service that refused to start ended. */
export interface Refusal {
  /** The exit code of the run. */
  readonly exitCode: number
  /** Everything the runner wrote to its standard streams. */
  readonly output: string
}

/** What a spec may change about a run of the service. */
export interface RunOptions {
  /** Environment variables laid over the run's defaults; an undefined value removes the variable. */
  readonly env?: Readonly<Record<string, string | undefined>>
  /** The settings the service is built with; those of the specs when omitted. */
  readonly settings?: RunStateSettings
  /** Stores that stand in for the memory ones, each where given. */
  readonly stores?: Partial<RunStateStores>
}

/** What the service answered. */
export interface Answer {
  /** The status of the answer. */
  readonly status: number
  /** The body: a JSON document parsed, any other text as it is, or null for none. */
  readonly body: unknown
  /** The headers of the answer. */
  readonly headers: Headers
}

/** Which workload a token is signed for. */
export interface Workload {
  /** Whether the job is of a main run or of a change run. */
  readonly kind: 'main' | 'change'
  /** The run's id. */
  readonly run: string
  /** Which try of the run; the first when omitted. */
  readonly attempt?: number
  /** The change request a change run checks; 218 when omitted. */
  readonly change?: string
  /** Claims laid over the workload's own. */
  readonly claims?: Readonly<Record<string, unknown>>
  /** Which host writes: `ci`, whose issuer numbers its tries, `loose`, whose issuer does not, or `keyed`, which writes with the service key; `ci` when omitted. */
  readonly host?: 'ci' | 'loose' | 'keyed'
}

/** One workload writing one attempt: each write of the contract, with a sample body where none is given. */
export interface Session {
  /** The attempt the workload writes. */
  readonly ref: AttemptRef
  /** The token the workload presents, or null for one that writes with the service key. */
  readonly token: string | null
  /** Opens the attempt. */
  open(header?: RunHeader): Promise<Answer>
  /** Writes its plan. */
  plan(plan?: RunPlan): Promise<Answer>
  /** Writes a leg's report. */
  leg(report: LegReport): Promise<Answer>
  /** Writes reports of tasks of a leg. */
  tasks(leg: string, reports: readonly TaskReport[]): Promise<Answer>
  /** Writes a phase's report. */
  phase(report: PhaseReport): Promise<Answer>
  /** Ends the attempt. */
  end(end?: AttemptEnd): Promise<Answer>
  /** Writes the graph. */
  graph(document: unknown): Promise<Answer>
}

/** A run-state service running on memory stores, with stand-in issuers and a stand-in for its process. */
export interface Running {
  /** The address the service answers on. */
  readonly origin: string
  /** The clock the service, its stores' counts and its token verifier read; a spec moves it by hand. */
  readonly clock: HandClock
  /** The paths of the specs' tenant. */
  readonly paths: RunStatePaths
  /** The stores the service runs on. */
  readonly stores: RunStateStores
  /** The issuer that numbers its tries, and the one that does not. */
  readonly issuers: SpecIssuers
  /** Everything the runner wrote to its standard streams. */
  readonly written: string[]
  /** Signs the token of a workload of the issuer that numbers its tries. */
  token(workload: Workload): string
  /** Sends a request as the gateway would, with a bearer token where one is given and a JSON body where one is given. */
  send(method: string, path: string, token?: string | null, body?: unknown, headers?: Readonly<Record<string, string>>): Promise<Answer>
  /** Makes the writes of one workload for one attempt. */
  session(workload: Workload): Session
  /** Asks the service to stop, as its platform would, and resolves with its exit code. */
  stop(): Promise<number>
}

/** A run of the service under a stand-in for its process. */
interface Launched {
  /** The exit code of the run, settled once the service has stopped or refused to start. */
  readonly exitCode: Promise<number>
  /** Everything the runner wrote to its standard streams. */
  readonly written: string[]
  /** Sends the stand-in process a signal. */
  readonly emit: (signal: string) => void
  /** The clock of the run. */
  readonly clock: HandClock
  /** The stores of the run. */
  readonly stores: RunStateStores
  /** The issuers of the run. */
  readonly issuers: SpecIssuers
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
 * Starts the runner on the service with a stand-in for the process, memory stores and stand-in issuers, and keeps the run until it has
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
      RUN_STATE_ALLOWED_ORIGINS: SITE,
      RUN_STATE_DATA_DIR: '/nowhere',
      RUN_STATE_GATEWAY_KEY: GATEWAY_SECRET,
      RUN_STATE_KEY_KEYED: KEY_SECRET,
      RUN_STATE_WEBHOOK_ACME: WEBHOOK_SECRET,
      ...options.env,
    },
    platform: process.platform,
    stdout: output,
    stderr: output,
    exit: () => undefined,
  })
  const stores: RunStateStores = {
    metadata: memoryMetadataStore({ maxDocumentBytes: 8388608 }, { now }),
    audit: memoryAuditLog({}, { now }),
    limits: memoryKeyValueStore({}, { now }),
    close: () => promiseResolve(),
    ...options.stores,
  }
  const made = standInIssuers(now)
  const issuers = { ci: made.create('https://issuer.test'), loose: made.create('https://loose.test') }
  const service = defineRunState({
    settings: options.settings ?? SETTINGS,
    now,
    openStores: () => stores,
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
    issuers,
  }
  launched.add(run)
  void run.exitCode.then(() => {
    launched.delete(run)
    held.delete(run)
  })
  return run
}

/**
 * Reads an answer's body: a JSON document parsed, any other text as it is.
 *
 * @param response - What `fetch` resolved with, its body unread.
 * @returns The body, or null for an empty one.
 */
async function bodyOf(response: Response): Promise<unknown> {
  const text = await response.text()
  if (text === '') {
    return null
  }
  return (response.headers.get('content-type') ?? '').startsWith('application/json') ? parse(text) : text
}

/**
 * Writes the claims of a workload token of the issuer that numbers its tries, as the CI host of the specs' repository signs them.
 *
 * @param workload - Which workload the token is for; its host is not read.
 * @param id - The token's own id.
 * @returns The claims, with those the workload lays over them.
 */
export function ciClaims(workload: Workload, id: string): Record<string, unknown> {
  const { kind, run, attempt = 1, change = '218', claims = {} } = workload
  return {
    aud: 'run-state',
    jti: id,
    repository_id: '42',
    run_id: run,
    run_attempt: `${attempt}`,
    ref: kind === 'main' ? 'refs/heads/main' : `refs/pull/${change}/merge`,
    workflow:
      kind === 'main'
        ? 'acme/app/.github/workflows/ci-main.yml@refs/heads/main'
        : `acme/app/.github/workflows/ci-pr.yml@refs/pull/${change}/merge`,
    sha: COMMIT,
    ...claims,
  }
}

/**
 * Runs the service until a spec stops it.
 *
 * @param options - What the spec changes about the run.
 * @returns The running service.
 * @throws {Error} When the service exits before it has started, with everything it wrote.
 */
export async function runRunState(options: RunOptions = {}): Promise<Running> {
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
  const paths = runStatePaths(TENANT)
  const send: Running['send'] = async (method, path, token = null, body = undefined, headers = {}) => {
    const response = await fetch(createURL(path, origin), {
      method,
      headers: {
        'X-Gateway-Key': GATEWAY_SECRET,
        ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : stringify(body) }),
    })
    return { status: response.status, body: await bodyOf(response), headers: response.headers }
  }
  let signed = 0
  // why: every token carries an id of its own, as an issuer's do, so that each counts as a credential of its own
  const token: Running['token'] = (workload) =>
    workload.host === 'loose'
      ? run.issuers.loose.sign(
          {
            aud: 'run-state',
            jti: `token-${(signed += 1)}`,
            project_id: '42',
            pipeline_id: workload.run,
            ref: 'main',
            config: 'acme/app/.ci.yml',
            ...workload.claims,
          },
          60
        )
      : run.issuers.ci.sign(ciClaims(workload, `token-${(signed += 1)}`))
  return {
    origin,
    clock: run.clock,
    paths,
    stores: run.stores,
    issuers: run.issuers,
    written: run.written,
    token,
    send,
    session: (workload) => {
      const host = workload.host ?? 'ci'
      const ref: AttemptRef = { host, run: workload.run, attempt: workload.attempt ?? 1 }
      const signed = host === 'keyed' ? null : token(workload)
      const keyed = host === 'keyed' ? { 'X-Api-Key': KEY_SECRET } : {}
      const write = (method: string, path: string, body: unknown): Promise<Answer> => send(method, path, signed, body, keyed)
      const main = workload.kind === 'main'
      return {
        ref,
        token: signed,
        open: (header = main ? MAIN_HEADER : CHANGE_HEADER) => write('PUT', paths.attempt(ref), header),
        plan: (plan = main ? MAIN_PLAN : PLAN) => write('PUT', paths.plan(ref), plan),
        leg: (report) => write('PUT', paths.leg(ref, report.leg), report),
        tasks: (leg, reports) => write('POST', paths.tasks(ref, leg), { schema: 1, tasks: reports }),
        phase: (report) => write('PUT', paths.phase(ref, report.phase), report),
        end: (end = END) => write('PUT', paths.end(ref), end),
        graph: (document) => write('PUT', `${paths.graph}?host=${ref.host}&run=${ref.run}&attempt=${ref.attempt}`, document),
      }
    },
    stop: () => {
      // why: the runner holds the process until the service is stopped; once it has stopped nothing listens for the signal
      run.emit('SIGTERM')
      return run.exitCode
    },
  }
}

/**
 * Runs the service with settings or an environment it must refuse.
 *
 * @param options - What the spec changes about the run.
 * @returns The exit code and what the runner wrote.
 */
export async function refuseRunState(options: RunOptions): Promise<Refusal> {
  const run = launch(options)
  return { exitCode: await run.exitCode, output: run.written.join('') }
}
