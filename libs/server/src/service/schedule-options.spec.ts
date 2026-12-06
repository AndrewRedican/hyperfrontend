import type { ScheduleOptions } from './schedule-options'
import { describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { scheduleKit } from './__test-utils__/schedule-kit'
import { systemClock } from './clock'
import { startSchedule } from './schedule'
import { ENDED_CALL_MS, resolveScheduleDeps, resolveScheduleOptions, RUNNING_CALL_MS } from './schedule-options'

const NAME_LINE = '  - "name" must be 1 to 64 characters of letters, digits, ".", "_", ":" or "-", starting with a letter or digit.'
const EVERY_LINE = '  - "everyMs" must be an integer between 1 and 31622400000.'
const MAX_TURN_LINE = '  - "maxTurnMs" must be an integer between 1 and 2147483647.'
const MEMORY_LINE = '  - "memory" must have the functions "read" and "write".'
const LEASE_LINE = '  - "lease" must have the functions "acquire", "renew" and "release".'
const LEASE_TTL_LINE = '  - "leaseTtlMs" must be an integer between 3000 and 2147483647.'

const memory = { read: async (): Promise<null> => null, write: async (): Promise<void> => undefined }
const lease = {
  acquire: async (): Promise<boolean> => true,
  renew: async (): Promise<boolean> => true,
  release: async (): Promise<void> => undefined,
}

/**
 * Checks options that differ from a sound schedule, as a caller no compiler has seen would write them.
 *
 * @param options - The options that differ, of any type.
 * @returns The lines of the error's message after the first, or the name of whatever else was thrown, or `null` when nothing was.
 */
const problems = (options: Record<string, unknown>): readonly string[] | string | null => {
  try {
    resolveScheduleOptions({ name: 'work', everyMs: 60000, turn: () => undefined, ...options } as ScheduleOptions)
    return null
  } catch (error) {
    const [first, ...lines] = (error as Error).message.split(/\r?\n/)
    return error instanceof TypeError && first === 'Invalid schedule options:' ? lines : `${(error as Error).name}: ${first}`
  }
}

describe('resolveScheduleOptions', () => {
  it.each([
    ['empty', ''],
    ['of 65 characters', 'a'.repeat(65)],
    ['with a space', 'nightly backup'],
    ['with a leading dot', '.work'],
    ['that is no string', 7],
    ['that ends with a line break', 'work\n'],
  ])('refuses a name %s', (_title, name) => {
    expect(problems({ name })).toEqual([NAME_LINE])
  })

  it.each(['a', 'A0._:-z', 'a'.repeat(64)])('takes the name %s', (name) => {
    expect(problems({ name })).toBeNull()
  })

  it.each([0, -1, 1.5, Number.NaN, 31622400001, '60000', undefined])('refuses an interval of %s', (everyMs) => {
    expect(problems({ everyMs })).toEqual([EVERY_LINE])
  })

  it.each([1, 31622400000])('takes an interval of %s', (everyMs) => {
    expect(problems({ everyMs })).toBeNull()
  })

  it.each([
    ['undefined', undefined],
    ['a promise', Promise.resolve()],
    ['a string', 'collect'],
  ])('refuses a turn that is %s', (_title, turn) => {
    expect(problems({ turn })).toEqual(['  - "turn" must be a function.'])
  })

  it.each([0, 1.5, 2147483648, '1000', null])('refuses a deadline of %s', (maxTurnMs) => {
    expect(problems({ maxTurnMs })).toEqual([MAX_TURN_LINE])
  })

  it.each([1, 2147483647])('takes a deadline of %s', (maxTurnMs) => {
    expect(problems({ maxTurnMs })).toBeNull()
  })

  it.each([
    ['without a read', { write: memory.write }],
    ['without a write', { read: memory.read }],
    ['whose read is no function', { ...memory, read: 'now' }],
    ['that is null', null],
    ['that is a string', 'memory'],
  ])('refuses a memory %s', (_title, given) => {
    expect(problems({ memory: given })).toEqual([MEMORY_LINE])
  })

  it('takes a memory that is a function with the two members', () => {
    expect(problems({ memory: Object.assign(() => undefined, memory) })).toBeNull()
  })

  it.each([
    ['without an acquire', { renew: lease.renew, release: lease.release }],
    ['without a renew', { acquire: lease.acquire, release: lease.release }],
    ['without a release', { acquire: lease.acquire, renew: lease.renew }],
    ['that is null', null],
  ])('refuses a lease %s', (_title, given) => {
    expect(problems({ lease: given, memory, maxTurnMs: 1000 })).toEqual([LEASE_LINE])
  })

  it('refuses a lease without a deadline', () => {
    expect(problems({ lease, memory })).toEqual(['  - "lease" requires "maxTurnMs".'])
  })

  it('refuses a lease without a memory', () => {
    expect(problems({ lease, maxTurnMs: 1000 })).toEqual(['  - "lease" requires "memory".'])
  })

  it('refuses a lease without either, with one line for each', () => {
    expect(problems({ lease })).toEqual(['  - "lease" requires "maxTurnMs".', '  - "lease" requires "memory".'])
  })

  it.each([2999, 2147483648, 3000.5, '30000', null])('refuses a lease time of %s', (leaseTtlMs) => {
    expect(problems({ lease, memory, maxTurnMs: 1000, leaseTtlMs })).toEqual([LEASE_TTL_LINE])
  })

  it.each([3000, 2147483647])('takes a lease time of %s', (leaseTtlMs) => {
    expect(problems({ lease, memory, maxTurnMs: 1000, leaseTtlMs })).toBeNull()
  })

  it('refuses a lease time without a lease', () => {
    expect(problems({ leaseTtlMs: 30000 })).toEqual(['  - "leaseTtlMs" is only allowed with "lease".'])
  })

  it('refuses a lease time that is out of bounds and has no lease with a line for each', () => {
    expect(problems({ leaseTtlMs: 2999 })).toEqual([LEASE_TTL_LINE, '  - "leaseTtlMs" is only allowed with "lease".'])
  })

  it('names each problem of a retry policy on a line of its own, behind the word retry', () => {
    expect(problems({ retry: { attempts: 0, jitter: 2 } })).toEqual([
      '  - retry: "attempts" must be an integer between 1 and 100.',
      '  - retry: "jitter" must be a number between 0 and 1.',
    ])
  })

  it('refuses a retry that is no policy at all', () => {
    expect(problems({ retry: null })).toEqual(['  - retry: The policy must be an object.'])
  })

  it('names every problem in one error, in the order of the options', () => {
    expect(
      problems({ name: '', everyMs: 0, turn: null, maxTurnMs: 0, memory: {}, lease: {}, leaseTtlMs: 1, retry: { attempts: 0 } })
    ).toEqual([
      NAME_LINE,
      EVERY_LINE,
      '  - "turn" must be a function.',
      MAX_TURN_LINE,
      MEMORY_LINE,
      LEASE_LINE,
      LEASE_TTL_LINE,
      '  - retry: "attempts" must be an integer between 1 and 100.',
    ])
  })

  it('refuses a member that is no option by its name, after the problems of the options', () => {
    expect(problems({ everyMs: 0, maxTurnMS: 60000 })).toEqual([EVERY_LINE, '  - "maxTurnMS" is not an option.'])
  })

  it('refuses a member that is no field of the retry policy on a line of the policy', () => {
    expect(problems({ retry: { attempts: 3, baseMS: 500 } })).toEqual(['  - retry: "baseMS" is not an option.'])
  })

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['an array', []],
    ['a function', () => undefined],
  ])('refuses options given as %s', (_title, options) => {
    expect(() => resolveScheduleOptions(options as unknown as ScheduleOptions)).toThrow(
      new TypeError('Invalid schedule options:\n  - "options" must be an object.')
    )
  })

  it('puts no offending value in its error', () => {
    expect(problems({ name: 'marker in the name', everyMs: 'marker-interval' })).toEqual([NAME_LINE, EVERY_LINE])
  })

  it('fills in the lease time and leaves what was omitted undefined', () => {
    const turn = (): void => undefined
    expect(resolveScheduleOptions({ name: 'work', everyMs: 60000, turn })).toEqual({
      name: 'work',
      everyMs: 60000,
      turn,
      maxTurnMs: undefined,
      memory: undefined,
      lease: undefined,
      leaseTtlMs: 30000,
      retry: undefined,
    })
  })

  it('keeps what was given and fills in every field of the retry policy', () => {
    const turn = (): void => undefined
    expect(
      resolveScheduleOptions({
        name: 'work',
        everyMs: 60000,
        turn,
        maxTurnMs: 1000,
        memory,
        lease,
        leaseTtlMs: 5000,
        retry: { attempts: 3 },
      })
    ).toEqual({
      name: 'work',
      everyMs: 60000,
      turn,
      maxTurnMs: 1000,
      memory,
      lease,
      leaseTtlMs: 5000,
      retry: { attempts: 3, baseMs: 1000, factor: 2, capMs: 300000, jitter: 0.5 },
    })
  })

  it('returns a frozen plan', () => {
    expect(Object.isFrozen(resolveScheduleOptions({ name: 'work', everyMs: 60000, turn: () => undefined }))).toBe(true)
  })
})

