import type { ServiceClock, ServiceEvent } from '@hyperfrontend/server'
import type { ReadmePart } from './markdown'
import type { ReadmeRender } from './readme-worker'
import { Worker } from 'node:worker_threads'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise, promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { escapeHtml } from './html'
import { README_READY, README_WORKER_DATA } from './readme-worker'

/** A README the worker rendered. */
export interface ReadmeRendered {
  /** Always `rendered`. */
  readonly kind: 'rendered'
  /** The parts, in order. */
  readonly parts: readonly ReadmePart[]
  /** Whether the README held HTML, which is not shown. */
  readonly html: boolean
}

/** A README the renderer gave up on, shown as text. */
export interface ReadmeGaveUp {
  /** Always `gave-up`. */
  readonly kind: 'gave-up'
}

/** A README the renderer had no turn for, shown as text until the page is loaded again. */
export interface ReadmeBusy {
  /** Always `busy`. */
  readonly kind: 'busy'
}

/** What a render comes to. */
export type ReadmeOutcome = ReadmeRendered | ReadmeGaveUp | ReadmeBusy

/** The README renderer of an instance: one worker, one render at a time, its outcomes kept by blob id. */
export interface ReadmeRenderer {
  /** Whether the instance was given a worker module; without one every README is shown as text. */
  readonly enabled: boolean
  /** The outcome kept for a blob id, or `null`: a page asks before it reads the blob, so a kept README costs no Git call. */
  cached(blob: string): ReadmeRendered | ReadmeGaveUp | null
  /** Renders a README, or joins the render of the same blob id that waits or runs. It settles within the wait and the deadline. */
  render(blob: string, source: string): Promise<ReadmeOutcome>
  /** Ends the worker; every render in flight settles as busy. */
  close(): Promise<void>
}

/** What the renderer is built from. */
export interface ReadmeDeps {
  /** The module the worker is started on, a `URL` or an absolute path; `undefined` for none. */
  readonly module: URL | string | undefined
  /** The timers of the wait and the deadline. */
  readonly clock: ServiceClock
  /** Where a worker that could not be started is reported. */
  readonly report: (event: ServiceEvent) => void
}

/** Where a README is viewed, which decides the address of each of its relative targets. */
export interface ReadmePlace {
  /** The repository's path below the origin, with its leading slash: `/acme/widgets`. */
  readonly base: string
  /** The page's revision as an address holds it, every segment encoded. */
  readonly revision: string
  /** The segments of the README's directory, none for the root. */
  readonly directory: readonly string[]
}

/** One render that waits or runs. */
interface Job {
  /** The README's blob id. */
  readonly blob: string
  /** The README's Markdown. */
  readonly source: string
  /** What every page that asked for it waits on. */
  readonly promise: Promise<ReadmeOutcome>
  /** Settles the promise. */
  readonly resolve: (outcome: ReadmeOutcome) => void
  /** The timer of its wait, then of its deadline. */
  timer: unknown
}

/** What the map keeps for a blob id. */
interface Kept {
  /** The outcome, or `null` for the mark of a first deadline. */
  readonly outcome: ReadmeRendered | ReadmeGaveUp | null
  /** What it counts against the map's bound. */
  readonly bytes: number
}

/** How long a posted render may take, in milliseconds; past it the worker is ended. */
export const README_DEADLINE_MS = 2000

/** How long a render may wait for its turn, in milliseconds; past it the page shows the busy line. */
export const README_WAIT_MS = 2000

/** The most renders that wait at once. */
export const README_MOST_WAITING = 4

/** The most rendered text the map keeps, in characters; the least recently used goes first. */
export const README_KEPT_BYTES = 16777216

// note: What any entry counts beside its text, so that entries without text are bounded in number too.
const ENTRY_BYTES = 64

// note: The worker's bounds. The worst 64 KiB input measured needed 45 MiB of heap, and an ordinary README of 44 KiB 21 MiB.
const WORKER_LIMITS = /*#__PURE__*/ freeze({ maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 16, stackSizeMb: 4 })

const GAVE_UP: ReadmeGaveUp = /*#__PURE__*/ freeze({ kind: 'gave-up' })
const BUSY: ReadmeBusy = /*#__PURE__*/ freeze({ kind: 'busy' })

/**
 * Reads what a worker posted as the answer to a render.
 *
 * @param message - Anything a worker posted but its ready mark.
 * @returns Rendered for parts, a give-up for `null`, and `undefined` for anything else, which is no answer.
 */
