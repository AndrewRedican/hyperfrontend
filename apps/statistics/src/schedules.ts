import type { RunContext, Schedule, TurnContext } from '@hyperfrontend/server'
import type { EnvironmentValues } from '@hyperfrontend/server/environment'
import type { MetadataStore } from '@hyperfrontend/server/store'
import type { environmentShape } from './environment'
import type { RepositoryFacts } from './repository/facts'
import type { StatisticsSettings } from './settings'
import type { Sizes } from './sizes/sizes'
import type { ReportBlobs } from './state/blobs'
import type { Held } from './state/held'
import type { TransportInit } from './statistics'
import type { Paced, Transport } from './upstream/paced'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { startSchedule } from '@hyperfrontend/server'
import { sleep } from '@hyperfrontend/time-utils'
import { createNpmClient } from './collector/client'
import { collect } from './collector/collect'
import { NpmStatsError } from './collector/model'
import { refreshFacts } from './facts/facts'
import { worthALine } from './log-level'
import { refreshRepository } from './repository/turn'
import { bounded, storeHistory } from './state/history'
import { failureKind, pacedRequests } from './upstream/paced'

/** Time one request may take before it is given up as unanswered, in milliseconds. */
const REQUEST_TIMEOUT_MS = 30_000

/** Time one turn may take before it is given up and its signal aborts, in milliseconds: thirty minutes. */
const MAX_TURN_MS = 1_800_000

/** The service's schedules, as one. */
export interface Turns {
  /** Ends every schedule and waits for the turns in flight to unwind. */
  close(): Promise<void>
}

/** What the schedules work with. */
export interface TurnsOptions {
  /** The structural settings. */
  readonly settings: StatisticsSettings
  /** The environment's values. */
  readonly values: EnvironmentValues<typeof environmentShape>
  /** Where the documents are kept. */
  readonly metadata: MetadataStore
  /** What the service holds, which each turn replaces as it writes. */
  readonly held: Held
  /** Sends one request, until the signal given aborts. */
  readonly fetch: (url: string, init: TransportInit) => Promise<Response>
  /** The clock. */
  readonly now: () => number
  /** The size entries, whose unverified reports the facts turn verifies. */
  readonly sizes: Sizes
  /** Where the reports' bytes are kept, whose size the facts turn writes. */
  readonly blobs: ReportBlobs
  /** The adapter of the repository's host, on a turn's sender. */
  readonly repositoryFacts: (paced: Paced) => RepositoryFacts
  /** The runner's stop and its report function. */
  readonly context: RunContext
}

/**
 * The transport of one turn: every request is cut short by the turn's signal and by its own deadline.
 *
 * @param options - What holds the service's own transport.
 * @param signal - Aborts when the turn is stopped or runs out of time.
 * @returns A transport whose every request ends with the turn or after 30 seconds.
 */
function turnTransport(options: TurnsOptions, signal: AbortSignal): Transport {
  return (url, headers) => options.fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]), headers })
}

/**
 * The paced sender of one turn, its count written as the turn's `requests` however the turn ends.
 *
 * @param options - The service's transport and pacing.
 * @param turn - The turn's signal and annotations.
 * @returns The sender.
 */
function turnRequests(options: TurnsOptions, turn: TurnContext): Paced {
  let sent = 0
  const count = (): void => turn.annotate('requests', sent)
  // why: a turn given up at its deadline is reported at that moment, before it has unwound, so the count is also written as the signal aborts
  turn.signal.addEventListener('abort', count, { once: true })
  const gap = options.values.collector.STATISTICS_REQUEST_GAP
  return pacedRequests(
    turnTransport(options, turn.signal),
    async (ms) => void (await sleep(ms, turn.signal)),
    gap,
    (requests) => {
      sent = requests
      count()
    }
  )
}

/**
 * The collection of the download history: one turn reads what npm has counted, writes each package's document that changed, then holds
 * the new history.
 *
 * @param options - The settings, the store, what is held and the transport.
 * @returns The turn, for the kernel's schedule.
 */
