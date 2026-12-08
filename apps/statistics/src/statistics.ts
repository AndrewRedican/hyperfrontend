import type { RunContext, ServiceDefinition } from '@hyperfrontend/server'
import type { KeyValueStore, MetadataStore } from '@hyperfrontend/server/store'
import type { environmentShape } from './environment'
import type { StatisticsSettings } from './settings'
import { cors, defineService, health, readiness, route, router, startService } from '@hyperfrontend/server'
import { badgeRoutes } from './badges/routes'
import { answerDownloads } from './downloads'
import { environment } from './environment'
import { readLimit } from './limits'
import { answerPackages } from './packages'
import { repositoryFactsFor } from './repository/turn'
import { startTurns } from './schedules'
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
}

// note: the id the readiness probe asks the store for: a name of the service's own, which holds nothing
const READY_PROBE = 'ready'

/**
 * Define the statistics service: the download history, the facts and the badges of the tracked packages and of their repository,
 * collected on schedules, kept on a volume and served to the site and to the READMEs.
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
 * the environment sets decides which are written. Every badge is drawn from
 * memory and counted against no one; the JSON routes are counted per client
 * address. Asked to stop, the service ends its schedules, lets the turns in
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
      const handle = await startService(
        {
          port: values.http.PORT,
          host: values.http.HOST,
          trustedProxyHops: values.http.STATISTICS_TRUSTED_PROXY_HOPS,
          steps: [
            health(),
            readiness({ checks: { store: async () => (await metadata.get(TENANT, 'service', READY_PROBE)) === null } }),
            cors({ origins: values.site.STATISTICS_ALLOWED_ORIGINS }),
            readLimit({ store: stores.limits, readsPerMinute: values.reads.STATISTICS_READS_PER_MINUTE, now: deps.now }),
            router({
              downloads: route('GET', '/v1/downloads', (request) => answerDownloads(held.history, request.query.get('since'))),
              packages: route('GET', '/v1/packages', () => answerPackages(settings.packages, held)),
              ...badgeRoutes({ packages: settings.packages, held }),
            }),
          ],
        },
        { report: context.report }
      ).catch(async (error: unknown) => {
        await stores.close()
        throw error
      })
      const turns = startTurns({
        settings,
        values,
        metadata,
        held,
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
          await stores.close()
        },
      }
    },
  })
}
