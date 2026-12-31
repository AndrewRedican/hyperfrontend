import type { RunContext, ServiceDefinition } from '@hyperfrontend/server'
import type { IdentityDeps } from '@hyperfrontend/server/identity'
import type { ShieldConnectionDeps } from '@hyperfrontend/server/shield'
import type { AuditLog, KeyValueStore, MetadataStore } from '@hyperfrontend/server/store'
import type { environmentShape } from './environment'
import type { StatisticsSettings } from './settings'
import type { ReportBlobs } from './state/blobs'
import { chain, cors, defineService, health, readiness, route, router, startService } from '@hyperfrontend/server'
import { bearerToken, createTokenVerifier, requireIdentity, requireRole } from '@hyperfrontend/server/identity'
import { openLines } from '@hyperfrontend/server/lines'
import { excludedClients, openShield, reportRefusals, tripwire } from '@hyperfrontend/server/shield'
import { badgeRoutes } from './badges/routes'
import { answerDownloads } from './downloads'
import { environment } from './environment'
import { GATEWAY_HOPS, gatewayOnly } from './gateway-only'
import { tokenIssuers } from './identity/claims'
import { readLimits } from './limits'
import { answerPackages } from './packages'
import { answerReleases } from './releases'
import { repositoryFactsFor } from './repository/turn'
import { startTurns } from './schedules'
import { sizeRoutes } from './sizes/routes'
import { createSizes } from './sizes/sizes'
import { TENANT } from './state/documents'
import { readHeld } from './state/held'

/** What the service hands its transport with every request. */
export interface TransportInit {
  /** Aborts when the service is asked to stop or the request has run out of time */
  signal: AbortSignal
  /** The request's headers */
  headers: Readonly<Record<string, string>>
}

/** The stores the service keeps what it collects in, and how they are closed. */
export interface StatisticsStores {
  /** Every document the service holds. */
  readonly metadata: MetadataStore
  /** The counts of the read limits. */
  readonly limits: KeyValueStore
  /** The record of every write of a size entry. */
  readonly audit: AuditLog
  /** The bytes of the size reports. */
  readonly blobs: ReportBlobs
  /** Closes the stores, after the listener and the schedules have closed. */
  close(): Promise<void>
}

/** What the service takes from the process it runs in, so a spec can stand in for each. */
export interface StatisticsDeps {
  /** The structural settings: what it tracks and where it reads it from */
  settings: StatisticsSettings
  /** The transport requests to npm and to the repository's host go through */
  fetch: (url: string, init: TransportInit) => Promise<Response>
  /** The current time in milliseconds since the epoch, as the schedules read it */
  now: () => number
  /** Opens the stores in the directory the environment names, handed the runner's report function for what they report themselves */
  openStores: (directory: string, report: RunContext['report']) => StatisticsStores
  /** The clock and the HTTP function of the token verifier; the system clock and the kernel's own client when omitted */
  identity?: IdentityDeps
  /** The transport and the clock of the connection to the shield; the global `fetch` and the system clock when omitted */
  shield?: Omit<ShieldConnectionDeps, 'report'>
}

/** Time a request to npm a write makes may take before it is given up as unanswered, in milliseconds. */
const NPM_TIMEOUT_MS = 30_000

// note: the id the readiness probe asks the store for: a name of the service's own, which holds nothing
const READY_PROBE = 'ready'

/**
 * Define the statistics service: the download history, the facts, the size reports and the badges of the tracked packages and of their
 * repository, collected on schedules or uploaded by the pipeline, kept on a volume and served to the site and to the READMEs.
 *
 * The service opens its stores and reads every document they hold into
 * memory before it listens, so it is ready as soon as it answers and asks
 * nothing outside to become so; the history route waits only where the store
 * held no history and the first collection has not finished. Three schedules
 * run one turn at a time each on the interval the environment sets: the
 * collection of the download history, the facts of every package from npm,
 * and the repository's stars, licence and contributors from its host. Each
 * turn writes what it found before the service holds it, and a failed one
 * leaves what is held as it was; each is reported as its event, and the level
 * the environment sets decides which are written. A size report or a failure
 * record is written only by a workload the settings grant `sizes:write`,
 * proved by a token of its CI host's issuer and refused before a byte of its
 * body is read; a report is served once npm's tarball confirms it. Every badge
 * is drawn from memory and counted against no one; the JSON routes and the
 * reports are counted per client address. Asked to stop, the service ends its schedules, lets the turns in
 * flight unwind, closes its listener, and only then closes its stores.
 *
 * @param deps - See {@link StatisticsDeps}
 * @returns The service as the runner runs it
 *
 * @example
 * ```typescript
 * void runService(defineStatistics({ settings: config.immutable, fetch: (url, init) => fetch(url, init), now: dateNow, openStores }))
 * ```
 */
