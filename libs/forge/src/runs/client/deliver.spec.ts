import type { Courier, Reply, WriteRequest } from './deliver'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock, REF, START } from './__test-utils__/harness'
import { deliver } from './deliver'

/** A courier whose replies are scripted, and what it was asked for. */
interface Scene {
  /** The courier. */
  readonly courier: Courier
  /** Every request sent, by its path, in order. */
  readonly sent: string[]
  /** Every wait, in order. */
  readonly waits: number[]
  /** The codes runs were stopped with. */
  readonly stops: string[]
}

/** How a scene is set up beyond its replies. */
interface SceneOptions {
  /** When the writer stops sending, relative to the start of the clock. */
  readonly deadlineIn?: number
  /** The code the run was stopped with before the request. */
  readonly stopped?: string
  /** The prerequisites the writer keeps. */
  readonly prerequisites?: readonly WriteRequest[]
}

/**
 * Builds the request of a write.
 *
 * @param path - Its path, which names it in the record of what was sent.
 * @param ends - Whether it carries an end.
 * @returns A leg's write of an empty document.
 */
function request(path: string, ends = false): WriteRequest {
  return { write: 'leg', ref: REF, name: 'linux', ends, method: 'PUT', path, body: '{}' }
}

/**
 * Builds a reply.
 *
 * @param status - Its status, or null for no answer.
 * @param code - Its refusal's code.
 * @param retryAfterMs - The wait it asked for.
 * @returns The status, the code and the wait.
 */
function reply(status: number | null, code: string | null = null, retryAfterMs: number | null = null): Reply {
  return { status, code, retryAfterMs }
}

/**
 * Builds a courier that answers the replies given in turn, then 200.
 *
 * @param replies - What each try is answered with, in turn.
 * @param options - The deadline, a stop and the prerequisites.
 * @returns The courier, and the record of what was sent, waited for and stopped.
 */
function scene(replies: readonly Reply[], options: SceneOptions = {}): Scene {
  const clock = handClock()
  const sent: string[] = []
  const stops: string[] = []
  const courier: Courier = {
    send: async ({ path }) => {
      sent.push(path)
      return replies[sent.length - 1] ?? reply(200)
    },
    sleep: clock.sleep,
    now: clock.now,
    deadline: () => (options.deadlineIn === undefined ? null : START + options.deadlineIn),
    stopped: () => options.stopped ?? stops[0] ?? null,
    stop: (_ref, code) => {
      stops.push(code)
    },
    prerequisites: () => options.prerequisites ?? [],
  }
  return { courier, sent, waits: clock.waits, stops }
}

describe('deliver', () => {
  it('delivers a write the service took', async () => {
    expect(await deliver(request('/w'), scene([reply(201)]).courier)).toEqual({ delivered: true })
  })

  it('sends nothing of a run that was stopped', async () => {
    const { courier, sent } = scene([], { stopped: 'scope' })
    expect({ outcome: await deliver(request('/w'), courier), sent }).toEqual({
      outcome: { delivered: false, why: 'stopped', detail: 'scope' },
      sent: [],
    })
  })

  it('gives up a write whose turn came after the deadline', async () => {
    expect(await deliver(request('/w'), scene([], { deadlineIn: 0 }).courier)).toEqual({
      delivered: false,
      why: 'unanswered',
      detail: 'unsent',
    })
  })

  it('stops the run when the credential is refused', async () => {
    const { courier, stops } = scene([reply(401)])
    expect({ outcome: await deliver(request('/w'), courier), stops }).toEqual({
      outcome: { delivered: false, why: 'stopped', detail: '401' },
      stops: ['401'],
    })
  })

  it('stops the run with the code of a refusal of its scope', async () => {
    expect(await deliver(request('/w'), scene([reply(403, 'binding')]).courier)).toEqual({
      delivered: false,
      why: 'stopped',
      detail: 'binding',
    })
  })

  it('loses a write that contradicts what the service holds', async () => {
    expect(await deliver(request('/w'), scene([reply(409, 'plan-differs')]).courier)).toEqual({
      delivered: false,
      why: 'refused',
      detail: 'plan-differs',
    })
  })

  it('loses a write refused with a status alone', async () => {
    expect(await deliver(request('/w'), scene([reply(413)]).courier)).toEqual({ delivered: false, why: 'refused', detail: '413' })
  })

  it('loses a write refused 409 without a code', async () => {
    expect(await deliver(request('/w'), scene([reply(409)]).courier)).toEqual({ delivered: false, why: 'refused', detail: '409' })
  })

  it('sends the prerequisites again, then the write once more, where the service lacks one', async () => {
    const { courier, sent } = scene([reply(409, 'leg-unknown')], { prerequisites: [request('/open'), request('/plan')] })
    await deliver(request('/w'), courier)
    expect(sent).toEqual(['/w', '/open', '/plan', '/w'])
  })

  it('delivers a write once its prerequisites were sent again', async () => {
    const { courier } = scene([reply(409, 'attempt-unknown')], { prerequisites: [request('/open')] })
    expect(await deliver(request('/w'), courier)).toEqual({ delivered: true })
  })

  it('loses a write the service lacks a prerequisite of twice', async () => {
    const { courier } = scene([reply(409, 'plan-unknown'), reply(201), reply(409, 'plan-unknown')], {
      prerequisites: [request('/plan')],
    })
    expect(await deliver(request('/w'), courier)).toEqual({ delivered: false, why: 'refused', detail: 'plan-unknown' })
  })

  it('loses a write that ends nothing after three tries the service did not answer', async () => {
    const { courier, waits } = scene([reply(503), reply(null), reply(502)])
    expect({ outcome: await deliver(request('/w'), courier), waits }).toEqual({
      outcome: { delivered: false, why: 'unanswered', detail: '502' },
      waits: [1000, 2000],
    })
  })

  it('names a try that got no answer', async () => {
    const { courier } = scene([reply(null), reply(null), reply(null)])
    expect(await deliver(request('/w'), courier)).toEqual({ delivered: false, why: 'unanswered', detail: 'no answer' })
  })

  it('keeps sending an end, every ten seconds after the first three waits', async () => {
    const { courier, waits } = scene([reply(503), reply(503), reply(503), reply(503), reply(503)])
    await deliver(request('/end', true), courier)
    expect(waits).toEqual([1000, 2000, 3000, 10000, 10000])
  })

  it('waits as long as a 429 asks', async () => {
    const { courier, waits } = scene([reply(429, null, 45000)])
    await deliver(request('/w'), courier)
    expect(waits).toEqual([45000])
  })

  it('waits by its own schedule after a 429 that names no wait', async () => {
    const { courier, waits } = scene([reply(429)])
    await deliver(request('/w'), courier)
    expect(waits).toEqual([1000])
  })

  it('does not wait past the deadline', async () => {
    const { courier, waits } = scene([reply(503), reply(503)], { deadlineIn: 2500 })
    expect({ outcome: await deliver(request('/end', true), courier), waits }).toEqual({
      outcome: { delivered: false, why: 'unanswered', detail: '503' },
      waits: [1000],
    })
  })

  it('gives up with the last answer once a wait reached the deadline', async () => {
    const { courier, sent } = scene([reply(504)], { deadlineIn: 1000 })
    expect({ outcome: await deliver(request('/end', true), courier), sent }).toEqual({
      outcome: { delivered: false, why: 'unanswered', detail: '504' },
      sent: ['/end'],
    })
  })
})
