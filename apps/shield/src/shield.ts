import type { FailureEvent, RunContext, ServiceDefinition, TurnEvent } from '@hyperfrontend/server'
import type { Secret } from '@hyperfrontend/server/environment'
import type { Identified } from '@hyperfrontend/server/identity'
import type { AuditLog, KeyValueStore, MetadataStore } from '@hyperfrontend/server/store'
import type { EdgeFetch } from './edge'
import type { ShieldEnvironment } from './environment'
import type { MetaFetch } from './host/github/meta'
import type { ShieldSettings } from './settings'
import { randomBytes } from 'node:crypto'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { freeze, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { defineService, health, readiness, router, startSchedule, startService } from '@hyperfrontend/server'
import { defineEnvironment } from '@hyperfrontend/server/environment'
import { credentialKey, requireIdentity, serviceKey } from '@hyperfrontend/server/identity'
import { openLines } from '@hyperfrontend/server/lines'
import { defineReasons } from '@hyperfrontend/server/shield'
import { rateLimit } from '@hyperfrontend/server/store'
import { createEdgeSync } from './edge-sync'
import { environmentShape } from './environment'
import { githubMetaRanges } from './host/github/meta'
import { openKin } from './kin'
import { withoutUnchangedLists } from './lines'
import { createPolicy } from './policy'
import { consumerRoutes } from './routes/consumers'
import { operatorRoutes } from './routes/operator'
import { settingsProblems } from './settings-problems'
import { openLedger } from './state/ledger'

/** The stores the shield keeps its decisions in, and how they are closed. */
export interface ShieldStores {
  /** The exclusions, the allowances and the published kin ranges. */
  readonly metadata: MetadataStore
  /** The record of every decision. */
  readonly audit: AuditLog
  /** The counts of the report limit. */
  readonly keyValue: KeyValueStore
  /** Closes the stores, after the listener and the schedules have closed. */
  close(): Promise<void>
}

/** What the shield takes from the process it runs in, so a spec can stand in for each. */
export interface ShieldDeps {
  /** The structural settings. */
  readonly settings: ShieldSettings
  /** The clock, in milliseconds since the epoch. */
  readonly now: () => number
  /** Opens the stores in the directory the environment names, handed the runner's report function. */
  readonly openStores: (directory: string, report: RunContext['report']) => ShieldStores
  /** The transport to GitHub's meta document. */
  readonly fetchKin: MetaFetch
  /** The transport to the platform's API. */
  readonly fetchEdge: EdgeFetch
}

// note: How often ended exclusions are removed and the edge is brought up to date, and how often GitHub's ranges are read again.
const MINUTE_MS = 60000
const DAY_MS = 86400000

// note: How many reports of offences one consumer may send a minute: one batch a second, and room for a burst.
const REPORTS_PER_MINUTE = 120

// note: The id the readiness probe asks the store for: a name of the service's own, which holds nothing.
const READY_PROBE = 'ready'

/**
 * Makes a key nobody holds: random, never written down, gone with the process.
 *
 * @returns The key, behind `reveal` as the environment's are.
 */
function unheldKey(): Secret {
  const key = randomBytes(48).toString('base64url')
  return freeze({ reveal: () => key })
}

/**
 * Leaves out of the log a turn that completed: the expiry and the edge run every minute, and what they decide is in the audit log.
 *
 * @param report - The runner's report, which writes each event as a line.
 * @returns The report the schedules are given.
 */
function quietTurns(report: RunContext['report']): (event: TurnEvent | FailureEvent) => void {
  return (event) => {
    if (event.type !== 'turn' || event.outcome !== 'completed') {
      report(event)
    }
  }
}

/**
 * Define the shield: one list of excluded clients for every service. Consumers report the offences their steps catch; the shield decides by
 * one policy, records every decision with its reason codes, serves the list back, removes what has ended, softens what may be ours by
 * GitHub's published ranges, and pushes the IPv4 exclusions to the edge of the public services. The operator decides by hand through the
 * same routes. It listens on the private network only.
 *
 * @param deps - See {@link ShieldDeps}
 * @returns The service as the runner runs it
 * @throws {TypeError} At start, `Invalid shield settings:` with one line per problem of the settings.
 *
 * @example
 * ```typescript
 * void runService(defineShield({ settings: config.immutable, now: dateNow, openStores, fetchKin: fetch, fetchEdge: fetch }))
 * ```
 */
export function defineShield(deps: ShieldDeps): ServiceDefinition<ShieldEnvironment> {
  const { settings, now } = deps
  return defineService({
    environment: defineEnvironment(environmentShape(settings)),
    // why: a built service refuses to boot unless the section it runs with is the one it was built with, so the section of the configuration is handed over whole
    immutable: settings,
    lines: (values, { report }) => withoutUnchangedLists(openLines(values.logs, { report })),
    start: async (values, context) => {
      const problems = settingsProblems(settings)
      if (problems.length > 0) {
        throw createTypeError(['Invalid shield settings:', ...problems.map((problem) => `  - ${problem}`)].join('\n'))
      }
      const catalog = defineReasons(settings.reasons)
      const stores = deps.openStores(values.data.SHIELD_DATA_DIR, context.report)
      const { tenant } = settings
      const opened = await promiseAll([
        // why: a document that does not read is left in the store for the operator and reported, never served
        openLedger(stores.metadata, tenant, () =>
          context.report({ type: 'failure', code: 'document-unreadable', name: 'TypeError', method: null, route: null, path: null })
        ),
        openKin({
          listed: settings.kin.ranges,
          published: settings.kin.github === null ? null : githubMetaRanges({ ...settings.kin.github, fetch: deps.fetchKin }),
          store: stores.metadata,
          tenant,
          now,
        }),
      ]).catch(async (error: unknown) => {
        await stores.close()
        throw error
      })
      const [ledger, kin] = opened
      const policy = createPolicy({ ledger, catalog, kin, audit: stores.audit, tenant, now })
      const keys = fromEntries(
        settings.callers.map((caller) => [
          caller.name,
          {
            // why: a key not set yet is one nobody holds, so the caller is refused like any wrong key and nothing else changes
            secret: values.keys[caller.variable] ?? unheldKey(),
            tenant,
            roles: caller.role === 'operator' ? ['exclusions:read', 'exclusions:write'] : ['exclusions:read', 'offences:report'],
            scopes: null,
          },
        ])
      )
      const callers = requireIdentity([serviceKey({ realm: 'shield', keys: keys as Parameters<typeof serviceKey>[0]['keys'] })], {
        challenge: null,
      })
      const reportLimit = rateLimit<Identified>(
        {
          name: 'reports',
          store: stores.keyValue,
          limit: REPORTS_PER_MINUTE,
          perMs: MINUTE_MS,
          subject: (_request, step) => ({ tenant, key: credentialKey(step.principal) }),
        },
        { now }
      )
      const handle = await startService(
        {
          port: values.http.PORT,
          host: values.http.HOST,
          steps: [
            health(),
            readiness({ checks: { store: async () => (await stores.metadata.get(tenant, 'service', READY_PROBE)) === null } }),
            router({
              ...consumerRoutes({ ledger, policy, catalog, callers: callers.step, reportLimit, now }),
              ...operatorRoutes({ ledger, policy, catalog, audit: stores.audit, tenant, callers: callers.step }),
            }),
          ],
        },
        { report: context.report }
      ).catch(async (error: unknown) => {
        await stores.close()
        throw error
      })
      const boundaries = { signal: context.signal, report: quietTurns(context.report) }
      const token = values.edge.SHIELD_RAILWAY_PROJECT_TOKEN?.reveal() ?? null
      // why: the sync remembers what each service's edge says, so one is made for the life of the process and not one a turn
      const sync =
        settings.edge === null || token === null ? null : createEdgeSync({ settings: settings.edge, token, fetch: deps.fetchEdge, now })
      const schedules = [
        startSchedule(
          { name: 'expire', everyMs: MINUTE_MS, maxTurnMs: MINUTE_MS, turn: async () => void (await policy.expire()) },
          boundaries
        ),
        startSchedule(
          { name: 'kin', everyMs: DAY_MS, maxTurnMs: MINUTE_MS, turn: async (turn) => void (await kin.refresh(turn.signal)) },
          boundaries
        ),
        ...(sync === null
          ? []
          : [
              startSchedule(
                {
                  name: 'edge',
                  everyMs: MINUTE_MS,
                  maxTurnMs: MINUTE_MS,
                  turn: async (turn) => {
                    const at = now()
                    const inForce = ledger.exclusions().filter((exclusion) => exclusion.until === null || exclusion.until > at)
                    await sync(inForce, turn.signal, turn.annotate)
                  },
                },
                boundaries
              ),
            ]),
      ]
      return {
        port: handle.port,
        close: async (): Promise<void> => {
          await promiseAll(schedules.map((schedule) => schedule.close()))
          await handle.close()
          await stores.close()
        },
      }
    },
  })
}