export function defineStatistics(deps: StatisticsDeps): ServiceDefinition<typeof environmentShape> {
  const { settings } = deps
  return defineService({
    environment,
    // why: a built service refuses to boot unless the section it runs with is the one it was built with, so the section of the configuration is handed over whole
    immutable: settings,
    lines: (values, { report }) => openLines(values.logs, { report }),
    start: async (values, context) => {
      const repositoryFacts = repositoryFactsFor({
        repository: settings.repository,
        api: settings.upstream.repositoryApi,
        token: values.repository.STATISTICS_REPOSITORY_TOKEN?.reveal() ?? null,
      })
      const stores = deps.openStores(values.data.STATISTICS_DATA_DIR, context.report)
      const { metadata } = stores
      const held = await readHeld(metadata, settings.packages).catch(async (error: unknown) => {
        await stores.close()
        throw error
      })
      const sizes = createSizes({
        metadata,
        blobs: stores.blobs,
        audit: stores.audit,
        held: held.sizes,
        registry: settings.upstream.npmRegistry,
        now: deps.now,
      })
      const callers = requireIdentity([bearerToken(createTokenVerifier({ issuers: tokenIssuers(settings.issuers) }, deps.identity))], {
        challenge: 'Bearer',
      })
      const shield = openShield(
        { service: 'statistics', origin: values.shield.SHIELD_ORIGIN, key: values.shield.SHIELD_KEY },
        { ...deps.shield, report: context.report }
      )
      const handle = await startService(
        {
          port: values.http.PORT,
          host: values.http.HOST,
          trustedProxyHops: GATEWAY_HOPS,
          steps: [
            health(),
            readiness({ checks: { store: async () => (await metadata.get(TENANT, 'service', READY_PROBE)) === null } }),
            gatewayOnly(values.http.STATISTICS_GATEWAY_KEY),
            excludedClients(shield),
            cors({ origins: values.site.STATISTICS_ALLOWED_ORIGINS }),
            ...readLimits({
              store: stores.limits,
              readsPerMinute: values.reads.STATISTICS_READS_PER_MINUTE,
              reportReadsPerMinute: values.reads.STATISTICS_REPORT_READS_PER_MINUTE,
              now: deps.now,
            }).map((limit) => reportRefusals(shield, limit)),
            router({
              downloads: route('GET', '/v1/downloads', (request) => answerDownloads(held.history, request.query.get('since'))),
              packages: route('GET', '/v1/packages', () => answerPackages(settings.packages, held)),
              releases: route('GET', '/v1/releases', () => answerReleases(settings.packages, held.facts)),
              ...badgeRoutes({ packages: settings.packages, isomorphic: settings.isomorphic, held }),
              ...sizeRoutes({
                packages: settings.packages,
                held,
                sizes,
                blobs: stores.blobs,
                ask: (url) => deps.fetch(url, { signal: AbortSignal.timeout(NPM_TIMEOUT_MS), headers: { Accept: 'application/json' } }),
                writers: chain(callers.step, requireRole('sizes:write')),
              }),
            }),
            tripwire(shield),
          ],
        },
        { report: context.report }
      ).catch(async (error: unknown) => {
        await shield.close()
        await stores.close()
        throw error
      })
      const turns = startTurns({
        settings,
        values,
        metadata,
        held,
        sizes,
        blobs: stores.blobs,
        fetch: deps.fetch,
        now: deps.now,
        repositoryFacts,
        context,
      })
      return {
        port: handle.port,
        close: async (): Promise<void> => {
          await turns.close()
          await handle.close()
          await shield.close()
          await stores.close()
        },
      }
    },
  })
}
