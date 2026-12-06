import type { Schedule, ServiceDefinition } from '@hyperfrontend/server'
import type { History } from './collector/collect'
import { cors, defineService, health, readiness, route, router, startSchedule, startService } from '@hyperfrontend/server'
import { asDuration, asList, asOrigin, asPort, asText, defineEnvironment, optional, required } from '@hyperfrontend/server/environment'
import { sleep } from '@hyperfrontend/time-utils'
import config from '../service.config'
import { createNpmClient } from './collector/client'
import { collect } from './collector/collect'
import { MIN_REQUEST_GAP_MS, NpmStatsError } from './collector/model'
import { answerDownloads } from './downloads'
import { asLogLevel, worthALine } from './log-level'

/** Time one request to npm may take before it is given up as unanswered, in milliseconds. */
const REQUEST_TIMEOUT_MS = 30_000

/** Time one collection may take before it is given up and its signal aborts, in milliseconds: thirty minutes. */
const MAX_COLLECTION_MS = 1_800_000

/** What the service hands its transport with every request. */
export interface TransportInit {
  /** Aborts when the service is asked to stop or the request has run out of time */
  signal: AbortSignal
}

/** What the service takes from the process it runs in, so a spec can stand in for each. */
export interface StatisticsDeps {
  /** The transport requests to npm go through */
  fetch: (url: string, init: TransportInit) => Promise<Response>
  /** The current time in milliseconds since the epoch, as the collector reads it */
  now: () => number
}

/** The variables the service reads, by group. */
const shape = {
  http: {
    // why: port 0 is allowed so that a spec can let the operating system pick a free port
    PORT: optional(asPort({ allowZero: true }), 8080),
    HOST: optional(asText(), '0.0.0.0'),
  },
  site: {
    STATISTICS_ALLOWED_ORIGINS: required(asList(asOrigin())),
  },
  collector: {
    // why: npm counts a day once, some hours after the UTC midnight that ends it, so an hourly probe of one request finds the new day within the hour it appears
    // why: the bounds are those of the schedule's interval, 1 millisecond to 366 days, so an interval the schedule would refuse is refused with the environment
    STATISTICS_COLLECT_EVERY: optional(asDuration({ minMs: 1, maxMs: 31_622_400_000 }), 3_600_000),
    // why: the gap is a courtesy of seconds inside a collection that is given thirty minutes, so one past an hour is a slip of the unit, refused with the environment
    STATISTICS_REQUEST_GAP: optional(asDuration({ maxMs: 3_600_000 }), MIN_REQUEST_GAP_MS),
  },
  log: {
    // why: at `log` a collection that brought something new and one that failed are written, and the hourly turn that found nothing new, an `info` line, is not
    STATISTICS_LOG_LEVEL: optional(asLogLevel(), 'log'),
  },
}

/** The environment the service reads: where it listens, which sites may read it from a browser, and how it paces itself against npm. */
export const environment = defineEnvironment(shape)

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
 * Define the statistics service: the history of npm downloads of the tracked packages, collected on a schedule and served to the site.
 *
 * The service listens at once and collects in the background, so the
 * platform's health probe is answered from the first moment while the
 * readiness probe and the history route wait for the first collection. A
 * collection is a turn of the kernel's schedule: one runs at a time, on the
 * interval the environment sets, and is given thirty minutes. Each is reported
 * as the turn's event, with what it found as the event's fields, and the
 * level the environment sets decides which of them are written. A failed one
 * leaves the held history as it was; the next turn tries again. Asked to
 * stop, the service ends its schedule, lets the collection in flight unwind,
 * and only then closes its listener.
 *
 * @param deps - See {@link StatisticsDeps}
 * @returns The service as the runner runs it
 *
 * @example
 * ```typescript
 * void runService(defineStatistics({ fetch: (url, init) => fetch(url, init), now: dateNow }))
 * ```
 */
export function defineStatistics(deps: StatisticsDeps): ServiceDefinition<typeof shape> {
  return defineService({
    environment,
    // why: a built service refuses to boot unless the section it runs with is the one it was built with, so the section of the configuration is handed over whole
    immutable: config.immutable,
    start: async (values, context) => {
      let held: History | null = null
      // why: the listener starts first, so its readiness check is written before the schedule it reads exists
      let collecting: Schedule | null = null
      const handle = await startService(
        {
          port: values.http.PORT,
          host: values.http.HOST,
          steps: [
            health(),
            readiness({ checks: { collected: () => collecting !== null && collecting.completed() } }),
            cors({ origins: values.site.STATISTICS_ALLOWED_ORIGINS }),
            router({
              downloads: route('GET', '/v1/downloads', (request) => answerDownloads(held, request.query.get('since'))),
            }),
          ],
        },
        { report: context.report }
      )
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
              held = collection.history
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
      collecting = schedule
      return {
        port: handle.port,
        close: async (): Promise<void> => {
          await schedule.close()
          await handle.close()
        },
      }
    },
  })
}
