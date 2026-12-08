/**
 * One item per chain on the run sink: shown running when the chain's first task starts, shown
 * again with its ended tasks as each one ends, and shown ended with the chain's outcome, a table of
 * its tasks and the output of each failed one. A chain's requests go out one after another, the
 * ending always last. Best-effort: a refusal, such as a token without the permission, switches the
 * sink off after one notice; any other failure costs only that request, or that chain's item when
 * it was the first. Nothing else depends on them. The handles are reported as the items are shown
 * and ended, so a run that is killed can still settle them. The item of a chain every task of
 * which keeps an earlier outcome is shown ended at once, those of all such chains one after another.
 *
 * @module pipeline/checks
 */

import type { RunSink, SinkItem } from '@hyperfrontend/forge/runs'
import type { Chain, TaskResult } from './model'
import { isForgeError } from '@hyperfrontend/forge'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { inheritedFrom } from './inherit'
import { chainState } from './live'
import { Outcome } from './model'
import { chainTable, failureLines } from './report'
import { pause } from './siblings'

/** What an item shows. */
export interface ItemView {
  /** The title. */
  readonly title: string
  /** The Markdown body. */
  readonly body: string
  /** The chain's state as JSON. */
  readonly text: string
}

/**
 * An item of the run sink with the live state a page reads beside it while the run state has no
 * store of its own: the plan, or a chain's ended tasks, as JSON.
 */
export interface LiveItem extends SinkItem {
  /** The live state, as JSON. */
  readonly text?: string
}

/** The run sink the pipeline shows its plan and its chains on, with the live state beside each item. */
export interface LiveSink extends RunSink {
  /** The most UTF-8 bytes an item's body or live state may hold. */
  readonly textLimit: number
  /**
   * Shows or rewrites an item.
   *
   * @param item - The item, with its handle when it was shown before
   * @returns The handle that finds it again
   */
  show(item: LiveItem): Promise<string>
}

/** How long the queue of wholly inherited chains rests after each item it shows: a host asks for a second between requests that create content. */
export const INHERITED_GAP_MS = 1000

/** One item the run showed. */
export interface CheckRecord {
  /** What the sink answered, which finds the item again. */
  readonly handle: string
  /** Whether the run showed it ended. */
  readonly completed: boolean
}

/** The items of a run, by name. */
export type CheckRecords = Readonly<Record<string, CheckRecord>>

/** The hooks a run calls for its chains. */
export interface ChainChecks {
  /** Called when a chain's first task starts. */
  onStart(chain: Chain): Promise<void>
  /** Called when a task of a chain ends and others of the chain have not. */
  onTask(chain: Chain, results: readonly TaskResult[]): Promise<void>
  /** Called when every task of a chain has a result. */
  onEnd(chain: Chain, results: readonly TaskResult[]): Promise<void>
  /** Called once for a chain every task of which keeps an earlier outcome, with those results; no other hook is called for it. */
  onInherited(chain: Chain, results: readonly TaskResult[]): Promise<void>
}

/** The requests of one chain's item, sent one after another. */
interface ChainQueue {
  /** The last request queued; it answers the item's handle once it and every request before it are done. */
  tail: Promise<string>
  /** The view the queued update sends, or null when no update waits or the completion dropped it. */
  latest: ItemView | null
  /** What the hook of the queued update answered, until the update is sent. */
  queued: Promise<void> | null
  /** Whether the completion is queued. */
  ending: boolean
  /** Whether the first show failed, which leaves the chain without an item. */
  dead: boolean
}

/**
 * Whether a sink refused a request, which no retry changes and which switches the sink off for the run.
 *
 * @param error - What a show rejected with
 * @returns True for a forge error of kind `refused`
 */
export function isRefusal(error: unknown): boolean {
  return isForgeError(error) && error.kind === 'refused'
}

/** What a chain ended as. */
export type ChainOutcome = 'success' | 'failure' | 'cancelled'

/**
 * The name of a chain's item.
 *
 * @param chain - The chain the check run is for
 * @returns `<project> (<environment>)`
 */
export function checkName(chain: Chain): string {
  return `${chain.project} (${chain.environment})`
}

/**
 * The conclusion of a chain: failure when any task failed or was skipped behind a failure,
 * cancelled when a task was cancelled, else success.
 *
 * @param results - What every task of the chain ended as
 * @returns `failure`, `cancelled` or `success`
 */
export function chainConclusion(results: readonly TaskResult[]): ChainOutcome {
  if (results.some((result) => result.outcome === Outcome.Failure || result.outcome === Outcome.Skipped)) return 'failure'
  if (results.some((result) => result.outcome === Outcome.Cancelled)) return 'cancelled'
  return 'success'
}

/**
 * What a chain's item shows for the tasks that ended.
 *
 * @param chain - The chain the item is of
 * @param results - Its ended tasks
 * @param title - What the item is headed
 * @param runUrl - The run's page, linked under the table of a chain that did not succeed as the place to retry from; null links nothing
 * @returns The view, its text the chain's state as JSON
 */
export function chainOutput(chain: Chain, results: readonly TaskResult[], title: string, runUrl: string | null = null): ItemView {
  const failures = failureLines(results)
  // why: a sink may file an item under another run of the same commit, whose own re-run button then reruns that run and no task; the line sits above the failures so clipping never cuts it
  const retry =
    runUrl === null || chainConclusion(results) === 'success'
      ? []
      : ['', `> Retry from [the workflow run](${runUrl}) that ran this chain, not with this check's re-run button.`]
  const lines = [...chainTable(chain, results), ...retry, ...(failures.length === 0 ? [] : ['', ...failures])]
  return { title, body: lines.join('\n'), text: chainState(chain, results) }
}

