import { describe, expect, it } from '@hyperfrontend/testing'
import { checkOptions, integerProblems, isIntegerBetween, refuseOptions, unknownOptionProblems } from './option-checks'

/**
 * Catches what a construction check throws.
 *
 * @param check - Runs the check.
 * @returns The thrown value, or `undefined` when nothing was thrown.
 */
const thrownBy = (check: () => void): unknown => {
  try {
    check()
    return undefined
  } catch (error) {
    return error
  }
}

describe('refuseOptions', () => {
  it('returns when there is no problem', () => {
    expect(thrownBy(() => refuseOptions('createSessions', []))).toBeUndefined()
  })

  it('returns when every entry is a check that found nothing', () => {
    expect(thrownBy(() => refuseOptions('memoryKeyValueStore', [null, null]))).toBeUndefined()
  })

  it('skips the checks that found nothing and keeps the order of the rest', () => {
    expect(
      (thrownBy(() => refuseOptions('memoryKeyValueStore', [null, '"maxEntries" first.', null, '"now" second.'])) as Error).message
    ).toBe('Invalid memoryKeyValueStore options:\n  - "maxEntries" first.\n  - "now" second.')
  })

  it('throws a TypeError', () => {
    expect(thrownBy(() => refuseOptions('createSessions', ['"name" must be a name.']))).toBeInstanceOf(TypeError)
  })

  it('names the function on the first line and writes one indented line per problem, in order', () => {
    const problems = ['"idleMs" must be an integer between 60000 and "absoluteMs".', '"store.compareAndSet" must be a function.']
    expect((thrownBy(() => refuseOptions('createSessions', problems)) as Error).message).toBe(
      'Invalid createSessions options:\n  - "idleMs" must be an integer between 60000 and "absoluteMs".\n  - "store.compareAndSet" must be a function.'
    )
  })
})

describe('checkOptions', () => {
  it('hands an object to the check and returns when it lists nothing', () => {
    const seen: unknown[] = []
    const options = { realm: 'reports' }
    checkOptions('serviceKey', options, ['realm'], (given) => (seen.push(given), []))
    expect(seen).toEqual([options])
  })

  it('passes over a member the check found inside its rule', () => {
    const check = (): (string | null)[] => [null, '"maxEntries" must be an integer between 1 and 10000000.', null]
    expect(
      (thrownBy(() => checkOptions('memoryKeyValueStore', { maxEntries: 0, maxEntry: 5 }, ['maxEntries'], check)) as Error).message
    ).toBe(
      'Invalid memoryKeyValueStore options:\n  - "maxEntries" must be an integer between 1 and 10000000.\n  - "maxEntry" is not an option.'
    )
  })

  it('returns when every member is inside its rule', () => {
    expect(thrownBy(() => checkOptions('memoryKeyValueStore', { maxEntries: 1 }, ['maxEntries'], () => [null]))).toBeUndefined()
  })

  it('throws every problem the check lists, in order', () => {
    expect((thrownBy(() => checkOptions('serviceKey', {}, [], () => ['"keys" first.', '"realm" second.'])) as Error).message).toBe(
      'Invalid serviceKey options:\n  - "keys" first.\n  - "realm" second.'
    )
  })

  it('refuses a member that is no option, by its name', () => {
    expect((thrownBy(() => checkOptions('serviceKey', { realm: 'reports', Realm: 'reports' }, ['realm'], () => [])) as Error).message).toBe(
      'Invalid serviceKey options:\n  - "Realm" is not an option.'
    )
  })

  it('refuses a member that is no option when it is set to undefined', () => {
    expect((thrownBy(() => checkOptions('serviceKey', { realm: 'reports', Realm: undefined }, ['realm'], () => [])) as Error).message).toBe(
      'Invalid serviceKey options:\n  - "Realm" is not an option.'
    )
  })

  it('lists the members that are no option after the problems of the check', () => {
    const failure = thrownBy(() => checkOptions('serviceKey', { Realm: 'reports', keyz: {} }, ['realm'], () => ['"realm" first.'])) as Error
    expect(failure.message).toBe(
      'Invalid serviceKey options:\n  - "realm" first.\n  - "Realm" is not an option.\n  - "keyz" is not an option.'
    )
  })

  for (const [title, value] of [
    ['undefined', undefined],
    ['null', null],
    ['a string', 'marker-value-given'],
    ['an array', ['marker-value-given']],
  ] as const) {
    it(`refuses ${title} with the single line that asks for an object, without running the check`, () => {
      const failure = thrownBy(() => checkOptions('serviceKey', value, [], () => ['"never" listed.'])) as Error
      expect(failure.message).toBe('Invalid serviceKey options:\n  - "options" must be an object.')
    })
  }

  it('echoes no value that was given', () => {
    const failure = thrownBy(() =>
      checkOptions('ambientOrigin', { origins: ['marker-value-given'], Origins: 'marker-value-given' }, ['origins'], () => [
        '"origins[0]" must be a serialised origin.',
      ])
    )
    expect((failure as Error).message).toBe(
      'Invalid ambientOrigin options:\n  - "origins[0]" must be a serialised origin.\n  - "Origins" is not an option.'
    )
  })
})