function outcomeOf(message: unknown): ReadmeRendered | ReadmeGaveUp | undefined {
  if (message === null) return GAVE_UP
  const answer = message as Partial<ReadmeRendered> | undefined
  return isArray(answer?.parts)
    ? freeze({ kind: 'rendered', parts: answer.parts as readonly ReadmePart[], html: answer.html === true })
    : undefined
}

/**
 * Measures what an outcome counts against the map's bound.
 *
 * @param outcome - A kept outcome.
 * @returns Its rendered text in characters, and the fixed count of any entry.
 */
function sizeOf(outcome: ReadmeRendered | ReadmeGaveUp): number {
  return outcome.kind === 'gave-up'
    ? ENTRY_BYTES
    : outcome.parts.reduce<number>(
        (sum, part) => sum + (typeof part === 'string' ? part.length : part.target.length + part.inner.length),
        ENTRY_BYTES
      )
}

/**
 * Builds the README renderer of an instance. Rendering never runs on the event loop: a parser is far from linear on ordinary shapes, and
 * while it ran nothing else would. One worker is started at the first render and kept, bounded to 64 MiB of heap; a render is posted only
 * to a worker that said it is ready, one at a time; a render not answered within the deadline ends the worker. At most four renders
 * wait, one per blob id, and one that finds the queue full or waits past its bound is busy. An outcome is kept by blob id, whose bytes
 * never change: rendered parts, and a give-up only when it is the README's own (the parser threw, a bound was passed, the worker passed
 * its memory limit, or the deadline was reached for that blob id a second time, since on a loaded host a first one may be the host's).
 *
 * @param deps - The worker's module, the timers and the report.
 * @returns The renderer, its worker not started yet.
 *
 * @example A page rendering a README it has not kept
 * ```typescript
 * const readme = createReadme({ module: new URL(import.meta.url), clock: SYSTEM_CLOCK, report })
 * const outcome = readme.cached(blob) ?? (await readme.render(blob, source))
 * // => { kind: 'rendered', parts: ['<h1>Widgets</h1>'], html: false }
 * ```
 */
export function createReadme(deps: ReadmeDeps): ReadmeRenderer {
  const { clock } = deps
  const kept = createMap<string, Kept>()
  const jobs = createMap<string, Job>()
  const waiting: Job[] = []
  let keptBytes = 0
  let worker: Worker | null = null
  let ready = false
  let current: Job | null = null
  const forget = (blob: string): void => {
    keptBytes -= kept.get(blob)?.bytes ?? 0
    kept.delete(blob)
  }
  const keep = (blob: string, outcome: ReadmeRendered | ReadmeGaveUp | null): void => {
    forget(blob)
    const entry: Kept = { outcome, bytes: outcome === null ? ENTRY_BYTES : sizeOf(outcome) }
    kept.set(blob, entry)
    keptBytes += entry.bytes
    while (keptBytes > README_KEPT_BYTES) forget(kept.keys().next().value as string)
  }
  const settle = (job: Job, outcome: ReadmeOutcome): void => {
    clock.clearTimeout(job.timer)
    jobs.delete(job.blob)
    job.resolve(outcome)
  }
  const abandon = (old: Worker): Promise<number> => {
    // why: a worker that was let go still exits, which is not the next worker's exit; its error listener stays, since an error nobody listens for ends the process
    old.removeAllListeners('message')
    old.removeAllListeners('exit')
    return old.terminate()
  }
  const failed = (): void => {
    deps.report({ type: 'failure', code: 'readme-worker-failed', name: 'Error', method: null, route: null, path: null })
    for (const job of waiting.splice(0)) settle(job, GAVE_UP)
  }
  const expire = (job: Job): void => {
    const old = worker as Worker
    worker = null
    ready = false
    current = null
    void abandon(old)
    // how: the first deadline of a blob id leaves a mark and the second a give-up, so a README that only met a loaded host is tried once more
    keep(job.blob, kept.has(job.blob) ? GAVE_UP : null)
    settle(job, GAVE_UP)
    pump()
  }
  const answered = (message: unknown): void => {
    if (message === README_READY) {
      ready = true
      pump()
      return
    }
    // why: only a posted render is answered, and only by parts or a give-up; anything else a worker module posts is not the service's
    const outcome = outcomeOf(message)
    if (current === null || outcome === undefined) return
    const job = current
    current = null
    keep(job.blob, outcome)
    settle(job, outcome)
    pump()
  }
  const exited = (pastMemory: boolean): void => {
    const held = current
    const served = ready
    worker = null
    ready = false
    current = null
    if (!served) {
      failed()
      return
    }
    if (held !== null) {
      if (pastMemory) keep(held.blob, GAVE_UP)
      settle(held, GAVE_UP)
    }
    pump()
  }
  const start = (): void => {
    let started: Worker
    try {
      started = new Worker(deps.module as URL | string, { workerData: README_WORKER_DATA, resourceLimits: WORKER_LIMITS })
    } catch {
      failed()
      return
    }
    let pastMemory = false
    worker = started
    started.on('message', answered)
    started.on('error', (error: NodeJS.ErrnoException) => {
      pastMemory = error.code === 'ERR_WORKER_OUT_OF_MEMORY'
    })
    started.on('exit', () => exited(pastMemory))
  }
  const pump = (): void => {
    if (current !== null || waiting.length === 0) return
    if (worker === null) start()
    if (worker === null || !ready) return
    const job = waiting.shift() as Job
    clock.clearTimeout(job.timer)
    current = job
    job.timer = clock.setTimeout(() => expire(job), README_DEADLINE_MS)
    const render: ReadmeRender = { source: job.source }
    worker.postMessage(render)
  }
  const cached = (blob: string): ReadmeRendered | ReadmeGaveUp | null => {
    const entry = kept.get(blob)
    if (entry === undefined || entry.outcome === null) return null
    kept.delete(blob)
    kept.set(blob, entry)
    return entry.outcome
  }
  return freeze({
    enabled: deps.module !== undefined,
    cached,
    render: (blob: string, source: string) => {
      const known = cached(blob)
      if (known !== null) return promiseResolve(known)
      const joined = jobs.get(blob)
      if (joined !== undefined) return joined.promise
      if (waiting.length >= README_MOST_WAITING) return promiseResolve(BUSY)
      const settlers: Job['resolve'][] = []
      const promise = createPromise<ReadmeOutcome>((settled) => void settlers.push(settled))
      const job: Job = {
        blob,
        source,
        promise,
        resolve: settlers[0] as Job['resolve'],
        timer: clock.setTimeout(() => {
          waiting.splice(waiting.indexOf(job), 1)
          settle(job, BUSY)
        }, README_WAIT_MS),
      }
      jobs.set(blob, job)
      waiting.push(job)
      pump()
      return promise
    },
    close: async () => {
      for (const job of [...waiting.splice(0), ...(current === null ? [] : [current])]) settle(job, BUSY)
      current = null
      const old = worker
      worker = null
      ready = false
      if (old !== null) await abandon(old)
    },
  })
}

