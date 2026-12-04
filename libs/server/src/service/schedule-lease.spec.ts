import type { ScheduleKit } from './__test-utils__/schedule-kit'
import type { LeaseHolder } from './schedule-lease'
import type { Schedule, ScheduleOptions } from './schedule-options'
import { describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { never, pending, scheduleKit } from './__test-utils__/schedule-kit'
import { startSchedule } from './schedule'
import { holdLease, unleased } from './schedule-lease'
import { createCallBounds } from './schedule-wait'

// note: The interval of every schedule here, one hour.
const E = 3600000

// note: The lease time of every schedule and holder here, the default.
const TTL = 30000

/** A holder built over a kit's lease, and what it told its owner. */
interface Held {
  /** The holder under test. */
  readonly holder: LeaseHolder
  /** Every loss and every failure the holder told of, in order: `lost`, or the code and the error's name. */
  readonly told: string[]
}

/**
 * Starts a schedule named `work` with the kit's memory, lease and turn and a deadline of ten minutes, and runs the clock to its first turn.
 *
 * @param kit - The stand-ins, whose memory and lease already answer what the spec wants.
 * @param options - The options that differ.
 * @returns The running schedule, its first turn in flight when the lease was given.
 */
const start = async (kit: ScheduleKit, options: Partial<ScheduleOptions> = {}): Promise<Schedule> => {
  const schedule = startSchedule(
    { name: 'work', everyMs: E, turn: kit.turn, memory: kit.memory.memory, lease: kit.lease.lease, maxTurnMs: 600000, ...options },
    kit.deps
  )
  await kit.clock.run(0)
  return schedule
}

/**
 * Builds a holder over a kit's lease and clock.
 *
 * @param kit - The stand-ins.
 * @returns The holder and what it tells.
 */
const hold = (kit: ScheduleKit): Held => {
  const told: string[] = []
  const holder = holdLease({
    lease: kit.lease.lease,
    name: 'work',
    ttlMs: TTL,
    clock: kit.clock,
    calls: createCallBounds(kit.clock),
    fail: (code, error) => void told.push(`${code}:${(error as Error).name}`),
    lost: () => void told.push('lost'),
  })
  return { holder, told }
}

describe('startSchedule renewing its lease', () => {
  it('renews once, with its name and the lease time, a third of the lease time into a turn', async () => {
    const kit = scheduleKit()
    await start(kit)
    await kit.clock.run(10000)
    expect(kit.lease.calls.slice(1)).toEqual([['renew', 'work', TTL]])
  })

  it('counts each renewal from the answer of the one before, so two are never in flight', async () => {
    const kit = scheduleKit()
    const renewal = pending<boolean>()
    kit.lease.renew = () => renewal.promise
    await start(kit)
    await kit.clock.run(10000 + 4000)
    const whileInFlight = kit.lease.calls.length
    renewal.resolve(true)
    await flushPromises()
    kit.lease.renew = () => Promise.resolve(true)
    await kit.clock.run(9999)
    const before = kit.lease.calls.length
    await kit.clock.run(1)
    expect({ whileInFlight, before, after: kit.lease.calls.length }).toEqual({ whileInFlight: 2, before: 2, after: 3 })
  })

  it('aborts the signal of the turn and reports one lease-lost event when a renewal answers false, with no failure counted', async () => {
    const kit = scheduleKit()
    kit.lease.renew = () => Promise.resolve(false)
    await start(kit)
    await kit.clock.run(10000)
    expect({ aborted: kit.contexts[0].signal.aborted, events: kit.events }).toEqual({
      aborted: true,
      events: [
        { type: 'turn', schedule: 'work', outcome: 'lease-lost', durationMs: 10000, failures: 0, sinceCompletionMs: null, annotations: {} },
      ],
    })
  })

  it('reports a renewal that rejects and leaves the turn its signal when the next one answers true', async () => {
    const kit = scheduleKit()
    kit.lease.renew = () => Promise.reject(new Error('down'))
    await start(kit)
    await kit.clock.run(10000)
    kit.lease.renew = () => Promise.resolve(true)
    await kit.clock.run(TTL)
    expect({ aborted: kit.contexts[0].signal.aborted, events: kit.log.slice(4) }).toEqual({
      aborted: false,
      events: ['renew', 'failure:schedule-lease-renew', 'renew', 'renew', 'renew'],
    })
  })

  it('loses the lease when no renewal has succeeded by the time it would have run out', async () => {
    const kit = scheduleKit()
    kit.lease.renew = () => Promise.reject(new Error('down'))
    await start(kit)
    await kit.clock.run(TTL)
    expect(kit.log.slice(4)).toEqual(['renew', 'failure:schedule-lease-renew', 'renew', 'failure:schedule-lease-renew', 'turn:lease-lost'])
  })

  it('counts the lease from the moment a renewal was sent, not from its answer', async () => {
    const kit = scheduleKit()
    const renewal = pending<boolean>()
    kit.lease.renew = () => renewal.promise
    await start(kit)
    await kit.clock.run(10000 + 4000)
    renewal.resolve(true)
    await flushPromises()
    kit.lease.renew = () => never()
    await kit.clock.run(TTL - 4000 - 1)
    const before = kit.turns().length
    await kit.clock.run(1)
    expect({ before, after: kit.turns().map((event) => event.outcome) }).toEqual({ before: 0, after: ['lease-lost'] })
  })

  it('renews no more after the deadline of a turn, and releases only when the turn settles', async () => {
    const kit = scheduleKit()
    await start(kit, { maxTurnMs: 15000 })
    await kit.clock.run(15000 + 14000)
    const before = [...kit.log]
    kit.runs[0].reject(new Error('aborted'))
    await flushPromises()
    expect({ before, after: kit.log.slice(before.length) }).toEqual({
      before: ['read', 'acquire', 'read', 'turn', 'renew', 'turn:timed-out'],
      after: ['release'],
    })
  })

  it('renews a third of the lease time after the acquire that followed a turn that timed out, during the wait of its retry', async () => {
    const kit = scheduleKit()
    await start(kit, { maxTurnMs: 5000, retry: { attempts: 2, baseMs: 15000, factor: 1, jitter: 0 } })
    await kit.clock.run(5200)
    kit.runs[0].reject(new Error('aborted'))
    await flushPromises()
    await kit.clock.run(9999)
    const before = kit.log.slice(5)
    await kit.clock.run(1)
    expect({ before, after: kit.log.slice(5) }).toEqual({ before: ['acquire'], after: ['acquire', 'renew'] })
  })
})

describe('startSchedule losing its lease with no turn in flight', () => {
  it('cuts the wait of a retry, reports nothing, releases nothing, and reads again a lease time later', async () => {
    const kit = scheduleKit()
    kit.lease.renew = () => Promise.resolve(false)
    await start(kit, { retry: { attempts: 3, baseMs: 15000, factor: 1, jitter: 0 } })
    kit.runs[0].reject(new Error('failed'))
    await kit.clock.run(10000)
    const pendingAfter = kit.clock.pending()
    await kit.clock.run(TTL)
    expect({ pendingAfter, log: kit.log.slice(4) }).toEqual({
      pendingAfter: [TTL],
      log: ['turn:failed', 'renew', 'read', 'acquire', 'read', 'turn'],
    })
  })

  it('releases nothing when the lease runs out during the write of a completed turn, and reads again a lease time after the write settled', async () => {
    const kit = scheduleKit()
    const write = pending<void>()
    kit.memory.write = () => write.promise
    kit.lease.renew = () => never()
    await start(kit)
    await kit.clock.run(25000)
    kit.runs[0].resolve()
    await kit.clock.run(5000)
    await kit.clock.run(1000)
    write.resolve()
    await flushPromises()
    expect({ log: kit.log.slice(4), pending: kit.clock.pending() }).toEqual({
      log: ['renew', 'failure:schedule-lease-renew', 'turn:completed', 'write'],
      pending: [TTL],
    })
  })

  it('calls no turn and releases nothing when a renewal answers false during the second read', async () => {
    const kit = scheduleKit()
    const second = pending<number | null>()
    let reads = 0
    kit.memory.read = () => {
      reads += 1
      return reads === 2 ? second.promise : Promise.resolve(null)
    }
    kit.lease.renew = () => Promise.resolve(false)
    await start(kit, { leaseTtlMs: 15000 })
    await kit.clock.run(5000)
    second.resolve(null)
    await flushPromises()
    expect({ log: kit.log, pending: kit.clock.pending() }).toEqual({ log: ['read', 'acquire', 'read', 'renew'], pending: [15000] })
  })
})

describe('startSchedule ending during a call to its lease', () => {
  it('answers an acquire that says true after the schedule was closed with one release', async () => {
    const kit = scheduleKit()
    const acquire = pending<boolean>()
    kit.lease.acquire = () => acquire.promise
    const schedule = await start(kit)
    await schedule.close()
    acquire.resolve(true)
    await flushPromises()
    expect({ log: kit.log, pending: kit.clock.pending() }).toEqual({ log: ['read', 'acquire', 'release'], pending: [] })
  })

  it('sends no release for an acquire that says false after the schedule was closed', async () => {
    const kit = scheduleKit()
    const acquire = pending<boolean>()
    kit.lease.acquire = () => acquire.promise
    const schedule = await start(kit)
    await schedule.close()
    acquire.resolve(false)
    await flushPromises()
    expect(kit.log).toEqual(['read', 'acquire'])
  })

  it('leaves no unhandled rejection when the release nobody waits for rejects', async () => {
    const kit = scheduleKit()
    const acquire = pending<boolean>()
    kit.lease.acquire = () => acquire.promise
    kit.lease.release = () => Promise.reject(new Error('store-closed'))
    const schedule = await start(kit)
    await schedule.close()
    acquire.resolve(true)
    // why: the runner fails this file on an unhandled rejection, so reaching the assertion is the proof
    expect(await flushPromises()).toBeUndefined()
  })

  it('leaves no unhandled rejection, and reports nothing, when an acquire rejects after the schedule was closed', async () => {
    const kit = scheduleKit()
    const acquire = pending<boolean>()
    kit.lease.acquire = () => acquire.promise
    const schedule = await start(kit)
    await schedule.close()
    acquire.reject(new Error('store-closed'))
    await flushPromises()
    expect(kit.log).toEqual(['read', 'acquire'])
  })

  it('leaves no unhandled rejection, and reports nothing, when a renewal rejects after the schedule was closed', async () => {
    const kit = scheduleKit()
    const renewal = pending<boolean>()
    kit.lease.renew = () => renewal.promise
    const schedule = await start(kit)
    await kit.clock.run(10000)
    const closing = schedule.close()
    kit.runs[0].resolve()
    await closing
    const log = [...kit.log]
    renewal.reject(new Error('store-closed'))
    await flushPromises()
    expect(kit.log).toEqual(log)
  })

  it('releases a lease whose acquire was answered in the very tick the schedule was closed', async () => {
    const kit = scheduleKit()
    const closes: Promise<void>[] = []
    // how: the holder sets its renewal timer as it takes the answer, so a close queued there runs before the cycle learns of the answer
    const clock = {
      ...kit.clock,
      setTimeout: (callback: () => void, ms: number) => {
        if (ms === 10000 && kit.log.includes('acquire')) queueMicrotask(() => void closes.push(schedule.close()))
        return kit.clock.setTimeout(callback, ms)
      },
    }
    const schedule: Schedule = startSchedule(
      { name: 'work', everyMs: E, turn: kit.turn, memory: kit.memory.memory, lease: kit.lease.lease, maxTurnMs: 5000 },
      { ...kit.deps, clock }
    )
    await kit.clock.run(0)
    await closes[0]
    expect({ log: kit.log, pending: kit.clock.pending() }).toEqual({ log: ['read', 'acquire', 'release'], pending: [] })
  })

  it('leaves no timer and renews no more when its sink closes it on the failure of a renewal', async () => {
    const kit = scheduleKit()
    const closes: Promise<void>[] = []
    kit.lease.renew = () => Promise.reject(new Error('down'))
    const schedule: Schedule = startSchedule(
      { name: 'work', everyMs: E, turn: kit.turn, memory: kit.memory.memory, lease: kit.lease.lease, maxTurnMs: 600000 },
      { ...kit.deps, report: (event) => void (event.type === 'failure' && closes.push(schedule.close())) }
    )
    await kit.clock.run(10000)
    kit.runs[0].resolve()
    await closes[0]
    const pendingAfter = kit.clock.pending()
    await kit.clock.run(TTL)
    expect({ pendingAfter, calls: kit.lease.calls.map(([member]) => member) }).toEqual({
      pendingAfter: [],
      calls: ['acquire', 'renew', 'release'],
    })
  })

  it('gives an acquire that never settles ten seconds, then reports it and waits a lease time', async () => {
    const kit = scheduleKit()
    kit.lease.acquire = () => never()
    await start(kit)
    await kit.clock.run(10000)
    expect({ failures: kit.failures().map((event) => [event.code, event.name]), pending: kit.clock.pending() }).toEqual({
      failures: [['schedule-lease-acquire', 'TimeoutError']],
      pending: [TTL],
    })
  })
})

describe('holdLease', () => {
  it('holds nothing before it is asked', () => {
    expect(hold(scheduleKit()).holder.held()).toBe(false)
  })

  it('holds the lease once an acquire answered true', async () => {
    const kit = scheduleKit()
    const { holder } = hold(kit)
    expect([await holder.acquire(), holder.held()]).toEqual([true, true])
  })

  it('counts anything but true as a refusal', async () => {
    const kit = scheduleKit()
    kit.lease.acquire = () => Promise.resolve('yes' as unknown as boolean)
    const { holder } = hold(kit)
    expect([await holder.acquire(), holder.held(), kit.clock.pending()]).toEqual([false, false, []])
  })

  it('counts anything but true from a renewal as a loss', async () => {
    const kit = scheduleKit()
    kit.lease.renew = () => Promise.resolve(undefined as unknown as boolean)
    const { holder, told } = hold(kit)
    await holder.acquire()
    await kit.clock.run(10000)
    expect({ told, held: holder.held(), pending: kit.clock.pending() }).toEqual({ told: ['lost'], held: false, pending: [] })
  })

  it('counts the lease from the moment the acquire was sent, not from its answer', async () => {
    const kit = scheduleKit()
    const acquire = pending<boolean>()
    kit.lease.acquire = () => acquire.promise
    const { holder } = hold(kit)
    const acquiring = holder.acquire()
    await kit.clock.run(4000)
    acquire.resolve(true)
    await acquiring
    expect(kit.clock.pending()).toEqual([TTL - 4000, 10000])
  })

  it('holds nothing after a holder that asked again was refused, and sets no timer', async () => {
    const kit = scheduleKit()
    const { holder } = hold(kit)
    await holder.acquire()
    kit.lease.acquire = () => Promise.resolve(false)
    expect([await holder.acquire(), holder.held(), kit.clock.pending()]).toEqual([false, false, []])
  })

  it('stops renewing and keeps the lease and its end when it rests', async () => {
    const kit = scheduleKit()
    const { holder } = hold(kit)
    await holder.acquire()
    holder.rest()
    expect({ held: holder.held(), pending: kit.clock.pending() }).toEqual({ held: true, pending: [TTL] })
  })

  it('tells of the loss when the lease runs out while it rests', async () => {
    const kit = scheduleKit()
    const { holder, told } = hold(kit)
    await holder.acquire()
    holder.rest()
    await kit.clock.run(TTL)
    expect({ told, held: holder.held() }).toEqual({ told: ['lost'], held: false })
  })

  it('drops a renewal that is answered after the lease was released', async () => {
    const kit = scheduleKit()
    const renewal = pending<boolean>()
    kit.lease.renew = () => renewal.promise
    const { holder, told } = hold(kit)
    await holder.acquire()
    await kit.clock.run(10000)
    await holder.release()
    renewal.resolve(false)
    await flushPromises()
    expect({ told, pending: kit.clock.pending(), calls: kit.lease.calls.map(([member]) => member) }).toEqual({
      told: [],
      pending: [],
      calls: ['acquire', 'renew', 'release'],
    })
  })

  it('sends no release when it holds nothing', async () => {
    const kit = scheduleKit()
    const { holder } = hold(kit)
    await holder.release()
    expect(kit.lease.calls).toEqual([])
  })

  it('sends no release for a lease it forgot, and leaves it to run out', async () => {
    const kit = scheduleKit()
    const { holder } = hold(kit)
    await holder.acquire()
    holder.end()
    holder.forget()
    await holder.release()
    expect({ held: holder.held(), calls: kit.lease.calls.map(([member]) => member), pending: kit.clock.pending() }).toEqual({
      held: false,
      calls: ['acquire'],
      pending: [],
    })
  })

  it('reports a release that runs out of time, and resolves', async () => {
    const kit = scheduleKit()
    kit.lease.release = () => never()
    const { holder, told } = hold(kit)
    await holder.acquire()
    const releasing = holder.release()
    await kit.clock.run(10000)
    await releasing
    expect(told).toEqual(['schedule-lease-release:TimeoutError'])
  })
})

describe('unleased', () => {
  it('always holds, grants every acquire, and resolves every release', async () => {
    unleased.rest()
    unleased.end()
    unleased.forget()
    expect([await unleased.acquire(), unleased.held(), await unleased.release()]).toEqual([true, true, undefined])
  })

  it('is frozen', () => {
    expect(Object.isFrozen(unleased)).toBe(true)
  })
})
