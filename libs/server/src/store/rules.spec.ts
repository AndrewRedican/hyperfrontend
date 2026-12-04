import type { ArgumentRule } from './rules'
import { createHash } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import {
  DEFAULT_LIMIT,
  LONGEST_LEASE_MS,
  LONGEST_LIFETIME_MS,
  copyBytes,
  cursorProblem,
  delayProblem,
  digestPrefixProblem,
  digestProblem,
  equalBytes,
  firstProblem,
  integerOptionProblem,
  isBytes,
  isIntegerBetween,
  jsonText,
  keyPrefixProblem,
  keyProblem,
  leaseProblem,
  limitProblem,
  nameProblem,
  refuseOptions,
  routeNameProblem,
  sequenceProblem,
  sha256Hex,
  tenantProblem,
  ttlProblem,
  valueProblem,
} from './rules'

const INVALID = 'store-argument-invalid'
const CURSOR = 'store-cursor-invalid'
const TOO_LARGE = 'store-value-too-large'

// note: Every character a tenant may hold, from `!` (0x21) to `~` (0x7E).
const VISIBLE = Array.from({ length: 94 }, (_unused, index) => String.fromCharCode(0x21 + index))

// note: Every character a key or an id may hold beside letters and digits.
const KEY_MARKS = ['.', '_', ':', '/', '@', '+', '=', '~', '-']

const DIGEST = 'ab'.repeat(32)

/**
 * Lists the lines of the error a construction check throws.
 *
 * @param problems - What each check of an option answered.
 * @returns The lines of the thrown error's message, or an empty list when nothing was thrown.
 */
const refusedLines = (problems: readonly (string | null)[]): string[] => {
  try {
    refuseOptions('memoryKeyValueStore', problems)
  } catch (error) {
    return (error as Error).message.split(/\r?\n/)
  }
  return []
}

/**
 * Registers one case per value a rule accepts and one per value it refuses.
 *
 * @param rule - The rule under test.
 * @param accepted - Labelled values inside the rule.
 * @param refused - Labelled values outside it.
 */
const judges = (
  rule: ArgumentRule,
  accepted: readonly (readonly [string, unknown])[],
  refused: readonly (readonly [string, unknown])[]
): void => {
  it.each(accepted)('accepts %s', (_label, value) => {
    expect(rule(value)).toBeNull()
  })

  it.each(refused)('refuses %s', (_label, value) => {
    expect(rule(value)).toBe(INVALID)
  })
}

describe('the bounds', () => {
  it('are ten years, one day and fifty items', () => {
    expect({ LONGEST_LIFETIME_MS, LONGEST_LEASE_MS, DEFAULT_LIMIT }).toEqual({
      LONGEST_LIFETIME_MS: 10 * 365 * 24 * 60 * 60 * 1000,
      LONGEST_LEASE_MS: 24 * 60 * 60 * 1000,
      DEFAULT_LIMIT: 50,
    })
  })
})

describe('isIntegerBetween', () => {
  it.each([
    ['the lowest', 1],
    ['the highest', 100],
    ['one between', 50],
  ])('accepts %s', (_label, value) => {
    expect(isIntegerBetween(value, 1, 100)).toBe(true)
  })

  it.each([
    ['one below the lowest', 0],
    ['one above the highest', 101],
    ['a fraction', 1.5],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['a numeric string', '5'],
    ['null', null],
    ['undefined', undefined],
  ])('refuses %s', (_label, value) => {
    expect(isIntegerBetween(value, 1, 100)).toBe(false)
  })
})

describe('tenantProblem', () => {
  it.each(VISIBLE)('accepts a tenant that holds %s', (character) => {
    expect(tenantProblem(`acme${character}eu`)).toBeNull()
  })

  judges(
    tenantProblem,
    [
      ['one character', 'a'],
      ['128 characters', 'a'.repeat(128)],
    ],
    [
      ['an empty tenant', ''],
      ['129 characters', 'a'.repeat(129)],
      ['a space', 'acme eu'],
      ['a non-ASCII letter', 'acmé'],
      ['a control character', 'acme\u0007'],
      ['the delete character', 'acme\u007f'],
      ['a trailing line feed', 'acme\n'],
      ['a number', 12],
      ['null', null],
      ['undefined', undefined],
    ]
  )
})

