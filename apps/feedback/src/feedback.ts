import type { RunContext, ServiceDefinition, Step } from '@hyperfrontend/server'
import type { Secret } from '@hyperfrontend/server/environment'
import type { ShieldConnectionDeps } from '@hyperfrontend/server/shield'
import type { MetadataStore } from '@hyperfrontend/server/store'
import type { FeedbackEnvironment } from './environment'
import type { BudgetSettings, FeedbackSettings } from './settings'
import { randomBytes } from 'node:crypto'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { cors, defineService, health, readiness, router, startSchedule, startService } from '@hyperfrontend/server'
import { defineEnvironment } from '@hyperfrontend/server/environment'
import { requireIdentity, serviceKey } from '@hyperfrontend/server/identity'
import { openLines } from '@hyperfrontend/server/lines'
import { addressKey, excludedClients, openShield, reportRefusals, tripwire } from '@hyperfrontend/server/shield'
import { memoryKeyValueStore, rateLimit } from '@hyperfrontend/server/store'
import { environmentShape } from './environment'
import { gatewayHops, gatewayOnly } from './gateway-only'
import { operatorRoutes } from './routes/operator'
import { publicRoutes } from './routes/public'
import { settingsProblems } from './settings-problems'
import { openRecords } from './state/records'
import { retentionTurn } from './state/retention'

/** The store the service keeps everything in, and how it is closed. */
export interface FeedbackStores {
  /** The ratings and the reports. */
  readonly metadata: MetadataStore
  /** Closes the stores, after the schedules and the listener have closed. */
  close(): Promise<void>
}

/** What the feedback service takes from the process it runs in, so a spec can stand in for each. */
export interface FeedbackDeps {
  /** The structural settings. */
  readonly settings: FeedbackSettings
  /** The clock, in milliseconds since the epoch. */
  readonly now: () => number
  /** Opens the stores in the directory the environment names, handed the runner's report function. */
  readonly openStores: (directory: string, report: RunContext['report']) => FeedbackStores
  /** The transport and the clock of the connection to the shield; the global `fetch` and the system clock when omitted. */
  readonly shield?: Omit<ShieldConnectionDeps, 'report'>
  /** The source of random bytes a record's name and a deletion key take; the system's when omitted. */
  readonly random?: (size: number) => Uint8Array
}

// note: The tenant the readiness probe asks the store under and the limits count under: a name of the service's own, which holds no record.
const SERVICE_TENANT = 'feedback'

// note: How often what is past its days is removed, and how long one removal may take.
const RETENTION_EVERY_MS = 3600000
const RETENTION_TURN_MS = 600000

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
 * Builds the rate limits of the submissions, each counted in the process's memory: a restart forgives them, and the file holds records alone.
 *
 * @param settings - The counts.
 * @param now - The clock.
 * @returns The three limits.
 */
function submissionLimits(settings: FeedbackSettings, now: () => number): Record<'perAddress' | 'reportsPerAddress' | 'overall', Step> {
  // why: a store of the limits' own, bounded, so that a flood of addresses fills it and is refused with 503, and never touches the records
  const store = memoryKeyValueStore({}, { now })
  const limit = (name: string, budget: BudgetSettings, key: (address: string) => string): Step =>
    rateLimit(
      { name, store, ...budget, subject: (_request, context) => ({ tenant: SERVICE_TENANT, key: key(context.client.address) }) },
      { now }
    )
  return {
    perAddress: limit('submissions', settings.limits.perAddress, addressKey),
    reportsPerAddress: limit('reports', settings.limits.reportsPerAddress, addressKey),
    // why: one count for everyone, so a flood spread over many addresses adds at most this many records an hour
    overall: limit('everyone', settings.limits.overall, () => 'everyone'),
  }
}

