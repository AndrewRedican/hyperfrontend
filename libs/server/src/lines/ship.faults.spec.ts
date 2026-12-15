import type { ServiceEvent } from '../service/events'
import type { LineSink } from './ship'
import { describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { answers, KEY, ORIGIN, ship, silent, unreachable } from './__test-utils__/store-stand-in'

/**
 * Builds the event the shipper reports for a fault.
 *
 * @param code - Which fault, `lines-refused` and the like.
 * @param name - What the thrown error calls itself.
 * @param cause - The cause, when there is one.
 * @returns The event.
 */
const failure = (code: string, name: string, cause?: string): ServiceEvent => ({
  type: 'failure',
  code,
  name,
  method: null,
  route: null,
  path: null,
  ...(cause === undefined ? {} : { cause }),
})

describe('a store that fails', () => {
  it.each([
    ['cannot be reached', unreachable],
    ['answers 503', answers(503)],
    ['answers 401, as one that has not been given the key yet', answers(401)],
    ['answers a redirect', answers(307)],
  ])('is sent the same lines again when it %s, ahead of the newer ones', async (_name, answering) => {
    const { sink, clock, next, carried } = ship()
    next(answering)
    sink.write('a')
    await clock.run(1000)
    sink.write('b')
    await clock.run(2000)
    expect(carried()).toEqual([['a'], ['a', 'b']])
  })

  it.each([400, 413, 422])('is never sent a batch again it answered %i', async (status) => {
    const { sink, clock, next, carried } = ship()
    next(answers(status))
    sink.write('a')
    await clock.run(1000)
    sink.write('b')
    await clock.run(60000)
    expect(carried()).toEqual([['a'], ['b']])
  })

  it('is tried again after pauses that double up to thirty seconds', async () => {
    const { sink, clock, next } = ship()
    next(...Array.from({ length: 7 }, () => unreachable))
    sink.write('a')
    const pauses: (readonly number[])[] = []
    for (let tries = 0; tries < 7; tries += 1) {
      pauses.push(clock.pending())
      await clock.run(clock.pending()[0])
      await flushPromises()
    }
    expect([...pauses, clock.pending()]).toEqual([[1000], [2000], [4000], [8000], [16000], [30000], [30000], [30000]])
  })

  it('is never paused for less than the wait', async () => {
    const { sink, clock, next } = ship({ waitMs: 40000 })
    next(unreachable)
    sink.write('a')
    await clock.run(40000)
    expect(clock.pending()).toEqual([40000])
  })

  it('gets its first pause back once it took a batch', async () => {
    const { sink, clock, next } = ship()
    next(unreachable, unreachable)
    sink.write('a')
    await clock.run(7000)
    sink.write('b')
    expect(clock.pending()).toEqual([1000])
  })

  it('is given up on at the deadline of a call', async () => {
    const { sink, clock, next, carried } = ship({ timeoutMs: 5000 })
    next(silent)
    sink.write('a')
    await clock.run(1000)
    const waiting = clock.pending()
    await clock.run(5000 + 2000)
    expect({ waiting, carried: carried() }).toEqual({ waiting: [5000], carried: [['a'], ['a']] })
  })

  it('never has two calls at once', async () => {
    const { sink, clock, next, calls } = ship()
    next(silent)
    sink.write('a')
    await clock.run(1000)
    sink.write('b')
    await clock.run(5000)
    expect({ calls: calls.length, timers: clock.pending() }).toEqual({ calls: 1, timers: [10000] })
  })

  it('costs the oldest lines and never the newest', async () => {
    const { sink, clock, next, carried } = ship({ mostPending: 2 })
    next(unreachable)
    sink.write('a')
    await clock.run(1000)
    ;['b', 'c', 'd'].forEach((line) => sink.write(line))
    await clock.run(2000)
    expect(carried()).toEqual([['a'], ['c', 'd']])
  })
})

describe('what a shipper reports', () => {
  it.each([
    ['cannot be reached', unreachable, failure('lines-unreachable', 'TypeError')],
    ['answers 503', answers(503), failure('lines-refused', 'Error', 'status-503')],
    ['answers 400', answers(400), failure('lines-refused', 'Error', 'status-400')],
  ])('is one event for a store that %s', async (_name, answering, event) => {
    const { sink, clock, next, events } = ship()
    next(answering)
    sink.write('a')
    await clock.run(1000)
    expect(events).toEqual([event])
  })

  it('is one event for each cause of a run of failures, and another after the store came back', async () => {
    const { sink, clock, next, events } = ship()
    next(unreachable, answers(503), answers(204), answers(503))
    sink.write('a')
    await clock.run(7000)
    sink.write('b')
    await clock.run(1000)
    expect(events).toEqual([
      failure('lines-unreachable', 'TypeError'),
      failure('lines-refused', 'Error', 'status-503'),
      failure('lines-refused', 'Error', 'status-503'),
    ])
  })

  it('names a key that is refused behind an outage, and each cause once however they alternate', async () => {
    const { sink, clock, next, events } = ship()
    next(unreachable, answers(401), unreachable, answers(401), answers(503))
    sink.write('a')
    await clock.run(31000)
    expect(events).toEqual([
      failure('lines-unreachable', 'TypeError'),
      failure('lines-refused', 'Error', 'status-401'),
      failure('lines-refused', 'Error', 'status-503'),
    ])
  })

  it('is one event for a run of dropped lines', async () => {
    const { sink, events } = ship({ mostPending: 1 })
    ;['a', 'b', 'c'].forEach((line) => sink.write(line))
    expect(events).toEqual([failure('lines-dropped', 'Error')])
  })

  it('says that lines were dropped when a batch comes back to a full queue', async () => {
    const { sink, clock, next, events } = ship({ mostPending: 1 })
    next(silent)
    sink.write('a')
    await clock.run(1000)
    sink.write('b')
    await clock.run(10000)
    expect(events).toEqual([failure('lines-unreachable', 'AbortError'), failure('lines-dropped', 'Error')])
  })

  it('is never shipped, though the report ends in the same sink', async () => {
    const wired: LineSink[] = []
    const shipping = ship({ report: (event) => wired.forEach((sink) => sink.write(`failure code=${(event as { code: string }).code}`)) })
    wired.push(shipping.sink)
    shipping.next(unreachable)
    shipping.sink.write('a')
    await shipping.clock.run(3000)
    expect(shipping.carried()).toEqual([['a'], ['a']])
  })

  it('names neither the key nor the origin', async () => {
    const { sink, clock, next, events } = ship()
    next(async () => {
      throw new TypeError(`Headers.append: "${KEY}" is an invalid header value for ${ORIGIN}`)
    })
    sink.write('a')
    await clock.run(1000)
    expect([KEY, ORIGIN].filter((secret) => JSON.stringify(events).includes(secret))).toEqual([])
  })

  it('never costs a line when the report throws or there is none', async () => {
    const carried: string[][][] = []
    const thrower = (): void => {
      throw new Error('no')
    }
    for (const report of [thrower, undefined]) {
      const shipping = ship({ report })
      shipping.next(unreachable)
      shipping.sink.write('a')
      await shipping.clock.run(3000)
      carried.push(shipping.carried())
    }
    expect(carried).toEqual([
      [['a'], ['a']],
      [['a'], ['a']],
    ])
  })
})