/**
 * The hooks that keep one item per chain. Each chain's requests wait for the one before them,
 * starting with the first show: a hook called before it has answered waits for it, updates
 * waiting behind a request collapse into the latest state, and an update still waiting when the
 * ending is queued is dropped, so the ending is the chain's last request. Every hook answers once
 * its request (or the request it collapsed into) is done. The items of wholly inherited chains
 * share one queue of their own, one request in flight and a rest after each, since a plan can hold
 * over a hundred of them and each is a single request.
 *
 * @param sink - The run sink
 * @param commit - The commit the items are shown beside
 * @param notice - Where the one notice goes when the sink refuses
 * @param onRecords - Told the items by name whenever one is shown first or ended
 * @param runUrl - The run's page, which the item of a chain that did not succeed links to retry from
 * @param wait - Waits between the items of wholly inherited chains
 * @returns The hooks; after a refusal they do nothing
 */
export function chainChecks(
  sink: LiveSink,
  commit: string,
  notice: (message: string) => void,
  onRecords: (records: CheckRecords) => void = () => undefined,
  runUrl: string | null = null,
  wait: (ms: number) => Promise<void> = pause
): ChainChecks {
  const records = createMap<string, CheckRecord>()
  const queues = createMap<string, ChainQueue>()
  let inheritedTail: Promise<void> = promiseResolve()
  let enabled = true
  const publish = (): void => onRecords(fromEntries(records))
  const report = (error: unknown, name: string): void => {
    const message = error instanceof Error ? error.message : String(error)
    // why: several chains start at once, so the first refusal speaks and switches the rest off; anything else costs only its own request
    if (isRefusal(error)) {
      if (!enabled) return
      enabled = false
      notice(`check runs are off for this run: ${message}`)
    } else if (enabled) notice(`the check run of ${name} missed a request: ${message}`)
  }
  const item = (chain: Chain, state: SinkItem['state'], view: ItemView, handle?: string): LiveItem => {
    const shown = { commit, name: checkName(chain), state, title: view.title, body: view.body, url: runUrl, text: view.text }
    return handle === undefined ? shown : { ...shown, handle }
  }
  const open = (chain: Chain): ChainQueue | null => {
    const queue = queues.get(checkName(chain))
    return queue === undefined || queue.ending || queue.dead || !enabled ? null : queue
  }
  const enqueue = (queue: ChainQueue, name: string, request: (handle: string) => Promise<void>): Promise<void> => {
    const previous = queue.tail
    const sent = previous.then(async (handle) => {
      await request(handle)
      return handle
    })
    // why: a failed update must not hold back the chain's later requests, so the queue moves on from the handle whatever the request did
    queue.tail = sent.catch(() => previous)
    // why: after a failed first show the tail rejects with it, which the show already reported, so a tail nothing follows must not surface as unhandled
    queue.tail.catch(() => undefined)
    return sent.then(
      () => undefined,
      (error: unknown) => {
        // why: requests queued behind a first show that failed fail with it, and that show already spoke
        if (!queue.dead) report(error, name)
      }
    )
  }
  return {
    onStart: async (chain) => {
      if (!enabled) return
      const name = checkName(chain)
      const created = sink.show({ commit, name, state: 'running', title: name, body: '', url: runUrl }).then((handle) => {
        records.set(name, { handle, completed: false })
        publish()
        return handle
      })
      const queue: ChainQueue = { tail: created, latest: null, queued: null, ending: false, dead: false }
      queues.set(name, queue)
      return created.then(
        () => undefined,
        (error: unknown) => {
          queue.dead = true
          report(error, name)
        }
      )
    },
    onTask: async (chain, results) => {
      const queue = open(chain)
      if (queue === null) return
      queue.latest = chainOutput(chain, results, `${results.length} of ${chain.tasks.length} tasks ended`, runUrl)
      if (queue.queued !== null) return queue.queued
      queue.queued = enqueue(queue, checkName(chain), async (handle) => {
        const view = queue.latest
        queue.latest = null
        queue.queued = null
        if (view !== null && enabled) await sink.show(item(chain, 'running', view, handle))
      })
      return queue.queued
    },
    onEnd: async (chain, results) => {
      const queue = open(chain)
      if (queue === null) return
      queue.ending = true
      queue.latest = null
      const outcome = chainConclusion(results)
      return enqueue(queue, checkName(chain), async (handle) => {
        if (!enabled) return
        await sink.show(item(chain, outcome, chainOutput(chain, results, `${results.length} tasks, ${outcome}`, runUrl), handle))
        records.set(checkName(chain), { handle, completed: true })
        publish()
      })
    },
    onInherited: (chain, results) => {
      const origins = results.flatMap((result) => (result.inherited === undefined ? [] : [result.inherited]))
      const title = `${results.length} tasks inherited from ${inheritedFrom(origins)}`
      // why: shown ended at once, the item leaves nothing to record or settle; a refusal on one switches the rest off like any other
      inheritedTail = inheritedTail.then(async () => {
        if (!enabled) return
        try {
          await sink.show(item(chain, chainConclusion(results), chainOutput(chain, results, title, runUrl)))
        } catch (error) {
          report(error, checkName(chain))
        }
        // why: a plan can hold over a hundred such chains on three environments at once, and a burst of creates is what a host refuses
        await wait(INHERITED_GAP_MS)
      })
      return inheritedTail
    },
  }
}