function collectTurn(options: TurnsOptions): (turn: TurnContext) => Promise<void> {
  const { held, values, settings } = options
  return async ({ signal, annotate }) => {
    const client = createNpmClient({
      fetch: (url) => turnTransport(options, signal)(url, {}),
      sleep: async (ms) => void (await sleep(ms, signal)),
      minGapMs: values.collector.STATISTICS_REQUEST_GAP,
      registry: settings.upstream.npmRegistry,
      downloads: settings.upstream.npmDownloads,
    })
    const countRequests = (): void => annotate('requests', client.requestCount)
    // why: a collection given up at its deadline is reported at that moment, before it has unwound, so the count is also written as the signal aborts
    signal.addEventListener('abort', countRequests, { once: true })
    try {
      const collection = await collect({ packages: settings.packages, client, now: options.now(), held: held.history })
      const kept = bounded(collection.history)
      // why: the documents are written before the change is held, so a write that fails leaves both as they were and the next turn collects again
      await storeHistory(options.metadata, kept, held.stored)
      held.history = kept
      annotate('result', collection.outcome)
      annotate('frontier', kept.frontier)
      annotate('packages', kept.packages.size)
      annotate('pending', collection.pending.length)
    } catch (error) {
      // why: a collection cut short by a stop or by its deadline has not failed of itself, so it is given no kind
      if (!signal.aborted) annotate('kind', error instanceof NpmStatsError ? error.kind : failureKind(error))
      throw error
    } finally {
      countRequests()
    }
  }
}

/**
 * The facts of every package from npm: one turn reads each package's newest manifest and writes its document, then asks npm whether each
 * unverified size report measured npm's tarball, and writes how many bytes the reports take on the volume. A turn in which a package
 * could not be read fails, naming the first failure's kind, once everything else is done.
 *
 * @param options - The settings, the store, what is held and the transport.
 * @returns The turn, for the kernel's schedule.
 */
function factsTurn(options: TurnsOptions): (turn: TurnContext) => Promise<void> {
  return async (turn) => {
    const paced = turnRequests(options, turn)
    const { changed, unknown, failed } = await refreshFacts({
      packages: options.settings.packages,
      registry: options.settings.upstream.npmRegistry,
      paced,
      metadata: options.metadata,
      held: options.held.facts,
      now: options.now(),
    })
    let verified = 0
    for (const [name, versions] of options.held.sizes) {
      for (const [version, entry] of versions) {
        if (entry.state !== 'unverified') continue
        const next = await options.sizes.verify(name, version, (url) => paced.request(url, { Accept: 'application/json' }))
        if (next?.state !== 'unverified') verified += 1
      }
    }
    turn.annotate('result', changed > 0 ? 'changed' : 'unchanged')
    turn.annotate('packages', options.held.facts.size)
    turn.annotate('unknown', unknown)
    turn.annotate('verified', verified)
    turn.annotate('blobs', options.blobs.held())
    const first = failed[0]
    if (first === undefined) return
    turn.annotate('kind', first.kind)
    throw first
  }
}

/**
 * The repository's stars, licence and contributors from its host: one turn reads them through the adapter and writes the document. A
 * reading the host refused for its rate completes, writes `kind=rate-limited`, and keeps the values held.
 *
 * @param options - The adapter, the store, what is held and the transport.
 * @returns The turn, for the kernel's schedule.
 */
function repositoryTurn(options: TurnsOptions): (turn: TurnContext) => Promise<void> {
  return async (turn) => {
    try {
      const { document, found } = await refreshRepository(
        options.repositoryFacts(turnRequests(options, turn)),
        options.metadata,
        options.held.repository,
        options.now()
      )
      options.held.repository = document
      turn.annotate('result', found)
      if (found === 'rate-limited') turn.annotate('kind', found)
    } catch (error) {
      turn.annotate('kind', failureKind(error))
      throw error
    }
  }
}

/**
 * Starts the service's three schedules, each one turn at a time on the interval the environment sets: the download history, the facts of
 * every package, and the repository's. Each turn is reported as its event, and the level the environment sets decides which are written.
 *
 * @param options - What the turns work with.
 * @returns The schedules, closed together.
 *
 * @example
 * ```typescript
 * const turns = startTurns({ settings, values, metadata, held, fetch, now, repositoryFacts, context })
 * await turns.close()
 * ```
 */
export function startTurns(options: TurnsOptions): Turns {
  const { values, context } = options
  const boundaries = {
    signal: context.signal,
    report: (event: Parameters<RunContext['report']>[0]): void => {
      // why: the level decides which turns are worth a line, and a fault of a schedule itself is always written
      if (event.type !== 'turn' || worthALine(event, values.log.STATISTICS_LOG_LEVEL)) context.report(event)
    },
  }
  const every = values.collector.STATISTICS_COLLECT_EVERY
  const schedules: Schedule[] = [
    startSchedule({ name: 'collect', everyMs: every, maxTurnMs: MAX_TURN_MS, turn: collectTurn(options) }, boundaries),
    startSchedule({ name: 'facts', everyMs: every, maxTurnMs: MAX_TURN_MS, turn: factsTurn(options) }, boundaries),
    startSchedule({ name: 'repository', everyMs: every, maxTurnMs: MAX_TURN_MS, turn: repositoryTurn(options) }, boundaries),
  ]
  return { close: async () => void (await promiseAll(schedules.map((schedule) => schedule.close()))) }
}
