/* lint-disable workspace/lib-require-jsdoc-example */
import type { AttemptRef } from '../model'
import type { RunStateWrite, UndeliveredWrite } from './types'

/** One request of a write, as it goes to the service. */
export interface WriteRequest {
  /** Which write it is. */
  readonly write: RunStateWrite
  /** The attempt it is for. */
  readonly ref: AttemptRef
  /** The leg or the phase it is of, or null. */
  readonly name: string | null
  /** Whether it carries an end. */
  readonly ends: boolean
  /** The HTTP method. */
  readonly method: 'PUT' | 'POST'
  /** The path, with the query of a graph's write. */
  readonly path: string
  /** The JSON text it carries. */
  readonly body: string
}

/** What one try of a request was answered with. */
export interface Reply {
  /** The HTTP status, or null where no answer came. */
  readonly status: number | null
  /** The code of a refusal, where its body had one. */
  readonly code: string | null
  /** How long a 429 asked to wait, where it said in seconds. */
  readonly retryAfterMs: number | null
}

/** A write the service took. */
export interface Delivered {
  /** Always `true`. */
  readonly delivered: true
}

/** A write the service did not take, and why. */
export interface NotDelivered {
  /** Always `false`. */
  readonly delivered: false
  /** Why it was not. */
  readonly why: UndeliveredWrite['why']
  /** The service's code or status, for a log. */
  readonly detail: string
}

/** How a write ended: delivered, or not and why. */
export type Outcome = Delivered | NotDelivered

/** What delivering a request needs of its writer. */
export interface Courier {
  /** Sends one try. */
  send(request: WriteRequest): Promise<Reply>
  /** Waits before a try is sent again. */
  sleep(ms: number): Promise<void>
  /** The clock. */
  now(): number
  /** When the writer stops sending, or null while nobody waits for it. */
  deadline(): number | null
  /** The code that stopped writing the request's run, or null while it may be written. */
  stopped(ref: AttemptRef): string | null
  /** Stops writing a run, for good, after a refusal of the credential. */
  stop(ref: AttemptRef, code: string): void
  /** The prerequisites the writer keeps for a request, in the order they are sent again. */
  prerequisites(request: WriteRequest): readonly WriteRequest[]
}

// note: Codes of a write whose prerequisite the service does not hold; the writer sends the prerequisites again, then the write once more.
const UNKNOWN: readonly string[] = ['attempt-unknown', 'plan-unknown', 'leg-unknown']

// note: How long the writer waits after each of the first unanswered tries, then after every later one.
const FIRST_WAITS_MS: readonly number[] = [1000, 2000, 3000]
const LATER_WAIT_MS = 10000

// note: How many tries a write that ends nothing has before it is lost.
const TRIES = 3

/** What the writer does with an answer. */
type Verdict = 'delivered' | 'stop' | 'prerequisites' | 'again' | 'lost'

/**
 * Reads what the writer does with one answer.
 *
 * @param reply - The status, the code and the wait of one try.
 * @returns Whether the write is done, stops its run, needs its prerequisites again, is sent again, or is lost.
 */
function verdictOf(reply: Reply): Verdict {
  const { status, code } = reply
  if (status === null || status === 429 || status >= 500) {
    return 'again'
  }
  if (status >= 200 && status < 300) {
    return 'delivered'
  }
  if (status === 401 || status === 403) {
    return 'stop'
  }
  return status === 409 && code !== null && UNKNOWN.includes(code) ? 'prerequisites' : 'lost'
}

/**
 * Sends one request until an answer settles it, by the service's rule for each answer: a success goes on; a refused credential stops the
 * run; a missing prerequisite sends the kept prerequisites again and the request once more; a 429, a failure of the service and silence
 * send it again after a wait, three tries in all for a request that ends nothing and without end for one that ends something, until the
 * writer's deadline; any other answer loses it.
 *
 * @param request - The method, the path and the body, with what the write is.
 * @param courier - What the writer gives the delivery.
 * @param tries - How many tries went unanswered so far.
 * @param resent - Whether the prerequisites were sent again already.
 * @param last - The last answer, for a request given up without another.
 * @returns How the request ended.
 */
export async function deliver(request: WriteRequest, courier: Courier, tries = 0, resent = false, last = 'unsent'): Promise<Outcome> {
  const stopped = courier.stopped(request.ref)
  if (stopped !== null) {
    return { delivered: false, why: 'stopped', detail: stopped }
  }
  const deadline = courier.deadline()
  if (deadline !== null && courier.now() >= deadline) {
    return { delivered: false, why: 'unanswered', detail: last }
  }
  const reply = await courier.send(request)
  const detail = reply.code ?? (reply.status === null ? 'no answer' : `${reply.status}`)
  const verdict = verdictOf(reply)
  if (verdict === 'delivered') {
    return { delivered: true }
  }
  if (verdict === 'stop') {
    courier.stop(request.ref, detail)
    return { delivered: false, why: 'stopped', detail }
  }
  if (verdict === 'lost' || (verdict === 'prerequisites' && resent)) {
    return { delivered: false, why: 'refused', detail }
  }
  if (verdict === 'prerequisites') {
    for (const prerequisite of courier.prerequisites(request)) {
      // why: a prerequisite is create-or-same, and what becomes of it shows in the answer to the request sent after it
      await deliver(prerequisite, courier, 0, true)
    }
    return deliver(request, courier, tries, true, detail)
  }
  const unanswered = tries + 1
  const wait = reply.status === 429 && reply.retryAfterMs !== null ? reply.retryAfterMs : (FIRST_WAITS_MS[unanswered - 1] ?? LATER_WAIT_MS)
  const latest = courier.deadline()
  if ((!request.ends && unanswered >= TRIES) || (latest !== null && courier.now() + wait > latest)) {
    return { delivered: false, why: 'unanswered', detail }
  }
  await courier.sleep(wait)
  return deliver(request, courier, unanswered, resent, detail)
}