describe('startSchedule and its options', () => {
  it('throws the error of the options check, before any timer is set', () => {
    const kit = scheduleKit()
    const thrown = ((): unknown => {
      try {
        return startSchedule({ name: '', everyMs: 0, turn: kit.turn }, kit.deps)
      } catch (error) {
        return error
      }
    })()
    expect({ type: thrown instanceof TypeError, message: (thrown as Error).message, pending: kit.clock.pending() }).toEqual({
      type: true,
      message: ['Invalid schedule options:', NAME_LINE, EVERY_LINE].join('\n'),
      pending: [],
    })
  })

  it('runs with the values it was given, although the object is changed after the call', async () => {
    const kit = scheduleKit()
    const called: string[] = []
    const options = { name: 'work', everyMs: 60000, turn: (): void => void called.push('given') }
    startSchedule(options, kit.deps)
    Object.assign(options, { name: 'changed', everyMs: 1, turn: (): void => void called.push('changed') })
    await kit.clock.run(0)
    await flushPromises()
    expect({ called, schedule: kit.turns()[0].schedule, pending: kit.clock.pending() }).toEqual({
      called: ['given'],
      schedule: 'work',
      pending: [60000],
    })
  })
})

describe('resolveScheduleDeps', () => {
  it('defaults to the system clock, the wall clock, the platform random source, no sink and no signal', () => {
    const { report, signal, clock, now, random } = resolveScheduleDeps(undefined)
    expect({ report, signal, clock, now: typeof now(), random: random() >= 0 && random() < 1 }).toEqual({
      report: undefined,
      signal: undefined,
      clock: systemClock,
      now: 'number',
      random: true,
    })
  })

  it('reads wall time through its default', () => {
    const before = Date.now()
    const read = resolveScheduleDeps({}).now()
    expect(read >= before && read <= Date.now()).toBe(true)
  })

  it('keeps every boundary it was given', () => {
    const kit = scheduleKit()
    const signal = new AbortController().signal
    expect(resolveScheduleDeps({ ...kit.deps, signal })).toEqual({ ...kit.deps, signal })
  })

  it('returns frozen boundaries', () => {
    expect(Object.isFrozen(resolveScheduleDeps(undefined))).toBe(true)
  })
})

describe('the bounds of a schedule', () => {
  it('are ten seconds for a call while the schedule runs and two once it has ended', () => {
    expect([RUNNING_CALL_MS, ENDED_CALL_MS]).toEqual([10000, 2000])
  })
})
