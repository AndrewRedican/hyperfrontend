import type { ResolvedRetryPolicy, RetryPolicy } from './retry'
import { describe, expect, it } from '@hyperfrontend/testing'
import { resolveRetryPolicy, retryDelayMs, retryPolicyProblems } from './retry'

const HEAD = 'Invalid resolveRetryPolicy options:'
const ATTEMPTS = '"attempts" must be an integer between 1 and 100.'
const BASE = '"baseMs" must be an integer between 1 and 86400000.'
const FACTOR = '"factor" must be a number between 1 and 10.'
const CAP = '"capMs" must be an integer between "baseMs" and 86400000.'
const JITTER = '"jitter" must be a number between 0 and 1.'
const NOT_A_POLICY = 'The policy must be an object.'

/**
 * Resolves a policy that differs from a valid minimum in the fields given, typed loosely so a spec can pass what the compiler refuses.
 *
 * @param fields - The fields to set or replace.
 * @returns What the resolver returned.
 */
const resolve = (fields: Record<string, unknown> = {}): ResolvedRetryPolicy => resolveRetryPolicy({ attempts: 3, ...fields } as RetryPolicy)

/**
 * Lists the lines of the error the resolver throws for a value.
 *
 * @param policy - The value offered as a policy.
 * @returns The lines of the thrown error's message, or an empty list when nothing was thrown.
 */
const thrownLines = (policy: unknown): string[] => {
  try {
    resolveRetryPolicy(policy as RetryPolicy)
  } catch (error) {
    return (error as Error).message.split(/\r?\n/)
  }
  return []
}

/**
 * Builds a resolved policy without jitter, so a wait is exact unless a spec sets the jitter.
 *
 * @param fields - The fields to set or replace.
 * @returns The resolved policy.
 */
const exact = (fields: Record<string, unknown> = {}): ResolvedRetryPolicy =>
  resolve({ attempts: 10, baseMs: 1000, factor: 2, capMs: 60000, jitter: 0, ...fields })

