import type { Answering } from './__test-utils__/store-stand-in'
import { createDeferred, describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { answers, ship, silent, unreachable } from './__test-utils__/store-stand-in'

/**
 * Tells whether a promise has settled by now.
 *
 * @param promise - What a flush returned.
 * @returns `true` once it resolved.
 */
const settled = async (promise: Promise<void>): Promise<boolean> => {
  let done = false
  void promise.then(() => {
    done = true
  })
  await flushPromises()
  return done
}

describe('flush', () => {
  it('sends everything at once, batch after batch, and leaves no timer', async () => {
    const { sink, clock, carried } = ship()
    Array.from({ length: 1100 }, (_, index) => sink.write(`line ${index}`))
    await sink.flush()
    expect({ sizes: carried().map((lines) => lines.length), timers: clock.pending() }).toEqual({ sizes: [500, 500, 100], timers: [] })
  })

  it('calls nobody for an empty queue', async () => {
    const { sink, calls } = ship()
    await sink.flush()
    expect(calls).toEqual([])
  })

  it('waits for the call under way and sends what was written since', async () => {
    const { sink, clock, next, carried } = ship()
    const answer = createDeferred<{ status: number }>()
    const held: Answering = () => answer.promise
    next(held)
    sink.write('a')
    await clock.run(1000)
    sink.write('b')
    const flushing = sink.flush()
    const early = await settled(flushing)
    answer.resolve({ status: 204 })
    await flushing
    expect({ early, carried: carried() }).toEqual({ early: false, carried: [['a'], ['b']] })
  })

  it('tries once more what the call under way could not deliver', async () => {
    const { sink, clock, next, carried } = ship()
    const answer = createDeferred<{ status: number }>()
    next(() => answer.promise)
    sink.write('a')
    await clock.run(1000)
    const flushing = sink.flush()
    answer.resolve({ status: 503 })
    await flushing
    expect(carried()).toEqual([['a'], ['a']])
  })

  it('does not wait for a pause to end', async () => {
    const { sink, clock, next, carried } = ship()
    next(unreachable)
    sink.write('a')
    await clock.run(1000)
    await sink.flush()
    expect({ carried: carried(), timers: clock.pending() }).toEqual({ carried: [['a'], ['a']], timers: [] })
  })

  it('resolves after its own bound when the store never answers, and aborts the call', async () => {
    const { sink, clock, next, calls } = ship({ flushMs: 300 })
    next(silent)
    sink.write('a')
    const flushing = sink.flush()
    await clock.run(299)
    const early = await settled(flushing)
    await clock.run(1)
    expect({ early, done: await settled(flushing), aborted: calls[0].call.signal.aborted, calls: calls.length }).toEqual({
      early: false,
      done: true,
      aborted: true,
      calls: 1,
    })
  })

  it('resolves after its bound though the transport ignores the abort', async () => {
    const { sink, clock, next } = ship()
    next(() => createDeferred<{ status: number }>().promise)
    sink.write('a')
    const flushing = sink.flush()
    await clock.run(1500)
    expect(await settled(flushing)).toBe(true)
  })

  it('tries once for a store that refuses, with the lines kept for later', async () => {
    const { sink, clock, next, carried } = ship()
    next(answers(503))
    sink.write('a')
    await sink.flush()
    const flushed = carried().length
    await clock.run(60000)
    expect({ flushed, carried: carried() }).toEqual({ flushed: 1, carried: [['a'], ['a']] })
  })

  it('tries nothing more once its bound passed during the call under way', async () => {
    const { sink, clock, next, carried } = ship()
    next(silent)
    sink.write('a')
    await clock.run(1000)
    const flushing = sink.flush()
    await clock.run(1500)
    await flushing
    expect(carried()).toEqual([['a']])
  })

  it('is one flush for two callers', async () => {
    const { sink } = ship()
    sink.write('a')
    const first = sink.flush()
    const same = sink.flush() === first
    await first
    expect(same).toBe(true)
  })

  it('can be asked for again', async () => {
    const { sink, carried } = ship()
    sink.write('a')
    await sink.flush()
    sink.write('b')
    await sink.flush()
    expect(carried()).toEqual([['a'], ['b']])
  })
})