describe('keyProblem', () => {
  it.each(KEY_MARKS)('accepts a key that holds %s', (mark) => {
    expect(keyProblem(`a${mark}Z9`)).toBeNull()
  })

  judges(
    keyProblem,
    [
      ['one character', 'k'],
      ['256 characters', 'k'.repeat(256)],
      ['a scoped package at a version', '@scope/name@1.2.3'],
      ['upper and lower case', 'Code/aB'],
    ],
    [
      ['an empty key', ''],
      ['257 characters', 'k'.repeat(257)],
      ['a space', 'a b'],
      ['a number sign', 'a#b'],
      ['a percent sign', 'a%b'],
      ['a vertical bar', 'a|b'],
      ['a backslash', 'a\\b'],
      ['a non-ASCII letter', 'clé'],
      ['a control character', 'a\u0000b'],
      ['a trailing line feed', 'key\n'],
      ['a number', 7],
      ['undefined', undefined],
    ]
  )
})

describe('nameProblem', () => {
  judges(
    nameProblem,
    [
      ['one letter', 'q'],
      ['63 characters', `q${'0'.repeat(62)}`],
      ['letters, digits and hyphens', 'release-digests-2'],
    ],
    [
      ['an empty name', ''],
      ['64 characters', `q${'0'.repeat(63)}`],
      ['a leading digit', '1queue'],
      ['a leading hyphen', '-queue'],
      ['an upper-case letter', 'Queue'],
      ['an underscore', 'web_hooks'],
      ['a dot', 'web.hooks'],
      ['a trailing line feed', 'queue\n'],
      ['null', null],
    ]
  )
})

describe('routeNameProblem', () => {
  judges(
    routeNameProblem,
    [
      ['one character', 'b'],
      ['a leading digit', '7days'],
      ['64 characters', `b${'-'.repeat(63)}`],
      ['every mark a route name may hold', 'runs.write_v2:eu-1'],
      ['upper case', 'Backup'],
    ],
    [
      ['an empty name', ''],
      ['65 characters', `b${'-'.repeat(64)}`],
      ['a leading dot', '.backup'],
      ['a slash', 'runs/write'],
      ['a space', 'runs write'],
      ['a trailing line feed', 'backup\n'],
      ['undefined', undefined],
    ]
  )
})

describe('digestProblem', () => {
  judges(
    digestProblem,
    [
      ['64 lower-case hexadecimal characters', DIGEST],
      ['64 digits', '0'.repeat(64)],
    ],
    [
      ['63 characters', DIGEST.slice(1)],
      ['65 characters', `${DIGEST}a`],
      ['upper case', DIGEST.toUpperCase()],
      ['a letter past f', `g${DIGEST.slice(1)}`],
      ['a path inside 64 characters', `../${DIGEST.slice(3)}`],
      ['an empty digest', ''],
      ['bytes', Buffer.from(DIGEST, 'hex')],
      ['undefined', undefined],
    ]
  )
})

describe('keyPrefixProblem', () => {
  judges(
    keyPrefixProblem,
    [
      ['an omitted prefix', undefined],
      ['an empty prefix', ''],
      ['a prefix that ends in a slash', 'a/'],
      ['256 characters', 'k'.repeat(256)],
    ],
    [
      ['257 characters', 'k'.repeat(257)],
      ['a space', 'a '],
      ['a percent sign', 'a%'],
      ['null', null],
      ['a number', 1],
    ]
  )
})

describe('digestPrefixProblem', () => {
  judges(
    digestPrefixProblem,
    [
      ['an omitted prefix', undefined],
      ['an empty prefix', ''],
      ['two characters', 'ab'],
      ['64 characters', DIGEST],
    ],
    [
      ['65 characters', `${DIGEST}a`],
      ['an upper-case letter', 'AB'],
      ['a non-hexadecimal character', 'ag'],
      ['null', null],
    ]
  )
})

describe('sequenceProblem', () => {
  judges(
    sequenceProblem,
    [
      ['1', '1'],
      ['a number of several digits', '1041'],
      ['15 digits', '9'.repeat(15)],
    ],
    [
      ['an empty text', ''],
      ['0', '0'],
      ['a negative number', '-1'],
      ['a fraction', '1.5'],
      ['letters', 'abc'],
      ['16 digits', '1'.repeat(16)],
      ['a leading zero', '01'],
      ['a leading space', ' 1'],
      ['a trailing line feed', '1\n'],
      ['a number in place of its text', 1],
      ['undefined', undefined],
    ]
  )
})

describe('limitProblem', () => {
  judges(
    limitProblem,
    [
      ['an omitted limit', undefined],
      ['1', 1],
      ['200', 200],
    ],
    [
      ['0', 0],
      ['201', 201],
      ['1.5', 1.5],
      ['NaN', Number.NaN],
      ['a numeric string', '50'],
      ['null', null],
    ]
  )
})