describe('resolveRetryPolicy', () => {
  describe('defaults', () => {
    it('fills every field a policy omits', () => {
      expect(resolveRetryPolicy({ attempts: 5 })).toEqual({ attempts: 5, baseMs: 1000, factor: 2, capMs: 300000, jitter: 0.5 })
    })

    it('keeps every field a policy sets', () => {
      const given = { attempts: 8, baseMs: 5000, factor: 3, capMs: 3600000, jitter: 0.25 }
      expect(resolveRetryPolicy(given)).toEqual(given)
    })

    it('returns a frozen policy', () => {
      expect(Object.isFrozen(resolve())).toBe(true)
    })

    it('returns a new object and leaves the one it was given as it was', () => {
      const given = { attempts: 2 }
      expect({ same: resolveRetryPolicy(given) === (given as unknown), given }).toEqual({ same: false, given: { attempts: 2 } })
    })

    it('raises an omitted cap to a first wait above 300000', () => {
      expect(resolve({ baseMs: 600000 }).capMs).toBe(600000)
    })

    it('leaves an omitted cap at 300000 for a first wait of exactly that', () => {
      expect(resolve({ baseMs: 300000 }).capMs).toBe(300000)
    })

    it('leaves an omitted cap at 300000 for a first wait below it', () => {
      expect(resolve({ baseMs: 299999 }).capMs).toBe(300000)
    })
  })

  describe('bounds', () => {
    it.each([
      ['attempts', 1],
      ['attempts', 100],
      ['baseMs', 1],
      ['baseMs', 86400000],
      ['factor', 1],
      ['factor', 1.5],
      ['factor', 10],
      ['capMs', 1000],
      ['capMs', 86400000],
      ['jitter', 0],
      ['jitter', 1],
    ])('accepts %s of %s', (field, value) => {
      expect(resolve({ [field]: value })[field as keyof ResolvedRetryPolicy]).toBe(value)
    })

    it('accepts a cap equal to the first wait', () => {
      expect(resolve({ baseMs: 5000, capMs: 5000 }).capMs).toBe(5000)
    })

    it.each([
      ['0', 0],
      ['101', 101],
      ['1.5', 1.5],
      ['NaN', Number.NaN],
      ['a numeric string', '3'],
      ['null', null],
      ['undefined', undefined],
    ])('refuses attempts of %s', (_label, attempts) => {
      expect(thrownLines({ attempts })).toEqual([HEAD, `  - ${ATTEMPTS}`])
    })

    it.each([
      ['0', 0],
      ['86400001', 86400001],
      ['1.5', 1.5],
      ['NaN', Number.NaN],
      ['a numeric string', '1000'],
      ['null', null],
    ])('refuses baseMs of %s', (_label, baseMs) => {
      expect(thrownLines({ attempts: 3, baseMs })).toEqual([HEAD, `  - ${BASE}`])
    })

    it.each([
      ['0.99', 0.99],
      ['10.01', 10.01],
      ['NaN', Number.NaN],
      ['Infinity', Number.POSITIVE_INFINITY],
      ['a numeric string', '2'],
      ['null', null],
    ])('refuses factor of %s', (_label, factor) => {
      expect(thrownLines({ attempts: 3, factor })).toEqual([HEAD, `  - ${FACTOR}`])
    })

    it.each([
      ['one below the first wait', 999],
      ['86400001', 86400001],
      ['1000.5', 1000.5],
      ['NaN', Number.NaN],
      ['a numeric string', '60000'],
      ['null', null],
    ])('refuses capMs of %s', (_label, capMs) => {
      expect(thrownLines({ attempts: 3, capMs })).toEqual([HEAD, `  - ${CAP}`])
    })

    it.each([
      ['-0.01', -0.01],
      ['1.01', 1.01],
      ['NaN', Number.NaN],
      ['a numeric string', '0.5'],
      ['null', null],
    ])('refuses jitter of %s', (_label, jitter) => {
      expect(thrownLines({ attempts: 3, jitter })).toEqual([HEAD, `  - ${JITTER}`])
    })
  })

  describe('problems', () => {
    it('names every problem at once, in the order of the fields', () => {
      expect(thrownLines({ attempts: 0, baseMs: 0, factor: 0, capMs: 0, jitter: 2 })).toEqual([
        HEAD,
        `  - ${ATTEMPTS}`,
        `  - ${BASE}`,
        `  - ${FACTOR}`,
        `  - ${CAP}`,
        `  - ${JITTER}`,
      ])
    })

    it('throws a TypeError', () => {
      expect(() => resolve({ attempts: 0 })).toThrow(TypeError)
    })

    it('blames only the first wait when it is out of range and the cap is omitted', () => {
      expect(thrownLines({ attempts: 3, baseMs: 86400001 })).toEqual([HEAD, `  - ${BASE}`])
    })

    it('judges a cap by its own range alone when the first wait is out of range', () => {
      expect(thrownLines({ attempts: 3, baseMs: 0, capMs: 1 })).toEqual([HEAD, `  - ${BASE}`])
    })

    it('keeps an offending value out of the message', () => {
      expect(thrownLines({ attempts: 'marker-7f3a9c' }).join(' ')).not.toContain('marker-7f3a9c')
    })

    it.each([
      ['null', null],
      ['undefined', undefined],
      ['a number', 5],
      ['a string', 'three times'],
      ['an array', [3]],
    ])('refuses %s in place of a policy', (_label, policy) => {
      expect(thrownLines(policy)).toEqual([HEAD, `  - ${NOT_A_POLICY}`])
    })

    it('refuses a member that is no field by its name, after the problems of the fields', () => {
      expect(thrownLines({ attempts: 0, baseMS: 500 })).toEqual([HEAD, `  - ${ATTEMPTS}`, '  - "baseMS" is not an option.'])
    })
  })
})