describe('unknownOptionProblems', () => {
  it('lists nothing for an object of known names only', () => {
    expect(unknownOptionProblems({ keys: {}, realm: 'reports' }, ['keys', 'realm'])).toEqual([])
  })

  it('lists nothing for a known name set to undefined', () => {
    expect(unknownOptionProblems({ realm: undefined }, ['keys', 'realm'])).toEqual([])
  })

  it('names each unknown member, in the order the object lists them', () => {
    expect(unknownOptionProblems({ samesite: 'strict', keys: {}, absoluteMS: 1 }, ['keys'])).toEqual([
      '"samesite" is not an option.',
      '"absoluteMS" is not an option.',
    ])
  })

  it('lists an unknown member that is set to undefined', () => {
    expect(unknownOptionProblems({ Store: undefined }, ['store'])).toEqual(['"Store" is not an option.'])
  })

  it('names a member of a nested object by its path', () => {
    expect(unknownOptionProblems({ coolDownMs: 1000 }, ['cooldownMs'], 'keySets')).toEqual(['"keySets.coolDownMs" is not an option.'])
  })

  it.each([
    ['holds a space', 'marker value given'],
    ['starts with a digit', '7marker'],
    ['is empty', ''],
    ['has 65 characters', 'm'.repeat(65)],
  ])('never quotes a name that %s', (_title, name) => {
    expect(unknownOptionProblems({ [name]: true }, [])).toEqual(['an option with a name that is no identifier is not an option.'])
  })

  it('quotes a name of 64 characters', () => {
    expect(unknownOptionProblems({ ['m'.repeat(64)]: true }, [])).toEqual([`"${'m'.repeat(64)}" is not an option.`])
  })

  it('says which object holds a name it does not quote', () => {
    expect(unknownOptionProblems({ 'marker value given': true }, [], 'paths')).toEqual([
      'an option of "paths" with a name that is no identifier is not an option.',
    ])
  })

  it('names eight unknown members and no ninth line', () => {
    const given = Object.fromEntries(Array.from({ length: 8 }, (_, index) => [`extra${index}`, index]))
    expect(unknownOptionProblems(given, [])).toEqual(Array.from({ length: 8 }, (_, index) => `"extra${index}" is not an option.`))
  })

  it('names the first eight unknown members and counts the rest', () => {
    const given = Object.fromEntries(Array.from({ length: 11 }, (_, index) => [`extra${index}`, index]))
    expect(unknownOptionProblems(given, []).slice(8)).toEqual(['and 3 more.'])
  })

  it('says which object holds the members it counts', () => {
    const given = Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`extra${index}`, index]))
    expect(unknownOptionProblems(given, [], 'documents').at(-1)).toBe('and 1 more of "documents".')
  })

  it('echoes no value that was given', () => {
    expect(unknownOptionProblems({ clientsecret: 'marker-value-given' }, []).join('\n')).not.toContain('marker-value-given')
  })

  it('ignores a member the object inherits', () => {
    expect(unknownOptionProblems(Object.create({ inherited: true }) as Record<string, unknown>, [])).toEqual([])
  })
})

describe('isIntegerBetween', () => {
  for (const [value, expected] of [
    [60000, true],
    [3600000, true],
    [59999, false],
    [3600001, false],
    [60000.5, false],
    ['60000', false],
    [Number.NaN, false],
    [undefined, false],
  ] as const) {
    it(`answers ${expected} for ${typeof value === 'string' ? 'a string of digits' : String(value)} between 60000 and 3600000`, () => {
      expect(isIntegerBetween(value, 60000, 3600000)).toBe(expected)
    })
  }
})

describe('integerProblems', () => {
  it('lists nothing for a number at the lowest bound', () => {
    expect(integerProblems('clockSkewMs', 0, 0, 300000)).toEqual([])
  })

  it('lists nothing for a number at the highest bound', () => {
    expect(integerProblems('clockSkewMs', 300000, 0, 300000)).toEqual([])
  })

  it('names the option and both bounds for a number above the range', () => {
    expect(integerProblems('keySets.cooldownMs', 3600001, 1000, 3600000)).toEqual([
      '"keySets.cooldownMs" must be an integer between 1000 and 3600000.',
    ])
  })

  it('refuses a number below the range', () => {
    expect(integerProblems('clockSkewMs', -1, 0, 300000)).toHaveLength(1)
  })
})
