import { describe, expect, it } from '@hyperfrontend/testing'
import {
  decodeUtf8,
  deepFreeze,
  formEncode,
  fromBase64,
  fromBase64Url,
  hasExactly,
  parseJsonObject,
  readJsonObject,
  toBase64Url,
  utf8Bytes,
} from './encoding'

describe('toBase64Url and fromBase64Url', () => {
  for (const length of [0, 1, 2, 3, 4, 5, 32]) {
    it(`round-trips ${length} bytes`, () => {
      const bytes = Uint8Array.from({ length }, (_, index) => 251 + index)
      expect([...(fromBase64Url(toBase64Url(bytes)) as Uint8Array)]).toEqual([...bytes])
    })
  }

  it('writes the URL alphabet without padding', () => {
    expect(toBase64Url(new Uint8Array([251, 255]))).toBe('-_8')
  })

  it('writes only the bytes of a view, not the buffer under it', () => {
    expect(toBase64Url(new Uint8Array([0, 251, 255, 0]).subarray(1, 3))).toBe('-_8')
  })

  for (const [title, text] of [
    ['a character of the standard alphabet', '+_8'],
    ['a slash', '-/8'],
    ['padding', '-_8='],
    ['a length of 1 modulo 4', 'AAAAA'],
    ['a non-canonical last character after one byte', '-R'],
    ['a non-canonical last character after two bytes', '-_9'],
    ['a space', '-_ 8'],
    ['a line feed at the end', '-_8\n'],
    ['a value that is no string', 7],
  ] as const) {
    it(`refuses ${title}`, () => {
      expect(fromBase64Url(text)).toBeNull()
    })
  }
})

describe('fromBase64', () => {
  it('reads canonical text with no padding', () => {
    expect(Buffer.from(fromBase64('Z2l0OnRva2Vu') as Uint8Array).toString()).toBe('git:token')
  })

  it('reads canonical text with one padding character', () => {
    expect(Buffer.from(fromBase64('Z2l0OnRvaw==') as Uint8Array).toString()).toBe('git:tok')
  })

  it('reads an empty text as no bytes', () => {
    expect(fromBase64('')).toHaveLength(0)
  })

  for (const [title, text] of [
    ['the URL alphabet', '-_8='],
    ['missing padding', 'Zg'],
    ['three padding characters', 'Z==='],
    ['padding in the middle', 'Zg==Zg=='],
    ['a non-canonical last character', 'Zh=='],
    ['a space', 'Z2l0 OnRva2Vu'],
  ] as const) {
    it(`refuses ${title}`, () => {
      expect(fromBase64(text)).toBeNull()
    })
  }
})

describe('utf8Bytes and decodeUtf8', () => {
  it('writes a text as its UTF-8 bytes', () => {
    expect([...utf8Bytes('é!')]).toEqual([0xc3, 0xa9, 0x21])
  })

  it('decodes valid UTF-8', () => {
    expect(decodeUtf8(new Uint8Array([0xc3, 0xa9, 0x21]))).toBe('é!')
  })

  it('refuses an invalid byte', () => {
    expect(decodeUtf8(new Uint8Array([0x6f, 0xff]))).toBeNull()
  })

  it('refuses a sequence cut short', () => {
    expect(decodeUtf8(new Uint8Array([0xc3]))).toBeNull()
  })

  it('drops a leading byte order mark, as the platform does', () => {
    expect(decodeUtf8(new Uint8Array([0xef, 0xbb, 0xbf, 0x7b, 0x7d]))).toBe('{}')
  })
})

describe('parseJsonObject', () => {
  it('returns an object', () => {
    expect(parseJsonObject('{"alg":"ES256","nested":{"a":[1]}}')).toEqual({ alg: 'ES256', nested: { a: [1] } })
  })

  it('lets the last of two members with one name win', () => {
    expect(parseJsonObject('{"alg":"none","alg":"ES256"}')).toEqual({ alg: 'ES256' })
  })

  for (const [title, text] of [
    ['an array', '[1]'],
    ['a string', '"a"'],
    ['a number', '7'],
    ['null', 'null'],
    ['text that does not parse', '{"alg":'],
    ['an empty text', ''],
  ] as const) {
    it(`refuses ${title}`, () => {
      expect(parseJsonObject(text)).toBeNull()
    })
  }
})

describe('readJsonObject', () => {
  it('reads the bytes of a JSON object', () => {
    expect(readJsonObject(utf8Bytes('{"sub":"é"}'))).toEqual({ sub: 'é' })
  })

  it('refuses bytes that are not UTF-8', () => {
    expect(readJsonObject(new Uint8Array([0x7b, 0xff, 0x7d]))).toBeNull()
  })

  it('reads an object a provider wrote behind a byte order mark', () => {
    expect(readJsonObject(new Uint8Array([0xef, 0xbb, 0xbf, 0x7b, 0x7d]))).toEqual({})
  })

  it('refuses the bytes of an array', () => {
    expect(readJsonObject(utf8Bytes('[]'))).toBeNull()
  })
})

describe('hasExactly', () => {
  it('accepts the set in another order', () => {
    expect(hasExactly({ id: 'ci', kind: 'key', scopes: null }, ['kind', 'id', 'scopes'])).toBe(true)
  })

  it('refuses an object with a member missing', () => {
    expect(hasExactly({ kind: 'key', id: 'ci' }, ['kind', 'id', 'scopes'])).toBe(false)
  })

  it('refuses an object with a member more', () => {
    expect(hasExactly({ kind: 'key', id: 'ci', scopes: null, via: 'k1' }, ['kind', 'id', 'scopes'])).toBe(false)
  })

  it('refuses an object with as many members under another name', () => {
    expect(hasExactly({ kind: 'key', id: 'ci', scope: null }, ['kind', 'id', 'scopes'])).toBe(false)
  })
})

describe('deepFreeze', () => {
  it('freezes nested objects and arrays', () => {
    const claims = deepFreeze({ sub: 'u-1', groups: ['admin', { name: 'ops' }], address: { country: 'CR', lines: ['a'] } })
    const parts = [claims, claims.groups, claims.groups[1], claims.address, claims.address.lines]
    expect(parts.map((part) => Object.isFrozen(part))).toEqual([true, true, true, true, true])
  })

  it('returns the value it was given', () => {
    const claims = { sub: 'u-1' }
    expect(deepFreeze(claims)).toBe(claims)
  })

  it('returns a scalar and null as they are', () => {
    expect([deepFreeze('a'), deepFreeze(7), deepFreeze(null)]).toEqual(['a', 7, null])
  })
})

describe('formEncode', () => {
  for (const [title, value, encoded] of [
    ['a space', 'a b', 'a+b'],
    ['a plus', 'a+b', 'a%2Bb'],
    ['a colon', 'a:b', 'a%3Ab'],
    ['a non-ASCII character', 'clé', 'cl%C3%A9'],
    ['an ampersand and an equals sign', 'a&b=c', 'a%26b%3Dc'],
    ['an empty text', '', ''],
  ] as const) {
    it(`encodes ${title}`, () => {
      expect(formEncode(value)).toBe(encoded)
    })
  }
})
