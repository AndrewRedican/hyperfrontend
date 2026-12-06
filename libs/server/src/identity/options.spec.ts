import type { ServiceClock } from '../service/clock'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { clockProblems, isDistinctListOf, isKeyId, isName, isReturnPath, originListProblems } from './options'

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

  it('echoes no entry that was given', () => {
    expect(originListProblems('origins', ['marker-value-given']).join('\n')).not.toContain('marker-value-given')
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
