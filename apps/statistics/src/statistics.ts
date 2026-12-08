import type { RunContext, ServiceDefinition } from '@hyperfrontend/server'
import type { MetadataStore } from '@hyperfrontend/server/store'
import type { History } from './collector/collect'
import type { environmentShape } from './environment'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { cors, defineService, health, readiness, route, router, startSchedule, startService } from '@hyperfrontend/server'
import { sleep } from '@hyperfrontend/time-utils'
import config from '../service.config'
import { createNpmClient } from './collector/client'
import { collect } from './collector/collect'
import { NpmStatsError } from './collector/model'
import { answerDownloads } from './downloads'
import { environment } from './environment'
import { worthALine } from './log-level'
import { TENANT } from './state/documents'
import { bounded, readHistory, storeHistory } from './state/history'

/** Time one request to npm may take before it is given up as unanswered, in milliseconds. */
const REQUEST_TIMEOUT_MS = 30_000

/** Time one collection may take before it is given up and its signal aborts, in milliseconds: thirty minutes. */
const MAX_COLLECTION_MS = 1_800_000

/** What the service hands its transport with every request. */
export interface TransportInit {
  /** Aborts when the service is asked to stop or the request has run out of time */
  signal: AbortSignal
}

/** The stores the service keeps what it collects in, and how they are closed. */
export interface StatisticsStores {
  /** Every document the service holds. */
  readonly metadata: MetadataStore
  /** Closes the stores, after the listener and the schedules have closed. */
  close(): Promise<void>
}

/** What the service takes from the process it runs in, so a spec can stand in for each. */
export interface StatisticsDeps {
  /** The transport requests to npm go through */
  fetch: (url: string, init: TransportInit) => Promise<Response>
  /** The current time in milliseconds since the epoch, as the collector reads it */
  now: () => number
  /** Opens the stores in the directory the environment names, handed the runner's report function for what they report themselves */
  openStores: (directory: string, report: RunContext['report']) => StatisticsStores
}

// note: the id the readiness probe asks the store for: a name of the service's own, which holds nothing
const READY_PROBE = 'ready'

/**
 * What a failed collection is called in its line.
 *
 * @param error - Whatever the collection threw
 * @returns The collector's own classification, or `fault` for anything it did not classify
 */
function failureKind(error: unknown): string {
  return error instanceof NpmStatsError ? error.kind : 'fault'
}

/**
 * Define the statistics service: the history of npm downloads of the tracked packages, collected on a schedule, kept on a volume and served to the site.
 *
 * The service opens its stores and reads every document they hold into
 * memory before it listens, so it is ready as soon as it answers and asks
 * nothing outside to become so; the history route waits only where the store
 * held no history and the first collection has not finished. A collection is
 * a turn of the kernel's schedule: one runs at a time, on the interval the
 * environment sets, and is given thirty minutes. Each is reported as the
 * turn's event, with what it found as the event's fields, and the level the
 * environment sets decides which of them are written. A collection that
 * changed a package's history writes that package's document before the
 * service holds the change; a failed one leaves the held history as it was,
 * and the next turn tries again. Asked to stop, the service ends its
 * schedule, lets the collection in flight unwind, closes its listener, and
 * only then closes its stores.
 *
 * @param deps - See {@link StatisticsDeps}
 * @returns The service as the runner runs it
 *
 * @example
 * ```typescript
 * void runService(defineStatistics({ fetch: (url, init) => fetch(url, init), now: dateNow, openStores }))
 * ```
 */
export function defineStatistics(deps: StatisticsDeps): ServiceDefinition<typeof environmentShape> {
  return defineService({
    environment,
    // why: a built service refuses to boot unless the section it runs with is the one it was built with, so the section of the configuration is handed over whole
    immutable: config.immutable,
    start: async (values, context) => {
      const stores = deps.openStores(values.data.STATISTICS_DATA_DIR, context.report)
      const { metadata } = stores
      const stored = createMap<string, string>()
      let held: History | null = await readHistory(metadata, config.immutable.packages, stored).catch(async (error: unknown) => {
        await stores.close()
        throw error
      })
      const handle = await startService(
        {
          port: values.http.PORT,
          host: values.http.HOST,
          steps: [
            health(),
            readiness({ checks: { store: async () => (await metadata.get(TENANT, 'service', READY_PROBE)) === null } }),
            cors({ origins: values.site.STATISTICS_ALLOWED_ORIGINS }),
            router({
              downloads: route('GET', '/v1/downloads', (request) => answerDownloads(held, request.query.get('since'))),
            }),
          ],
        },
        { report: context.report }
      ).catch(async (error: unknown) => {
        await stores.close()
        throw error
      })
      const schedule = startSchedule(
        {
          name: 'collect',
          everyMs: values.collector.STATISTICS_COLLECT_EVERY,
          maxTurnMs: MAX_COLLECTION_MS,
          turn: async ({ signal, annotate }) => {
            // why: the client is made for the turn, on the turn's signal, so the deadline cuts a request and a wait as a stop does
            const client = createNpmClient({
              fetch: (url) => deps.fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]) }),
              sleep: async (ms) => void (await sleep(ms, signal)),
              minGapMs: values.collector.STATISTICS_REQUEST_GAP,
            })
            const countRequests = (): void => annotate('requests', client.requestCount)
            // why: a collection given up at its deadline is reported at that moment, before it has unwound, so the count is also written as the signal aborts
            signal.addEventListener('abort', countRequests, { once: true })
            try {
              const collection = await collect({ packages: config.immutable.packages, client, now: deps.now(), held })
              const kept = bounded(collection.history)
              // why: the documents are written before the change is held, so a write that fails leaves both as they were and the next turn collects again
              await storeHistory(metadata, kept, stored)
              held = kept
              annotate('result', collection.outcome)
              annotate('frontier', held.frontier)
              annotate('packages', held.packages.size)
              annotate('pending', collection.pending.length)
            } catch (error) {
              // why: a collection cut short by a stop or by its deadline has not failed of itself, so it is given no kind
              if (!signal.aborted) annotate('kind', failureKind(error))
              throw error
            } finally {
              countRequests()
            }
          },
        },
        {
          signal: context.signal,
          report: (event) => {
            // why: the level decides which collections are worth a line, and a fault of the schedule itself is always written
            if (event.type !== 'turn' || worthALine(event, values.log.STATISTICS_LOG_LEVEL)) context.report(event)
          },
        }
      )
      return {
        port: handle.port,
        close: async (): Promise<void> => {
          await schedule.close()
          await handle.close()
          await stores.close()
        },
      }
    },
  })
}