describe('ttlProblem', () => {
  judges(
    ttlProblem,
    [
      ['an omitted lifetime', undefined],
      ['1', 1],
      ['ten years', 315360000000],
    ],
    [
      ['0', 0],
      ['-1', -1],
      ['1.5', 1.5],
      ['NaN', Number.NaN],
      ['a millisecond over ten years', 315360000001],
      ['a numeric string', '1000'],
      ['null', null],
    ]
  )
})

describe('delayProblem', () => {
  judges(
    delayProblem,
    [
      ['an omitted delay', undefined],
      ['0', 0],
      ['ten years', 315360000000],
    ],
    [
      ['-1', -1],
      ['0.5', 0.5],
      ['NaN', Number.NaN],
      ['a millisecond over ten years', 315360000001],
      ['null', null],
    ]
  )
})

describe('leaseProblem', () => {
  judges(
    leaseProblem,
    [
      ['1', 1],
      ['one day', 86400000],
    ],
    [
      ['an omitted lease', undefined],
      ['0', 0],
      ['a millisecond over one day', 86400001],
      ['1.5', 1.5],
      ['NaN', Number.NaN],
      ['a numeric string', '30000'],
    ]
  )
})

describe('firstProblem', () => {
  it('answers nothing when every check passed', () => {
    expect(firstProblem(null, null, null)).toBeNull()
  })

  it('answers nothing for no check at all', () => {
    expect(firstProblem()).toBeNull()
  })

  it('answers the first code, in the order the checks are written', () => {
    expect(firstProblem(null, TOO_LARGE, INVALID, CURSOR)).toBe(TOO_LARGE)
  })
})

describe('isBytes', () => {
  it.each([
    ['a Uint8Array', new Uint8Array(4)],
    ['a Buffer', Buffer.from('held')],
    ['a view at an offset of a larger buffer', new Uint8Array(new ArrayBuffer(8), 2, 3)],
    ['a value of zero bytes', new Uint8Array(0)],
  ])('accepts %s', (_label, value) => {
    expect(isBytes(value)).toBe(true)
  })

  it.each([
    ['a string', 'held'],
    ['an ArrayBuffer', new ArrayBuffer(4)],
    ['a Uint16Array', new Uint16Array(2)],
    ['a DataView', new DataView(new ArrayBuffer(4))],
    ['an array of numbers', [1, 2, 3]],
    ['null', null],
    ['undefined', undefined],
  ])('refuses %s', (_label, value) => {
    expect(isBytes(value)).toBe(false)
  })
})

describe('valueProblem', () => {
  it.each([
    ['a value of zero bytes', new Uint8Array(0)],
    ['a value at the bound', new Uint8Array(16)],
    ['a Buffer', Buffer.from('sixteen bytes ok')],
  ])('accepts %s', (_label, value) => {
    expect(valueProblem(value, 16)).toBeNull()
  })

  it('refuses a value one byte over the bound as too large', () => {
    expect(valueProblem(new Uint8Array(17), 16)).toBe(TOO_LARGE)
  })

  it('counts the bytes of a view and not of the buffer under it', () => {
    expect(valueProblem(new Uint8Array(new ArrayBuffer(64), 8, 16), 16)).toBeNull()
  })

  it('checks the type alone against an infinite bound', () => {
    expect(valueProblem(new Uint8Array(1024), Number.POSITIVE_INFINITY)).toBeNull()
  })

  it.each([
    ['a string', 'value'],
    ['an ArrayBuffer', new ArrayBuffer(4)],
    ['undefined', undefined],
    ['null', null],
  ])('refuses %s as an invalid argument', (_label, value) => {
    expect(valueProblem(value, 16)).toBe(INVALID)
  })
})