/**
 * Define the feedback service: the ratings and the problem reports visitors choose to send about the website and its pages, kept for a
 * bounded time and read by the operator alone.
 *
 * A visitor's browser submits through the gateway, with no account, no cookie and no consent to analytics: a rating of one to five stars,
 * either of one page's usefulness or of the website as a whole, and a report, a problem or a suggestion with the visitor's text and an
 * address only where the visitor chose to give one. Nothing that says who sent a record is kept with it; the client's address is counted in
 * the process's memory and forgotten. The operator reads through a command run beside the service, on the machine itself, with the
 * operator's key: no route that reads a record answers anyone else. A schedule removes what is past its days. The store is not copied:
 * feedback is no service anyone depends on, so a lost volume loses it, and nothing deleted lives on in a copy.
 *
 * The service opens its stores before it listens and closes them after its listener, so no request in flight meets a closed store.
 *
 * @param deps - See {@link FeedbackDeps}
 * @returns The service as the runner runs it
 * @throws {TypeError} At start, `Invalid feedback settings:` with one line per problem of the settings.
 *
 * @example Running the service on its SQLite stores
 * ```typescript
 * void runService(defineFeedback({ settings: config.immutable, now: dateNow, openStores }))
 * ```
 */
export function defineFeedback(deps: FeedbackDeps): ServiceDefinition<FeedbackEnvironment> {
  const { settings, now } = deps
  return defineService({
    environment: defineEnvironment(environmentShape(settings)),
    // why: a built service refuses to boot unless the section it runs with is the one it was built with, so the section of the configuration is handed over whole
    immutable: settings,
    lines: (values, { report }) => openLines(values.logs, { report }),
    start: async (values, context) => {
      const problems = settingsProblems(settings)
      if (problems.length > 0) {
        throw createTypeError(['Invalid feedback settings:', ...problems.map((problem) => `  - ${problem}`)].join('\n'))
      }
      const stores = deps.openStores(values.data.FEEDBACK_DATA_DIR, context.report)
      const records = await openRecords({ store: stores.metadata, tenant: settings.tenant, random: deps.random }).catch(
        async (error: unknown) => {
          await stores.close()
          throw error
        }
      )
      const operator = {
        // why: a key not set yet is one nobody holds, so the operator is refused like any wrong key and nothing else changes
        secret: values.operator[settings.operatorVariable] ?? unheldKey(),
        tenant: settings.tenant,
        roles: ['feedback:operate'],
        scopes: null,
      }
      const callers = requireIdentity([serviceKey({ realm: 'feedback', keys: { operator } })], { challenge: null })
      const limits = submissionLimits(settings, now)
      const shield = openShield(
        { service: 'feedback', origin: values.shield.SHIELD_ORIGIN, key: values.shield.SHIELD_KEY },
        { ...deps.shield, report: context.report }
      )
      const gatewayKey = values.http.FEEDBACK_GATEWAY_KEY
      const handle = await startService(
        {
          port: values.http.PORT,
          host: values.http.HOST,
          trustedProxyHops: gatewayHops(gatewayKey),
          steps: [
            health(),
            readiness({ checks: { store: async () => (await stores.metadata.get(SERVICE_TENANT, 'ratings', 'ready')) === null } }),
            router(operatorRoutes({ records, settings, callers: callers.step, now })),
            gatewayOnly(gatewayKey),
            excludedClients(shield),
            cors({ origins: values.site.FEEDBACK_ALLOWED_ORIGINS, methods: ['POST'], headers: ['Content-Type'] }),
            router(
              publicRoutes({
                records,
                settings,
                // why: a refusal by address is reported to the shield, which excludes a client that keeps sending past it; the count of everyone is no client's offence
                limits: {
                  perAddress: reportRefusals(shield, limits.perAddress),
                  reportsPerAddress: reportRefusals(shield, limits.reportsPerAddress),
                  overall: limits.overall,
                },
                now,
                random: deps.random,
              })
            ),
            tripwire(shield),
          ],
        },
        { report: context.report }
      ).catch(async (error: unknown) => {
        await shield.close()
        await stores.close()
        throw error
      })
      const retention = startSchedule(
        {
          name: 'retention',
          everyMs: RETENTION_EVERY_MS,
          maxTurnMs: RETENTION_TURN_MS,
          turn: retentionTurn({ records, retention: settings.retention, now }),
        },
        { signal: context.signal, report: context.report }
      )
      return {
        port: handle.port,
        close: async (): Promise<void> => {
          await retention.close()
          await handle.close()
          await shield.close()
          await stores.close()
        },
      }
    },
  })
}
