import type { RunContext, ServiceDefinition } from '@hyperfrontend/server'
import type { Secret } from '@hyperfrontend/server/environment'
import type { IdentityDeps } from '@hyperfrontend/server/identity'
import type { ShieldConnectionDeps } from '@hyperfrontend/server/shield'
import type { AuditLog, KeyValueStore, MetadataStore } from '@hyperfrontend/server/store'
import type { RunStateEnvironment } from './environment'
import type { DeliveryHook } from './host/github/events'
import type { RunStateSettings } from './settings'
import type { WriteKind, WriteService } from './writes/route'
import { RUN_BOUNDS } from '@hyperfrontend/forge/runs'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { fromEntries, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { chain, cors, defineService, guard, health, readiness, route, router, startService } from '@hyperfrontend/server'
import { defineEnvironment } from '@hyperfrontend/server/environment'
import { bearerToken, createTokenVerifier, requireIdentity, requireRole, serviceKey } from '@hyperfrontend/server/identity'
import { openLines } from '@hyperfrontend/server/lines'
import { excludedClients, openShield, reportRefusals, tripwire } from '@hyperfrontend/server/shield'
import { environmentShape } from './environment'
import { trustedHops } from './gateway-hops'
import { githubEventRoutes } from './host/github/events'
import { createTrust } from './identity/trust'
import { createLimits } from './limits'
import { badgeCache } from './reads/badge-cache'
import { badgeRoutes } from './reads/badges'
import { heldNames } from './reads/held'
import { readRoutes } from './reads/routes'
import { settingsProblems } from './settings'
import { openAttempt } from './writes/attempt'
import { putGraph } from './writes/graph'
import { writePlan } from './writes/plan'
import { endAttempt, reportLeg, reportPhase } from './writes/reports'
import { writeHandler } from './writes/route'
import { reportTasks } from './writes/tasks'

/** The stores the service keeps everything in, and how they are closed. */
export interface RunStateStores {
  /** Every document the service holds. */
  readonly metadata: MetadataStore
  /** The record of every write. */
  readonly audit: AuditLog
  /** The counts of the rate limits. */
  readonly limits: KeyValueStore
  /** Closes the stores, after the listener has closed. */
  close(): Promise<void>
}

/** What the service takes from the process it runs in, so a spec can stand in for each. */
export interface RunStateDeps {
  /** The structural settings: who may write what, which tenants anyone may read, and the limits of a write. */
  readonly settings: RunStateSettings
  /** The service's clock, in milliseconds since the epoch: what stamps a run, an attempt and a change, and what a time in a body is held to. */
  readonly now: () => number
  /** Opens the stores in the directory the environment names, handed the runner's report function for what they report themselves. */
  readonly openStores: (directory: string, report: RunContext['report']) => RunStateStores
  /** The clock and the HTTP function of the token verifier; the system clock and the kernel's own client when omitted. */
  readonly identity?: IdentityDeps
  /** The transport and the clock of the connection to the shield; the global `fetch` and the system clock when omitted. */
  readonly shield?: Omit<ShieldConnectionDeps, 'report'>
}

// note: How long a badge drawn from the store stands before it is drawn again, and the most badges kept: four a held name and four of each repository, bounded
const BADGE_REDRAW_MS = 30_000
const BADGE_CACHE_SIZE = 4096

// note: The tenant the readiness probe asks the store under: a name of the service's own, which holds nothing.
const SERVICE_TENANT = 'run-state'

/**
 * Tells whether a parsed body is a report that says its thing ended.
 *
 * @param body - A parsed JSON body, of any shape.
 * @returns `true` for an object whose `state` is `ended`.
 */
function endsOne(body: unknown): boolean {
  return typeof body === 'object' && body !== null && (body as Readonly<Record<string, unknown>>)['state'] === 'ended'
}

/**
 * Tells whether a parsed body of task reports carries the end of a task.
 *
 * @param body - A parsed JSON body, of any shape.
 * @returns `true` where one of its reports says its task ended.
 */
function endsAny(body: unknown): boolean {
  const tasks = typeof body === 'object' && body !== null ? (body as Readonly<Record<string, unknown>>)['tasks'] : undefined
  return isArray(tasks) && tasks.some(endsOne)
}

/**
 * Lists the repositories whose host may tell the service of the runs it queues: each with a webhook in the settings whose secret is set.
 *
 * @param settings - The structural settings.
 * @param secrets - The secret of each webhook, under the variable its settings name, or null where it is not set.
 * @returns The repositories, with what a delivery is held to.
 */
function hooksOf(settings: RunStateSettings, secrets: Readonly<Record<string, Secret | null>>): DeliveryHook[] {
  return settings.issuers.flatMap((issuer) =>
    issuer.repositories.flatMap(({ tenant, repositoryId, runPagePrefix, webhook }) => {
      const secret = webhook === undefined ? null : (secrets[webhook.variable] as Secret | null)
      return webhook === undefined || secret === null
        ? []
        : [{ tenant, host: issuer.host, repositoryId, runPagePrefix, workflows: webhook.workflows, secret: secret.reveal() }]
    })
  )
}

/**
 * Lists every kind of write the service takes, each with its path, its rule and its size.
 *
 * @returns The method, the pattern and the kind of each write, by the route's name.
 */
function writeKinds(): Readonly<Record<string, readonly ['PUT' | 'POST', string, WriteKind]>> {
  const attempt = '/v1/:tenant/runs/:host/:run/attempts/:attempt'
  const never = (): boolean => false
  return {
    open: ['PUT', attempt, { action: 'attempt.open', maxBytes: RUN_BOUNDS.headerBytes, ends: never, rule: openAttempt }],
    writePlan: ['PUT', `${attempt}/plan`, { action: 'plan.write', maxBytes: RUN_BOUNDS.planBytes, ends: never, rule: writePlan }],
    reportLeg: [
      'PUT',
      `${attempt}/legs/:leg`,
      { action: 'leg.report', maxBytes: RUN_BOUNDS.legReportBytes, ends: endsOne, rule: reportLeg },
    ],
    reportTasks: [
      'POST',
      `${attempt}/legs/:leg/tasks`,
      { action: 'tasks.report', maxBytes: RUN_BOUNDS.taskReportsBytes, ends: endsAny, rule: reportTasks },
    ],
    reportPhase: [
      'PUT',
      `${attempt}/phases/:phase`,
      { action: 'phase.report', maxBytes: RUN_BOUNDS.phaseReportBytes, ends: endsOne, rule: reportPhase },
    ],
    end: ['PUT', `${attempt}/end`, { action: 'attempt.end', maxBytes: RUN_BOUNDS.endBytes, ends: () => true, rule: endAttempt }],
    putGraph: ['PUT', '/v1/:tenant/graph', { action: 'graph.put', maxBytes: RUN_BOUNDS.graphBytes, ends: never, rule: putGraph }],
  }
}

/**
 * Define the run-state service: the state of a pipeline's runs, written by the runs as they go and read by the pipeline, the docs site and the badges.
 *
 * A write is made by a workload of a CI host, proved by a signed token of the host's issuer, or by a service key where a host issues none.
 * The token's claims decide which repository, which run and which try it may write, and whether it writes main runs or change runs; nothing
 * of that is read from a body. Every write is safe to send twice, a thing holds at most one end, and an end that differs from the one held
 * is kept as a conflict that reads as a failure. A read needs no credential. The CI host may also tell the service, through a signed webhook,
 * of the runs it has queued before any of them writes.
 *
 * The service opens its stores before it listens and closes them after its listener, so no request in flight meets a closed store.
 *
 * @param deps - See {@link RunStateDeps}
 * @returns The service as the runner runs it
 *
 * @example Running the service on its SQLite stores
 * ```typescript
 * void runService(defineRunState({ settings: config.immutable, now: dateNow, openStores }))
 * ```
 */
export function defineRunState(deps: RunStateDeps): ServiceDefinition<RunStateEnvironment> {
  const { settings } = deps
  return defineService({
    environment: defineEnvironment(environmentShape(settings)),
    // why: a built service refuses to boot unless the section it runs with is the one it was built with, so the section of the configuration is handed over whole
    immutable: settings,
    lines: (values, { report }) => openLines(values.logs, { report }),
    start: async (values, context) => {
      const problems = settingsProblems(settings)
      if (problems.length > 0) {
        throw createTypeError(['Invalid run-state settings:', ...problems.map((problem) => `  - ${problem}`)].join('\n'))
      }
      const trust = createTrust(settings)
      const stores = deps.openStores(values.data.RUN_STATE_DATA_DIR, context.report)
      const held = heldNames(trust)
      await held.load(stores.metadata, settings.publicTenants).catch(async (error: unknown) => {
        await stores.close()
        throw error
      })
      const service: WriteService = {
        metadata: held.watch(stores.metadata),
        audit: stores.audit,
        trust,
        now: deps.now,
        retainRuns: values.state.RUN_STATE_RETAIN_RUNS,
        limits: createLimits({
          store: stores.limits,
          writes: settings.writeLimits,
          readsPerMinute: values.state.RUN_STATE_READS_PER_MINUTE,
          now: deps.now,
        }),
      }
      const secrets = fromEntries(
        settings.keys.map(
          (key) => [key.name, { secret: values.keys[key.variable], tenant: key.tenant, roles: ['runs:change'], scopes: null }] as const
        )
      )
      const callers = requireIdentity(
        [
          bearerToken(createTokenVerifier({ issuers: trust.issuers }, deps.identity)),
          ...(settings.keys.length > 0
            ? [serviceKey({ realm: 'run-state', keys: secrets as Parameters<typeof serviceKey>[0]['keys'] })]
            : []),
        ],
        { challenge: 'Bearer' }
      )
      const writers = chain(callers.step, requireRole('runs:main', 'runs:change'), service.limits.perCredential)
      const kinds = writeKinds()
      const writes = fromEntries(
        keys(kinds).map((name) => {
          const [method, pattern, kind] = kinds[name] as readonly ['PUT' | 'POST', string, WriteKind]
          return [name, route(method, pattern, guard(writers, writeHandler(service, kind)))] as const
        })
      )
      const reads = readRoutes({ ...service, abandonedAfterMs: values.state.RUN_STATE_ABANDONED_AFTER })
      const cache = badgeCache({ now: deps.now, redrawMs: BADGE_REDRAW_MS, most: BADGE_CACHE_SIZE })
      const badges = badgeRoutes({ ...service, held, cache, abandonedAfterMs: values.state.RUN_STATE_ABANDONED_AFTER })
      const events = githubEventRoutes({
        metadata: service.metadata,
        now: deps.now,
        hooks: hooksOf(settings, values.webhooks),
        deliveries: service.limits.deliveries,
      })
      const shield = openShield(
        { service: 'run-state', origin: values.shield.SHIELD_ORIGIN, key: values.shield.SHIELD_KEY },
        { ...deps.shield, report: context.report }
      )
      const handle = await startService(
        {
          port: values.http.PORT,
          host: values.http.HOST,
          trustedProxyHops: trustedHops(values.http.RUN_STATE_GATEWAY_KEY, values.http.RUN_STATE_TRUSTED_PROXY_HOPS),
          steps: [
            health(),
            readiness({ checks: { store: async () => (await stores.metadata.get(SERVICE_TENANT, 'runs', 'ready')) === null } }),
            excludedClients(shield),
            cors({ origins: values.site.RUN_STATE_ALLOWED_ORIGINS, headers: ['If-None-Match'] }),
            reportRefusals(shield, service.limits.reads),
            router({ ...reads, ...badges, ...events, ...writes }),
            tripwire(shield),
          ],
        },
        { report: context.report }
      ).catch(async (error: unknown) => {
        await shield.close()
        await stores.close()
        throw error
      })
      return {
        port: handle.port,
        close: async (): Promise<void> => {
          await handle.close()
          await shield.close()
          await stores.close()
        },
      }
    },
  })
}