describe('cursorProblem', () => {
  it('accepts an omitted cursor', () => {
    expect(cursorProblem(undefined, keyProblem, 'a/')).toBeNull()
  })

  it.each([
    ['an id inside the prefix', 'a/2', 'a/'],
    ['an id equal to the prefix', 'a/', 'a/'],
    ['any id when the query has no prefix', 'zz', undefined],
    ['any id under the empty prefix', 'zz', ''],
  ])('accepts %s', (_label, cursor, prefix) => {
    expect(cursorProblem(cursor, keyProblem, prefix)).toBeNull()
  })

  it.each([
    ['an id outside the prefix', 'b/1', 'a/'],
    ['an id that differs from the prefix in case', 'A/1', 'a/'],
    ['text that is no id', 'a b', undefined],
    ['an empty cursor', '', undefined],
    ['a number', 12, undefined],
    ['null', null, undefined],
  ])('refuses %s', (_label, cursor, prefix) => {
    expect(cursorProblem(cursor, keyProblem, prefix)).toBe(CURSOR)
  })

  it('accepts a digest that starts with the prefix', () => {
    expect(cursorProblem(DIGEST, digestProblem, 'abab')).toBeNull()
  })

  it.each([
    ['a digest outside the prefix', DIGEST, 'ff'],
    ['text that is no digest', 'abab', 'ab'],
  ])('refuses %s', (_label, cursor, prefix) => {
    expect(cursorProblem(cursor, digestProblem, prefix)).toBe(CURSOR)
  })

  it('accepts the id of a record as a cursor', () => {
    expect(cursorProblem('120', sequenceProblem)).toBeNull()
  })

  it.each([
    ['an empty cursor', ''],
    ['0', '0'],
    ['-1', '-1'],
    ['1.5', '1.5'],
    ['abc', 'abc'],
    ['16 digits', '1'.repeat(16)],
  ])('refuses %s where a record id is the cursor', (_label, cursor) => {
    expect(cursorProblem(cursor, sequenceProblem)).toBe(CURSOR)
  })

  it('leaves a prefix that is no text to the prefix rule, without throwing', () => {
    expect(cursorProblem('a/2', keyProblem, /a/ as unknown as string)).toBeNull()
  })
})

describe('equalBytes', () => {
  it('holds for the same bytes in two arrays', () => {
    expect(equalBytes(Buffer.from('holder-a'), new TextEncoder().encode('holder-a'))).toBe(true)
  })

  it('holds for two values of zero bytes', () => {
    expect(equalBytes(new Uint8Array(0), Buffer.alloc(0))).toBe(true)
  })

  it('fails for one differing byte', () => {
    expect(equalBytes(Uint8Array.of(1, 2, 3), Uint8Array.of(1, 2, 4))).toBe(false)
  })

  it('fails when one value is a prefix of the other', () => {
    expect(equalBytes(Uint8Array.of(1, 2), Uint8Array.of(1, 2, 0))).toBe(false)
  })

  it('fails for zero bytes against one byte', () => {
    expect(equalBytes(new Uint8Array(0), new Uint8Array(1))).toBe(false)
  })

  it('reads a view at an offset of a larger buffer by its own bytes', () => {
    const larger = Uint8Array.of(9, 9, 1, 2, 3, 9)
    expect(equalBytes(new Uint8Array(larger.buffer, 2, 3), Uint8Array.of(1, 2, 3))).toBe(true)
  })
})

describe('copyBytes', () => {
  it('copies the bytes', () => {
    expect([...copyBytes(Uint8Array.of(1, 2, 3))]).toEqual([1, 2, 3])
  })

  it('keeps the copy when the array it came from changes', () => {
    const given = Buffer.from('first')
    const kept = copyBytes(given)
    given.write('other')
    expect(Buffer.from(kept).toString()).toBe('first')
  })

  it('keeps the array it came from when the copy changes', () => {
    const given = Uint8Array.of(1, 2, 3)
    copyBytes(given).fill(0)
    expect([...given]).toEqual([1, 2, 3])
  })

  it('copies a view at an offset by its own bytes, onto a buffer of that size', () => {
    const copy = copyBytes(new Uint8Array(Uint8Array.of(9, 9, 1, 2, 3, 9).buffer, 2, 3))
    expect({ bytes: [...copy], offset: copy.byteOffset, buffer: copy.buffer.byteLength }).toEqual({
      bytes: [1, 2, 3],
      offset: 0,
      buffer: 3,
    })
  })

  it('answers a plain Uint8Array for a Buffer', () => {
    expect(Buffer.isBuffer(copyBytes(Buffer.from('held')))).toBe(false)
  })

  it('copies a value of zero bytes', () => {
    expect(copyBytes(new Uint8Array(0)).byteLength).toBe(0)
  })
})

