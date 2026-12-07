/* lint-disable workspace/lib-require-jsdoc-example */
import type { AttemptRef, GraphDocument, TaskReport } from '../model'
import type { RunStatePaths } from '../paths'
import type { Item } from './batch'
import type { Courier, Outcome, Reply, WriteRequest } from './deliver'
import type { RunStateWrite, RunStateWriter, UndeliveredWrite } from './types'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createPromise, promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { createURLSearchParams } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { takeBatch } from './batch'
import { deliver } from './deliver'

/** What a writer is made with. */
export interface WriterSetup {
  /** The service's name for the CI host: a write for an attempt of another host is refused before it is sent. */
  readonly host: string
  /** The paths of the repository's resources. */
  readonly paths: RunStatePaths
  /** Sends one try of a request with the writer's credential. It never rejects. */
  readonly send: (request: WriteRequest) => Promise<Reply>
  /** The clock. */
  readonly now: () => number
  /** Waits before a request is sent again. */
  readonly sleep: (ms: number) => Promise<void>
  /** Says, once per cause, that a run stopped being written or a write was lost. */
  readonly notice: (message: string) => void
}

/** The writer of a client, with the graph's write that shares its lanes. */
export interface Writers {
  /** The writes of one run. */
  readonly writer: RunStateWriter
  /** Writes the graph a main run planned from. */
  readonly putGraph: (ref: AttemptRef, document: GraphDocument) => Promise<void>
}

// note: How long a settle keeps sending when it is not told: longer than any workload token lives after the job that asked for it.
const PATIENCE_MS = 900000

/**
 * Names an attempt, for the writer's own keys.
 *
 * @param ref - The host, the run and the try.
 * @returns The three joined by slashes.
 */
function attemptKey(ref: AttemptRef): string {
  return `${ref.host}/${ref.run}/${ref.attempt}`
}

/**
 * Tells whether a report says its thing ended.
 *
 * @param document - A report.
 * @returns `true` for a report whose state is `ended`.
 */
function endsOne(document: unknown): boolean {
  return (document as Pick<TaskReport, 'state'>).state === 'ended'
}

/**
 * Builds a writer: a lane for each attempt and one for each leg of it, each sending one request at a time in the order given, with the task
 * reports that wait batched under the service's bounds. A leg's lane waits for the attempt's header and plan given before it, and an
 * attempt's end waits for everything of the attempt given before it. The header, the plan and each leg's `running` report are kept, to be
 * sent again where the service says it lacks them.
 *
 * @param setup - The host, the paths, how a request is sent, the clock, the wait and where notices go.
 * @returns The writer and the graph's write.
 */