describe('retryPolicyProblems', () => {
  it('lists nothing for a policy that resolves', () => {
    expect(retryPolicyProblems({ attempts: 3, baseMs: 5000, factor: 1, capMs: 5000, jitter: 0 })).toEqual([])
  })

  it('lists the sentences of the error without its first line or its indent', () => {
    expect(retryPolicyProblems({ attempts: 0, jitter: 2 })).toEqual([ATTEMPTS, JITTER])
  })

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a function', () => ({ attempts: 3 })],
  ])('answers one sentence for %s', (_label, policy) => {
    expect(retryPolicyProblems(policy)).toEqual([NOT_A_POLICY])
  })

  it('answers one sentence for an array', () => {
    expect(retryPolicyProblems([3])).toEqual([NOT_A_POLICY])
  })

  it('lists a member that is no field by its name', () => {
    expect(retryPolicyProblems({ attempts: 3, attempt: 5 })).toEqual(['"attempt" is not an option.'])
  })
})

describe('retryDelayMs', () => {
  it.each([
    [1, 1000],
    [2, 2000],
    [3, 4000],
    [6, 32000],
    [7, 60000],
    [50, 60000],
  ])('waits after attempt %s for %s ms', (attempt, wait) => {
    expect(retryDelayMs(exact(), attempt, () => 0)).toBe(wait)
  })

  it('stops at the cap when the product overflows to infinity', () => {
    expect(retryDelayMs(exact({ factor: 10, capMs: 86400000 }), 1000, () => 0)).toBe(86400000)
  })

  it('repeats the first wait at a factor of 1', () => {
    expect(retryDelayMs(exact({ factor: 1 }), 9, () => 0)).toBe(1000)
  })

  it.each([
    ['0', 0],
    ['-1', -1],
    ['1.5', 1.5],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['a numeric string', '4'],
  ])('counts an attempt of %s as the first', (_label, attempt) => {
    expect(retryDelayMs(exact(), attempt as number, () => 0)).toBe(1000)
  })

  it.each([
    [0, 0.5, 1000],
    [0.5, 0, 1000],
    [0.5, 0.5, 750],
    [0.5, 0.99, 505],
    [1, 0.5, 500],
    [1, 0.25, 750],
  ])('with jitter %s and a draw of %s waits %s ms', (jitter, drawn, wait) => {
    expect(retryDelayMs(exact({ jitter }), 1, () => drawn)).toBe(wait)
  })

  it.each([
    ['1', 1],
    ['-1', -1],
    ['2', 2],
    ['NaN', Number.NaN],
    ['a numeric string', '0.5'],
    ['nothing', undefined],
  ])('counts a draw of %s as 0', (_label, drawn) => {
    expect(retryDelayMs(exact({ jitter: 1 }), 1, () => drawn as number)).toBe(1000)
  })

  it('never waits less than one millisecond', () => {
    expect(retryDelayMs(exact({ baseMs: 1, capMs: 1, jitter: 1 }), 1, () => 0.999)).toBe(1)
  })

  it('reads the random source once', () => {
    let calls = 0
    retryDelayMs(exact({ jitter: 0.5 }), 3, () => {
      calls += 1
      return 0.5
    })
    expect(calls).toBe(1)
  })

  it('reads the random source even when the policy has no jitter', () => {
    let calls = 0
    retryDelayMs(exact(), 1, () => {
      calls += 1
      return 0.5
    })
    expect(calls).toBe(1)
  })

  it('answers a whole number from 1 to the cap for every attempt and draw tried', () => {
    const policy = resolve({ attempts: 100, baseMs: 7, factor: 1.7, capMs: 4321, jitter: 0.9 })
    const draws = [0, 0.001, 0.33, 0.5, 0.75, 0.999999, 1, -3, Number.NaN]
    const attempts = [Number.NaN, -1, 0, 0.5, 1, 2, 3, 10, 50, 100, 2000, Number.MAX_SAFE_INTEGER]
    const waits = attempts.flatMap((attempt) => draws.map((drawn) => retryDelayMs(policy, attempt, () => drawn)))
    expect(waits.filter((wait) => !Number.isInteger(wait) || wait < 1 || wait > 4321)).toEqual([])
  })
})
