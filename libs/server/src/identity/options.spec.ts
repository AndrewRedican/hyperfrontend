import type { ServiceClock } from '../service/clock'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import {
  checkOptions,
  clockProblems,
  integerProblems,
  isDistinctListOf,
  isIntegerBetween,
  isKeyId,
  isName,
  isReturnPath,
  originListProblems,
  refuseOptions,
  unknownOptionProblems,
} from './options'

const ORIGIN_LINE = 'must be a serialised origin such as "https://site.example".'
const NO_LIST = ['"origins" must be an array of 1 to 32 serialised origins.']
const NO_CLOCK = ['"clock.now()" must be Unix time in milliseconds.']

/**
 * Builds a clock whose reading a spec chooses.
 *
 * @param now - What `now()` does.
 * @returns A clock with inert timers.
 */
const clockOf = (now: () => number): ServiceClock => ({ now, setTimeout: () => 0, clearTimeout: () => undefined })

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
      checkOptions('ambientOrigin', { origins: ['marker-value-given'] }, ['origins'], (given) =>
        originListProblems('origins', given['origins'])
      )
    )
    expect((failure as Error).message).not.toContain('marker-value-given')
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

describe('isName', () => {
  it('accepts the names the tier uses and a name of 32 characters', () => {
    expect(['session', 'sign-in', 'identity', 'a', `a${'9'.repeat(31)}`].filter((name) => !isName(name))).toEqual([])
  })

  it('refuses an upper-case letter, a leading digit, a leading hyphen, an underscore, 33 characters, an empty text and a number', () => {
    expect(['Session', '2fa', '-a', 'a_b', 'a'.repeat(33), '', 7].filter((name) => isName(name))).toEqual([])
  })
})

describe('isKeyId', () => {
  it('accepts a letter, a leading digit and an id of 16 characters', () => {
    expect(['k', '2026-11', 'k'.repeat(16)].filter((id) => !isKeyId(id))).toEqual([])
  })

  it('refuses an upper-case letter, a leading hyphen, a colon, 17 characters, an empty text and a number', () => {
    expect(['K1', '-k', 'k:1', 'k'.repeat(17), '', 1].filter((id) => isKeyId(id))).toEqual([])
  })
})

describe('isDistinctListOf', () => {
  const CHOICES = ['RS256', 'ES256']

  it.each([
    ['one of the values', ['ES256']],
    ['every value', ['RS256', 'ES256']],
    ['every value in another order', ['ES256', 'RS256']],
  ])('accepts %s', (_title, value) => {
    expect(isDistinctListOf(value, CHOICES)).toBe(true)
  })

  it.each([
    ['an empty array', []],
    ['a value listed twice', ['RS256', 'RS256']],
    ['a value listed twice around another', ['ES256', 'RS256', 'ES256']],
    ['a value that is no choice', ['HS256']],
    ['a value that is no choice beside one that is', ['RS256', 'none']],
    ['a choice in another case', ['rs256']],
    ['a hole', Object.assign(new Array(2), { 1: 'RS256' })],
    ['a string', 'RS256'],
    ['an object that looks like an array', { 0: 'RS256', length: 1 }],
    ['undefined', undefined],
    ['null', null],
  ])('refuses %s', (_title, value) => {
    expect(isDistinctListOf(value, CHOICES)).toBe(false)
  })
})

describe('originListProblems', () => {
  it('lists nothing for one origin', () => {
    expect(originListProblems('origins', ['https://site.example'])).toEqual([])
  })

  it('lists nothing for 32 origins', () => {
    expect(originListProblems('origins', new Array(32).fill('http://localhost:8080'))).toEqual([])
  })

  it('refuses an empty list', () => {
    expect(originListProblems('origins', [])).toEqual(NO_LIST)
  })

  it('refuses 33 origins', () => {
    expect(originListProblems('origins', new Array(33).fill('https://site.example'))).toEqual(NO_LIST)
  })

  it('refuses a value that is no array', () => {
    expect(originListProblems('origins', 'https://site.example')).toEqual(NO_LIST)
  })

  it('refuses an origin with a trailing slash', () => {
    expect(originListProblems('origins', ['https://site.example/'])).toEqual([`"origins[0]" ${ORIGIN_LINE}`])
  })

  it('refuses the text null, the opaque origin', () => {
    expect(originListProblems('origins', ['https://site.example', 'null'])).toEqual([`"origins[1]" ${ORIGIN_LINE}`])
  })

  it('refuses a hole', () => {
    expect(originListProblems('allowed', Object.assign(new Array(2), { 1: 'https://site.example' }))).toEqual([
      `"allowed[0]" ${ORIGIN_LINE}`,
    ])
  })
})

describe('isReturnPath', () => {
  it('accepts a path, a path with a query, the root and a path of 1024 characters', () => {
    expect(['/reports', '/reports?page=2&q=%20', '/', `/${'a'.repeat(1023)}`, '/a/"\'<>&'].filter((path) => !isReturnPath(path))).toEqual(
      []
    )
  })

  for (const [title, path] of [
    ['an empty text', ''],
    ['a text of 1025 characters', `/${'a'.repeat(1024)}`],
    ['a text that does not start with a slash', 'reports'],
    ['an absolute URL', 'https://evil.example/'],
    ['a slash as its second character', '//evil.example'],
    ['a backslash as its second character', '/\\evil.example'],
    ['a backslash anywhere', '/reports\\..'],
    ['a space', '/reports list'],
    ['a control character', '/reports\r\nSet-Cookie: a=b'],
    ['a character above "~"', '/résumé'],
    ['a value that is no string', 7],
  ] as const) {
    it(`refuses ${title}`, () => {
      expect(isReturnPath(path)).toBe(false)
    })
  }
})

describe('clockProblems', () => {
  it('accepts the hand clock every spec of the tier runs on', () => {
    expect(clockProblems(handClock())).toEqual([])
  })

  it('accepts a reading of exactly 1,000,000,000,000', () => {
    expect(clockProblems(clockOf(() => 1000000000000))).toEqual([])
  })

  it('refuses a reading one millisecond below that', () => {
    expect(clockProblems(clockOf(() => 999999999999))).toEqual(NO_CLOCK)
  })

  it('refuses a reading that is not a number', () => {
    expect(clockProblems(clockOf(() => Number.NaN))).toEqual(NO_CLOCK)
  })

  it('refuses an infinite reading', () => {
    expect(clockProblems(clockOf(() => Number.POSITIVE_INFINITY))).toEqual(NO_CLOCK)
  })

  it('refuses a clock that throws, and says nothing of what it threw', () => {
    const hostile = clockOf(() => {
      throw new Error('marker-value-given')
    })
    expect(clockProblems(hostile)).toEqual(NO_CLOCK)
  })

  it('refuses a value that is no clock', () => {
    expect(clockProblems(undefined)).toEqual(NO_CLOCK)
  })

  it('reads the clock once', () => {
    let readings = 0
    clockProblems(clockOf(() => ((readings += 1), 1700000000000)))
    expect(readings).toBe(1)
  })
})