describe('jsonText', () => {
  it('reads a document as its JSON text', () => {
    expect(jsonText({ name: 'app', tags: ['a', 'b'] }, 64)).toEqual({ text: '{"name":"app","tags":["a","b"]}', problem: null })
  })

  it('drops an undefined member and writes NaN as null, as a read will give them', () => {
    expect(jsonText({ kept: 1, gone: undefined, size: Number.NaN }, 64).text).toBe('{"kept":1,"size":null}')
  })

  it.each([
    ['null', null, 'null'],
    ['a string', 'four', '"four"'],
    ['a number', 12, '12'],
    ['an empty list', [], '[]'],
  ])('reads %s', (_label, value, text) => {
    expect(jsonText(value, 64).text).toBe(text)
  })

  it('escapes a lone surrogate, so the text survives any encoding', () => {
    expect(jsonText('\ud800', 64).text).toBe('"\\ud800"')
  })

  it('accepts a text of exactly the bound', () => {
    expect(jsonText('four', 6).problem).toBeNull()
  })

  it('refuses a text one byte over the bound as too large', () => {
    expect(jsonText('four', 5)).toEqual({ text: null, problem: TOO_LARGE })
  })

  it('counts a text in UTF-8 bytes and not in characters', () => {
    expect([jsonText('é', 4).problem, jsonText('é', 3).problem]).toEqual([null, TOO_LARGE])
  })

  it('refuses a BigInt, which JSON.stringify throws for', () => {
    expect(jsonText({ count: 10n }, 64)).toEqual({ text: null, problem: INVALID })
  })

  it('refuses a cycle', () => {
    const cycle: Record<string, unknown> = {}
    cycle['self'] = cycle
    expect(jsonText(cycle, 64)).toEqual({ text: null, problem: INVALID })
  })

  it('refuses a value whose toJSON throws, and keeps the thrown text out of the answer', () => {
    const hostile = {
      toJSON: (): never => {
        throw new Error('marker-7f3a9c')
      },
    }
    expect(JSON.stringify(jsonText(hostile, 64))).toBe('{"text":null,"problem":"store-argument-invalid"}')
  })

  it.each([
    ['undefined', undefined],
    ['a function', () => 1],
    ['a symbol', Symbol('document')],
  ])('refuses %s, which has no JSON text', (_label, value) => {
    expect(jsonText(value, 64)).toEqual({ text: null, problem: INVALID })
  })
})

describe('sha256Hex', () => {
  it('hashes the standard test vector', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })

  it('hashes the empty text', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  })

  it('answers a digest by the digest rule', () => {
    expect(digestProblem(sha256Hex('acme|eu'))).toBeNull()
  })

  it('tells apart two tenants that differ only in case', () => {
    expect(sha256Hex('Acme')).not.toBe(sha256Hex('acme'))
  })

  it('hashes the UTF-8 bytes of a text', () => {
    expect(sha256Hex('é')).toBe(createHash('sha256').update(Uint8Array.of(0xc3, 0xa9)).digest('hex'))
  })
})

describe('integerOptionProblem', () => {
  it.each([
    ['an option left out', undefined],
    ['the lowest', 1000],
    ['the highest', 86400000],
  ])('answers nothing for %s', (_label, value) => {
    expect(integerOptionProblem('sweepEveryMs', value, 1000, 86400000)).toBeNull()
  })

  it.each([
    ['one below the lowest', 999],
    ['one above the highest', 86400001],
    ['a fraction', 1000.5],
    ['NaN', Number.NaN],
    ['a numeric string', '60000'],
    ['null', null],
  ])('names the option and its range for %s', (_label, value) => {
    expect(integerOptionProblem('sweepEveryMs', value, 1000, 86400000)).toBe('"sweepEveryMs" must be an integer between 1000 and 86400000.')
  })

  it('keeps the offending value out of the sentence', () => {
    expect(integerOptionProblem('maxEntries', 'marker-7f3a9c', 1, 10)).not.toContain('marker-7f3a9c')
  })
})

describe('refuseOptions', () => {
  it('returns when there is no check', () => {
    expect(refusedLines([])).toEqual([])
  })

  it('returns when every option is inside its rule', () => {
    expect(refusedLines([null, null])).toEqual([])
  })

  it('names the factory and every problem, in the order given, passing over the options that are right', () => {
    expect(refusedLines(['"maxValueBytes" must be an integer between 1 and 16777216.', null, '"root" must be an absolute path.'])).toEqual([
      'Invalid memoryKeyValueStore options:',
      '  - "maxValueBytes" must be an integer between 1 and 16777216.',
      '  - "root" must be an absolute path.',
    ])
  })

  it('throws a TypeError', () => {
    expect(() => refuseOptions('memoryAuditLog', ['"maxTenants" must be an integer between 1 and 1000000.'])).toThrow(TypeError)
  })
})