/**
 * Joins a rendered README's parts into HTML where it is viewed: each relative target is resolved against the README's directory and
 * written as the address of the file's page (a link) or of its bytes (an image) at the page's revision. A target that climbs above the
 * repository's root is written as its content alone, so a README can name no path outside its repository. Linear in the parts.
 *
 * @param parts - The parts the worker answered.
 * @param place - The repository, the revision and the directory the README is viewed at.
 * @returns The README's HTML.
 *
 * @example One answer at two revisions
 * ```typescript
 * const parts = ['<p>', { target: '../logo.png', as: 'img', inner: 'Logo' }, '</p>']
 * joinReadme(parts, { base: '/acme/widgets', revision: 'main', directory: ['docs'] })
 * // => '<p><img src="/acme/widgets/raw/main/logo.png" alt="Logo"></p>'
 * joinReadme(parts, { base: '/acme/widgets', revision: 'v1.0.0', directory: [] })
 * // => '<p>Logo</p>'
 * ```
 */
export function joinReadme(parts: readonly ReadmePart[], place: ReadmePlace): string {
  return parts
    .map((part) => {
      if (typeof part === 'string') return part
      const cut = part.target.search(/[?#]/)
      const path = cut === -1 ? part.target : part.target.slice(0, cut)
      const segments = path.charAt(0) === '/' ? [] : [...place.directory]
      for (const piece of decoded(path).split('/')) {
        if (piece === '..' && segments.length === 0) return part.inner
        if (piece === '..') segments.pop()
        else if (piece !== '' && piece !== '.') segments.push(piece)
      }
      const address = escapeHtml(
        `${[place.base, part.as === 'a' ? 'blob' : 'raw', place.revision, ...segments.map((segment) => encodeURIComponent(segment))].join('/')}${cut === -1 ? '' : part.target.slice(cut)}`
      )
      return part.as === 'a' ? `<a href="${address}">${part.inner}</a>` : `<img src="${address}" alt="${part.inner}">`
    })
    .join('')
}

/**
 * Decodes a target's path once, as a browser would before it asked for it.
 *
 * @param path - The path of a relative target.
 * @returns The path decoded, or as it is when its escapes are malformed.
 */
function decoded(path: string): string {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}