export function createWriter(setup: WriterSetup): Writers {
  const { host, paths, now, notice } = setup
  const lanes = createMap<string, Item[]>()
  const pending = createSet<Item>()
  const kept = createMap<string, WriteRequest>()
  const stops = createMap<string, string>()
  const said = createSet<string>()
  const deadlines: number[] = []
  let undelivered: UndeliveredWrite[] = []

  const tell = (cause: string, message: string): void => {
    if (!said.has(cause)) {
      said.add(cause)
      notice(message)
    }
  }
  const requestOf = (items: readonly Item[]): WriteRequest => {
    const [{ write, ref, name, document }] = items as readonly [Item, ...Item[]]
    const base = { write, ref, name, ends: items.some((item) => item.ends) }
    if (write === 'tasks') {
      const tasks = items.map((item) => item.document)
      return { ...base, method: 'POST', path: paths.tasks(ref, name as string), body: stringify({ schema: 1, tasks }) }
    }
    const query = createURLSearchParams({ host: ref.host, run: ref.run, attempt: `${ref.attempt}` }).toString()
    const path: Readonly<Record<Exclude<RunStateWrite, 'tasks'>, () => string>> = {
      open: () => paths.attempt(ref),
      plan: () => paths.plan(ref),
      leg: () => paths.leg(ref, name as string),
      phase: () => paths.phase(ref, name as string),
      close: () => paths.end(ref),
      graph: () => `${paths.graph}?${query}`,
    }
    return { ...base, method: 'PUT', path: path[write](), body: stringify(document) }
  }
  const courier: Courier = {
    send: setup.send,
    sleep: setup.sleep,
    now,
    deadline: () => (deadlines.length === 0 ? null : deadlines.reduce((soonest, at) => (at < soonest ? at : soonest))),
    stopped: (ref) => stops.get(`${ref.host}/${ref.run}`) ?? null,
    stop: (ref, code) => {
      stops.set(`${ref.host}/${ref.run}`, code)
      tell(`stop:${ref.host}/${ref.run}`, `The run-state service refused the credential (${code}); nothing more of run ${ref.run} is sent.`)
    },
    prerequisites: ({ write, ref, name, ends }) => {
      const key = attemptKey(ref)
      const wanted =
        write === 'tasks' || write === 'leg'
          ? [`${key}#open`, `${key}#plan`, ...(write === 'tasks' || ends ? [`${key}#leg:${name}`] : [])]
          : [`${key}#open`]
      return wanted.flatMap((held) => kept.get(held) ?? [])
    },
  }
  const settleItems = (items: readonly Item[], outcome: Outcome): void => {
    if (outcome.delivered === false) {
      const [{ write, ref, name }] = items as readonly [Item, ...Item[]]
      const tasks = write === 'tasks' ? items.map((item) => item.document as TaskReport) : []
      undelivered.push({ write, ref, name, tasks, ends: items.some((item) => item.ends), why: outcome.why, detail: outcome.detail })
      if (outcome.why === 'refused') {
        tell(`lost:${outcome.detail}`, `A write of ${write} was refused (${outcome.detail}) and is lost; the writer goes on.`)
      }
    }
    for (const item of items) {
      pending.delete(item)
      item.finish()
    }
  }
  const drain = async (lane: string, items: Item[]): Promise<void> => {
    while (items.length > 0) {
      await promiseAll((items[0] as Item).after)
      const taken = takeBatch(items)
      settleItems(taken, await deliver(requestOf(taken), courier))
    }
    lanes.delete(lane)
  }
  const give = async (
    write: RunStateWrite,
    ref: AttemptRef,
    name: string | null,
    documents: readonly unknown[],
    ends: (document: unknown) => boolean
  ): Promise<void> => {
    if (documents.length === 0) {
      return
    }
    const key = attemptKey(ref)
    const leg = write === 'leg' || write === 'tasks'
    const of = [...pending].filter((item) => attemptKey(item.ref) === key)
    const after =
      write === 'close'
        ? of.map((item) => item.done)
        : leg
          ? of.filter((item) => item.write === 'open' || item.write === 'plan').map((item) => item.done)
          : []
    const items = documents.map((document): Item => {
      let finish: () => void
      const done = createPromise<void>((resolve) => {
        finish = resolve
      })
      return { write, ref, name, document, ends: ends(document), after, done, finish: () => finish() }
    })
    if (ref.host !== host) {
      settleItems(items, { delivered: false, why: 'refused', detail: 'host' })
      return
    }
    const prerequisite =
      write === 'open' || write === 'plan' ? `${key}#${write}` : write === 'leg' && !endsOne(documents[0]) ? `${key}#leg:${name}` : null
    if (prerequisite !== null && !kept.has(prerequisite)) {
      kept.set(prerequisite, requestOf(items))
    }
    for (const item of items) {
      pending.add(item)
    }
    const lane = leg ? `${key}#leg:${name}` : `${key}#attempt`
    const queued = lanes.get(lane)
    if (queued === undefined) {
      lanes.set(lane, items)
      void drain(lane, items)
    } else {
      queued.push(...items)
    }
  }
  const settle = async (patienceMs = PATIENCE_MS): Promise<readonly UndeliveredWrite[]> => {
    const deadline = now() + patienceMs
    deadlines.push(deadline)
    await promiseAll([...pending].map((item) => item.done))
    deadlines.splice(deadlines.indexOf(deadline), 1)
    const answer = undelivered
    undelivered = []
    return answer
  }
  const never = (): boolean => false
  return {
    writer: {
      open: (ref, header) => give('open', ref, null, [header], never),
      plan: (ref, plan) => give('plan', ref, null, [plan], never),
      leg: (ref, report) => give('leg', ref, report.leg, [report], endsOne),
      tasks: (ref, leg, reports) => give('tasks', ref, leg, reports, endsOne),
      phase: (ref, report) => give('phase', ref, report.phase, [report], endsOne),
      close: (ref, end) => give('close', ref, null, [end], () => true),
      settle,
    },
    putGraph: (ref, document) => give('graph', ref, null, [document], never),
  }
}
