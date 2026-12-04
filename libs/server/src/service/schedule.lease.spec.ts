import type { ScheduleKit } from './__test-utils__/schedule-kit'
import type { Schedule, ScheduleOptions } from './schedule-options'
import { describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { scheduleKit } from './__test-utils__/schedule-kit'
import { startSchedule } from './schedule'

// note: The interval of every schedule here, one hour.
const E = 3600000

// note: The lease time of every schedule here, the default.
const TTL = 30000

/**
 * Starts a schedule named `work` with the kit's memory, lease and turn and a deadline of ten minutes, and runs the clock to its first timer.
 *
 * @param kit - The stand-ins, whose memory and lease already answer what the spec wants.
 * @param options - The options that differ.
 * @returns The running schedule, its first cycle under way.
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
 * Makes the kit's memory answer one value per read, the last one for every read after them.
 *
 * @param kit - The stand-ins.
 * @param records - What each read resolves, in order.
 */
const answerReads = (kit: ScheduleKit, records: readonly unknown[]): void => {
  let reads = 0
  kit.memory.read = () => {
    reads += 1
    return Promise.resolve(records[Math.min(reads, records.length) - 1])
  }
}

describe('startSchedule with a lease, when a turn is due', () => {
  it('asks for the lease with its name and the lease time', async () => {
    const kit = scheduleKit()
    await start(kit)
    expect(kit.lease.calls[0]).toEqual(['acquire', 'work', TTL])
  })

  it('takes the lease time from its options', async () => {
    const kit = scheduleKit()
    await start(kit, { leaseTtlMs: 5000 })
    expect(kit.lease.calls[0]).toEqual(['acquire', 'work', 5000])
  })

  it('reads again once it holds the lease, and then calls the turn', async () => {
    const kit = scheduleKit()
    await start(kit)
    expect(kit.log).toEqual(['read', 'acquire', 'read', 'turn'])
  })

  it('runs no turn and reports nothing when the lease is refused, and reads again a lease time later', async () => {
    const kit = scheduleKit()
    kit.lease.acquire = () => Promise.resolve(false)
    await start(kit)
    const pendingAfter = kit.clock.pending()
    await kit.clock.run(TTL)
    expect({ pendingAfter, log: kit.log }).toEqual({ pendingAfter: [TTL], log: ['read', 'acquire', 'read', 'acquire'] })
  })

  it('releases without a turn when the second read says none is due, and starts the cycle again', async () => {
    const kit = scheduleKit()
    answerReads(kit, [null, kit.clock.now()])
    await start(kit)
    expect({ log: kit.log, pending: kit.clock.pending() }).toEqual({ log: ['read', 'acquire', 'read', 'release', 'read'], pending: [E] })
  })

  it('reports an acquire that rejects, runs no turn, and reads again a lease time later', async () => {
    const kit = scheduleKit()
    kit.lease.acquire = () => Promise.reject(new RangeError('down'))
    await start(kit)
    expect({ log: kit.log, pending: kit.clock.pending(), failures: kit.failures() }).toEqual({
      log: ['read', 'acquire', 'failure:schedule-lease-acquire'],
      pending: [TTL],
      failures: [
        { type: 'failure', code: 'schedule-lease-acquire', name: 'RangeError', method: null, route: null, path: null, schedule: 'work' },
      ],
    })
  })

  it('reports a first read that rejects, asks for no lease, and reads again a lease time later', async () => {
    const kit = scheduleKit()
    kit.memory.read = () => Promise.reject(new Error('down'))
    await start(kit)
    const pendingAfter = kit.clock.pending()
    await kit.clock.run(TTL)
    expect({ pendingAfter, log: kit.log }).toEqual({
      pendingAfter: [TTL],
      log: ['read', 'failure:schedule-memory-read', 'read', 'failure:schedule-memory-read'],
    })
  })

  it('releases and waits a lease time when the second read rejects', async () => {
    const kit = scheduleKit()
    let reads = 0
    kit.memory.read = () => {
      reads += 1
      return reads === 2 ? Promise.reject(new Error('down')) : Promise.resolve(null)
    }
    await start(kit)
    expect({ log: kit.log, pending: kit.clock.pending() }).toEqual({
      log: ['read', 'acquire', 'read', 'failure:schedule-memory-read', 'release'],
      pending: [TTL],
    })
  })

  it('waits until a turn is due by the record before it asks for the lease', async () => {
    const kit = scheduleKit()
    kit.memory.record = kit.clock.now() - 1000
    await start(kit)
    const before = [...kit.log]
    await kit.clock.run(E - 1000)
    expect({ before, after: kit.log.slice(0, 3) }).toEqual({ before: ['read'], after: ['read', 'acquire', 'read'] })
  })

  it('turns completed on a replica that never holds the lease, once the memory answers a record', async () => {
    const kit = scheduleKit()
    kit.lease.acquire = () => Promise.resolve(false)
    const schedule = await start(kit)
    const before = schedule.completed()
    kit.memory.record = kit.clock.now()
    await kit.clock.run(TTL)
    expect({ before, after: schedule.completed() }).toEqual({ before: false, after: true })
  })
})

describe('startSchedule with a lease, after a turn', () => {
  it('reports a completed turn, then writes, then releases, and then starts the cycle again', async () => {
    const kit = scheduleKit()
    await start(kit)
    kit.runs[0].resolve()
    await flushPromises()
    expect({ log: kit.log, pending: kit.clock.pending() }).toEqual({
      log: ['read', 'acquire', 'read', 'turn', 'turn:completed', 'write', 'release', 'read'],
      pending: [E],
    })
  })

  it('reports a release that rejects, and still reads for the next cycle', async () => {
    const kit = scheduleKit()
    kit.lease.release = () => Promise.reject(new Error('down'))
    await start(kit)
    kit.runs[0].resolve()
    await flushPromises()
    expect(kit.log.slice(5)).toEqual(['write', 'release', 'failure:schedule-lease-release', 'read'])
  })

  it('keeps the start of its own completed turn when a later read finds no record', async () => {
    const kit = scheduleKit()
    kit.memory.write = () => Promise.resolve()
    await start(kit)
    await kit.clock.run(300)
    kit.runs[0].resolve()
    await flushPromises()
    expect(kit.clock.pending()).toEqual([E - 300])
  })

  it('counts the interval from the later of its own completed turn and the record', async () => {
    const kit = scheduleKit()
    kit.memory.write = () => Promise.resolve()
    answerReads(kit, [null, null, kit.clock.now() - 5000])
    await start(kit)
    await kit.clock.run(300)
    kit.runs[0].resolve()
    await flushPromises()
    expect(kit.clock.pending()).toEqual([E - 300])
  })

  it('releases after a failed turn with no retry, and waits the whole interval from the end of that turn', async () => {
    const kit = scheduleKit()
    await start(kit)
    kit.runs[0].reject(new Error('failed'))
    await flushPromises()
    expect({ log: kit.log, pending: kit.clock.pending() }).toEqual({
      log: ['read', 'acquire', 'read', 'turn', 'turn:failed', 'release'],
      pending: [E],
    })
  })

  it('stays completed after a turn that failed and a read that rejected', async () => {
    const kit = scheduleKit()
    kit.memory.record = kit.clock.now() - E
    const schedule = await start(kit)
    kit.runs[0].reject(new Error('failed'))
    kit.memory.read = () => Promise.reject(new Error('down'))
    await kit.clock.run(E)
    expect({ completed: schedule.completed(), last: kit.log[kit.log.length - 1] }).toEqual({
      completed: true,
      last: 'failure:schedule-memory-read',
    })
  })

  it('holds the lease through a retry sequence: renewed during the waits, released once after the write of the turn that completed', async () => {
    const kit = scheduleKit()
    await start(kit, { retry: { attempts: 3, baseMs: 12000, factor: 1, jitter: 0 } })
    kit.runs[0].reject(new Error('failed'))
    await kit.clock.run(12000)
    kit.runs[1].reject(new Error('failed'))
    await kit.clock.run(12000)
    kit.runs[2].resolve()
    await flushPromises()
    expect(kit.log.slice(2)).toEqual([
      'read',
      'turn',
      'turn:failed',
      'renew',
      'turn',
      'turn:failed',
      'renew',
      'turn',
      'turn:completed',
      'write',
      'release',
      'read',
    ])
  })
})

describe('startSchedule with a lease that is lost during a turn', () => {
  it('reports nothing more, writes nothing and releases nothing when the turn then resolves', async () => {
    const kit = scheduleKit()
    kit.lease.renew = () => Promise.resolve(false)
    await start(kit)
    await kit.clock.run(10000)
    kit.runs[0].resolve()
    await flushPromises()
    expect(kit.log).toEqual(['read', 'acquire', 'read', 'turn', 'renew', 'turn:lease-lost'])
  })

  it('reads its memory again a lease time after the turn settled', async () => {
    const kit = scheduleKit()
    kit.lease.renew = () => Promise.resolve(false)
    await start(kit)
    await kit.clock.run(10000)
    await kit.clock.run(5000)
    kit.runs[0].reject(new Error('aborted'))
    await flushPromises()
    const pendingAfter = kit.clock.pending()
    await kit.clock.run(TTL)
    expect({ pendingAfter, last: kit.log.slice(6) }).toEqual({ pendingAfter: [TTL], last: ['read', 'acquire', 'read', 'turn'] })
  })

  it('is stalled from the deadline of a turn that lost its lease and does not settle, with no second event', async () => {
    const kit = scheduleKit()
    kit.lease.renew = () => Promise.resolve(false)
    const schedule = await start(kit, { maxTurnMs: 20000 })
    await kit.clock.run(10000)
    const before = schedule.stalled()
    await kit.clock.run(10000)
    expect({ before, after: schedule.stalled(), turns: kit.turns().map((event) => event.outcome) }).toEqual({
      before: false,
      after: true,
      turns: ['lease-lost'],
    })
  })

  it('reports nothing more when the lease runs out under a turn that timed out and has not settled', async () => {
    const kit = scheduleKit()
    await start(kit, { maxTurnMs: 5000 })
    await kit.clock.run(5000 + TTL)
    kit.runs[0].reject(new Error('aborted'))
    await flushPromises()
    expect({ log: kit.log, pending: kit.clock.pending() }).toEqual({
      log: ['read', 'acquire', 'read', 'turn', 'turn:timed-out'],
      pending: [TTL],
    })
  })
})

describe('startSchedule with a lease, when a turn times out with a retry left', () => {
  const retry = { attempts: 2, baseMs: 15000, factor: 1, jitter: 0 }

  it('asks for the lease again when the turn settles, and ends the sequence without a wait or an event when it is refused', async () => {
    const kit = scheduleKit()
    await start(kit, { maxTurnMs: 5000, retry })
    await kit.clock.run(5000)
    kit.lease.acquire = () => Promise.resolve(false)
    await kit.clock.run(200)
    kit.runs[0].reject(new Error('aborted'))
    await flushPromises()
    const pendingAfter = kit.clock.pending()
    await kit.clock.run(TTL - 1)
    expect({ pendingAfter, log: kit.log }).toEqual({
      pendingAfter: [TTL],
      log: ['read', 'acquire', 'read', 'turn', 'turn:timed-out', 'acquire'],
    })
  })

  it('releases after a turn that timed out with no attempt left, once it has settled', async () => {
    const kit = scheduleKit()
    await start(kit, { maxTurnMs: 5000 })
    await kit.clock.run(5200)
    const before = [...kit.log]
    kit.runs[0].reject(new Error('aborted'))
    await flushPromises()
    expect({ before, after: kit.log.slice(before.length), pending: kit.clock.pending() }).toEqual({
      before: ['read', 'acquire', 'read', 'turn', 'turn:timed-out'],
      after: ['release'],
      pending: [E],
    })
  })
})

describe('startSchedule with a lease, closed', () => {
  it('reports a turn that then resolves, writes, releases, and only then resolves its close', async () => {
    const kit = scheduleKit()
    const schedule = await start(kit)
    const closing = schedule.close().then(() => void kit.log.push('closed'))
    kit.runs[0].resolve()
    await closing
    expect(kit.log.slice(3)).toEqual(['turn', 'turn:completed', 'write', 'release', 'closed'])
  })

  it('reports a turn that then rejects as stopped, releases, and only then resolves its close', async () => {
    const kit = scheduleKit()
    const schedule = await start(kit)
    const closing = schedule.close().then(() => void kit.log.push('closed'))
    kit.runs[0].reject(new Error('aborted'))
    await closing
    expect(kit.log.slice(3)).toEqual(['turn', 'turn:stopped', 'release', 'closed'])
  })

  it('renews no more once it is closed, while the turn unwinds', async () => {
    const kit = scheduleKit()
    const schedule = await start(kit)
    void schedule.close()
    await kit.clock.run(TTL)
    expect(kit.log).toEqual(['read', 'acquire', 'read', 'turn'])
  })

  it('makes no call to the lease when it is closed while it waits for a turn to be due', async () => {
    const kit = scheduleKit()
    kit.memory.record = kit.clock.now()
    const schedule = await start(kit)
    await schedule.close()
    expect({ log: kit.log, pending: kit.clock.pending() }).toEqual({ log: ['read'], pending: [] })
  })

  it('releases the lease it holds when it is closed during the second read', async () => {
    const kit = scheduleKit()
    let reads = 0
    kit.memory.read = () => {
      reads += 1
      return reads === 2 ? new Promise(() => undefined) : Promise.resolve(null)
    }
    const schedule = await start(kit)
    await schedule.close()
    expect({ log: kit.log, pending: kit.clock.pending() }).toEqual({ log: ['read', 'acquire', 'read', 'release'], pending: [] })
  })

  it('releases the lease it holds when it is closed during the wait of a retry', async () => {
    const kit = scheduleKit()
    const schedule = await start(kit, { retry: { attempts: 2, baseMs: 15000, jitter: 0 } })
    kit.runs[0].reject(new Error('failed'))
    await flushPromises()
    await schedule.close()
    expect({ log: kit.log.slice(4), pending: kit.clock.pending() }).toEqual({ log: ['turn:failed', 'release'], pending: [] })
  })

  it('does not release when it is closed after a turn was given up at its deadline and has not settled', async () => {
    const kit = scheduleKit()
    const schedule = await start(kit, { maxTurnMs: 5000 })
    await kit.clock.run(5000)
    await schedule.close()
    expect({ log: kit.log, pending: kit.clock.pending() }).toEqual({
      log: ['read', 'acquire', 'read', 'turn', 'turn:timed-out'],
      pending: [],
    })
  })
})

describe('startSchedule with a lease and a record too far ahead', () => {
  it('runs no turn for an interval from the first read of the value, then calls the turn, and reports the record once', async () => {
    const kit = scheduleKit()
    kit.memory.record = kit.clock.now() + 10 * E
    await start(kit)
    await kit.clock.run(E - 1)
    const before = [...kit.log]
    await kit.clock.run(1)
    expect({ before, after: kit.log.slice(before.length) }).toEqual({
      before: ['read', 'failure:schedule-memory-ahead'],
      after: ['acquire', 'read', 'turn'],
    })
  })

  it('counts a record too far ahead as now when it first reads it, so the schedule is completed', async () => {
    const kit = scheduleKit()
    kit.memory.record = kit.clock.now() + 10 * E
    const schedule = await start(kit)
    expect(schedule.completed()).toBe(true)
  })

  it('writes over the record it overruled', async () => {
    const kit = scheduleKit()
    const ahead = kit.clock.now() + 10 * E
    kit.memory.record = ahead
    await start(kit)
    await kit.clock.run(E)
    kit.runs[0].resolve()
    await flushPromises()
    expect(kit.memory.writes).toEqual([['work', kit.clock.now(), ahead]])
  })

  it('runs no turn while the value changes at every read, and reports each value once', async () => {
    const kit = scheduleKit()
    let reads = 0
    kit.memory.read = () => {
      reads += 1
      return Promise.resolve(kit.clock.now() + 10 * E + reads)
    }
    await start(kit)
    await kit.clock.run(3 * E)
    expect({
      turns: kit.runs.length,
      reads,
      reported: kit.log.filter((entry) => entry === 'failure:schedule-memory-ahead').length,
    }).toEqual({ turns: 0, reads: 7, reported: 7 })
  })
})
