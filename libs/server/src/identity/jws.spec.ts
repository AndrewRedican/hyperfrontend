import type { ReadJws } from './jws'
import { describe, expect, it } from '@hyperfrontend/testing'
import { segment } from './__test-utils__/tokens'
import { isAcceptedType, readJws } from './jws'

const BEARER_TYPES = ['jwt', 'at+jwt']
const ID_TOKEN_TYPES = ['jwt']
const MALFORMED = { ok: false, code: 'token-malformed' }

/**
 * Writes a signature segment of a length. Nothing here verifies one, so its bytes are arbitrary.
 *
 * @param bytes - How many bytes the signature has.
 * @returns The base64url text.
 */
const signature = (bytes: number): string => Buffer.alloc(bytes, 0xa5).toString('base64url')

/**
 * Writes a compact JWS from parts, with a signature of a length.
 *
 * @param header - The header, written as given.
 * @param claims - The payload, written as given.
 * @param bytes - How many bytes the signature has; 64 when omitted, the length of an ES256 signature.
 * @returns The token.
 */
const compact = (header: unknown, claims: unknown = { sub: 'u-1' }, bytes = 64): string =>
  `${segment(header)}.${segment(claims)}.${signature(bytes)}`

/**
 * Writes a sound token of an exact length, by padding a claim and, where base64url has no text of the length needed, the key id.
 *
 * @param length - The number of characters the token must have.
 * @returns A compact JWS of that many characters.
 */
const tokenOfLength = (length: number): string => {
  for (const kid of ['a', 'ab', 'abc', 'abcd']) {
    const head = segment({ alg: 'ES256', kid })
    const room = length - head.length - 2 - signature(64).length
    // how: the JSON text around the padding is the ten characters of {"pad":""}
    const token = `${head}.${segment({ pad: 'x'.repeat(Math.floor((room * 3) / 4) - 10) })}.${signature(64)}`
    if (token.length === length) {
      return token
    }
  }
  throw new Error('no token of that length')
}

/**
 * Writes a token whose payload holds arrays nested inside one another, two bytes a level.
 *
 * @param levels - How many arrays deep the one claim goes.
 * @returns A compact JWS, sound but for how deep its payload is.
 */
const nested = (levels: number): string =>
  `${segment({ alg: 'ES256' })}.${Buffer.from(`{"a":${'['.repeat(levels)}${']'.repeat(levels)}}`).toString('base64url')}.${signature(64)}`

/**
 * Reads a token as a bearer token and settles the outcome into its code, or `null` when it was read.
 *
 * @param token - The value offered.
 * @returns The failure code, or `null`.
 */
const bearerCode = (token: unknown): string | null => {
  const jws = readJws(token, 8192, BEARER_TYPES)
  return jws.ok === false ? jws.code : null
}

describe('readJws', () => {
  it('reads the algorithm, the key id, the type, the payload, the signing input and the signature of a sound token', () => {
    const token = compact({ alg: 'ES256', kid: 'a1', typ: 'JWT' }, { iss: 'https://issuer.example', sub: 'u-1' })
    expect(readJws(token, 8192, BEARER_TYPES)).toEqual({
      ok: true,
      algorithm: 'ES256',
      kid: 'a1',
      type: 'jwt',
      claims: { iss: 'https://issuer.example', sub: 'u-1' },
      signingInput: token.slice(0, token.lastIndexOf('.')),
      signature: Buffer.alloc(64, 0xa5),
    })
  })

  it('reads a token without a key id as naming none', () => {
    expect((readJws(compact({ alg: 'ES256' }), 8192, BEARER_TYPES) as ReadJws).kid).toBeUndefined()
  })

  it('freezes the payload all the way down', () => {
    const jws = readJws(compact({ alg: 'ES256' }, { groups: ['admin'], address: { country: 'CR' } }), 8192, BEARER_TYPES) as ReadJws
    expect([jws.claims, jws.claims['groups'], jws.claims['address']].map((part) => Object.isFrozen(part))).toEqual([true, true, true])
  })

  it('takes the last of two header members with one name, as the platform parser does', () => {
    const head = Buffer.from('{"alg":"none","alg":"ES256"}').toString('base64url')
    expect((readJws(`${head}.${segment({})}.${signature(64)}`, 8192, BEARER_TYPES) as ReadJws).algorithm).toBe('ES256')
  })

  describe('the length limit its caller gives', () => {
    it('reads a bearer token of 8192 characters', () => {
      expect(readJws(tokenOfLength(8192), 8192, BEARER_TYPES).ok).toBe(true)
    })

    it('refuses a bearer token of 8193 characters', () => {
      expect(readJws(tokenOfLength(8193), 8192, BEARER_TYPES)).toEqual(MALFORMED)
    })

    it('reads an id token of 8193 characters', () => {
      expect(readJws(tokenOfLength(8193), 32768, ID_TOKEN_TYPES).ok).toBe(true)
    })

    it('reads an id token of 32768 characters', () => {
      expect(readJws(tokenOfLength(32768), 32768, ID_TOKEN_TYPES).ok).toBe(true)
    })

    it('refuses an id token of 32769 characters', () => {
      expect(readJws(tokenOfLength(32769), 32768, ID_TOKEN_TYPES)).toEqual(MALFORMED)
    })
  })

  describe('the shape of a token', () => {
    it('refuses a value that is no string', () => {
      expect(bearerCode(undefined)).toBe('token-malformed')
    })

    it('refuses two segments', () => {
      expect(bearerCode(`${segment({ alg: 'ES256' })}.${segment({})}`)).toBe('token-malformed')
    })

    it('refuses four segments', () => {
      expect(bearerCode(`${compact({ alg: 'ES256' })}.${signature(64)}`)).toBe('token-malformed')
    })

    it('refuses a header segment with a second spelling of its bytes', () => {
      expect(bearerCode(`e31.${segment({})}.${signature(64)}`)).toBe('token-malformed')
    })

    it('refuses a payload segment outside the alphabet', () => {
      expect(bearerCode(`${segment({ alg: 'ES256' })}.e+0.${signature(64)}`)).toBe('token-malformed')
    })

    it('refuses a signature segment with padding', () => {
      expect(bearerCode(`${segment({ alg: 'ES256' })}.${segment({})}.${Buffer.alloc(64).toString('base64')}`)).toBe('token-malformed')
    })

    it('refuses a segment whose length no base64url text has', () => {
      expect(bearerCode(`${segment({ alg: 'ES256' })}.${segment({})}a.${signature(64)}`)).toBe('token-malformed')
    })
  })

  describe('the header', () => {
    it('refuses a header that is not UTF-8', () => {
      expect(bearerCode(`${Buffer.from([0xff, 0xfe]).toString('base64url')}.${segment({})}.${signature(64)}`)).toBe('token-malformed')
    })

    it('refuses a header that is an array', () => {
      expect(bearerCode(compact(['ES256']))).toBe('token-malformed')
    })

    it('refuses a header that does not parse', () => {
      expect(bearerCode(`${Buffer.from('{"alg":').toString('base64url')}.${segment({})}.${signature(64)}`)).toBe('token-malformed')
    })

    it('refuses any crit member, an empty list included', () => {
      expect(bearerCode(compact({ alg: 'ES256', crit: [] }))).toBe('token-malformed')
    })

    it('refuses a crit member before it looks at the algorithm', () => {
      expect(bearerCode(compact({ alg: 'none', crit: ['exp'] }))).toBe('token-malformed')
    })

    it('refuses a key id of a wrong type', () => {
      expect(bearerCode(compact({ alg: 'ES256', kid: 7 }))).toBe('token-malformed')
    })

    it('refuses a key id that is null', () => {
      expect(bearerCode(compact({ alg: 'ES256', kid: null }))).toBe('token-malformed')
    })

    it('refuses a key id with a space', () => {
      expect(bearerCode(compact({ alg: 'ES256', kid: 'a 1' }))).toBe('token-malformed')
    })

    it('reads a key id of 256 characters', () => {
      expect(bearerCode(compact({ alg: 'ES256', kid: 'k'.repeat(256) }))).toBeNull()
    })

    it('refuses a key id of 257 characters', () => {
      expect(bearerCode(compact({ alg: 'ES256', kid: 'k'.repeat(257) }))).toBe('token-malformed')
    })
  })

  describe('the algorithm', () => {
    for (const algorithm of ['none', 'None', 'HS256', 'RS512', 'ES384', 'PS256', 256, null, ['RS256']]) {
      it(`refuses the algorithm ${JSON.stringify(algorithm)}`, () => {
        expect(bearerCode(compact({ alg: algorithm }, {}, 256))).toBe('token-algorithm')
      })
    }

    it('refuses a header without an algorithm', () => {
      expect(bearerCode(compact({ typ: 'JWT' }))).toBe('token-algorithm')
    })

    it('refuses a token that asks for no signature and carries none', () => {
      expect(bearerCode(`${segment({ alg: 'none' })}.${segment({ sub: 'admin' })}.`)).toBe('token-algorithm')
    })

    it('reads an RS256 token', () => {
      expect((readJws(compact({ alg: 'RS256' }, {}, 256), 8192, BEARER_TYPES) as ReadJws).algorithm).toBe('RS256')
    })
  })

  describe('the type', () => {
    for (const typ of ['JWT', 'jwt', 'at+jwt', 'AT+JWT', 'application/jwt', 'application/at+jwt', 'Application/JWT']) {
      it(`reads a bearer token of type ${typ}`, () => {
        expect(bearerCode(compact({ alg: 'ES256', typ }))).toBeNull()
      })
    }

    for (const typ of ['id+jwt', 'dpop+jwt', 'secevent+jwt', 'JWS', 'application/application/jwt', 'text/jwt', '', 7, null, ['JWT']]) {
      it(`refuses a bearer token of type ${JSON.stringify(typ)}`, () => {
        expect(bearerCode(compact({ alg: 'ES256', typ }))).toBe('token-type')
      })
    }

    for (const typ of ['JWT', 'application/jwt']) {
      it(`reads an id token of type ${typ}`, () => {
        expect(readJws(compact({ alg: 'ES256', typ }), 32768, ID_TOKEN_TYPES).ok).toBe(true)
      })
    }

    for (const typ of ['at+jwt', 'application/at+jwt']) {
      it(`refuses an id token of type ${typ}, which is an access token`, () => {
        expect(readJws(compact({ alg: 'ES256', typ }), 32768, ID_TOKEN_TYPES)).toEqual({ ok: false, code: 'token-type' })
      })
    }

    it('judges the algorithm before the type', () => {
      expect(bearerCode(compact({ alg: 'none', typ: 'id+jwt' }))).toBe('token-algorithm')
    })

    for (const [typ, type] of [
      ['JWT', 'jwt'],
      ['jwt', 'jwt'],
      ['AT+JWT', 'at+jwt'],
      ['application/jwt', 'jwt'],
      ['Application/AT+jwt', 'at+jwt'],
    ] as const) {
      it(`carries the type ${typ} as ${type}`, () => {
        expect((readJws(compact({ alg: 'ES256', typ }), 8192, BEARER_TYPES) as ReadJws).type).toBe(type)
      })
    }

    it('carries null as the type of a header without one', () => {
      expect((readJws(compact({ alg: 'ES256' }), 8192, BEARER_TYPES) as ReadJws).type).toBeNull()
    })
  })

  describe('the length of the signature', () => {
    for (const [bytes, accepted] of [
      [63, false],
      [64, true],
      [65, false],
      [256, false],
    ] as const) {
      it(`${accepted ? 'reads' : 'refuses'} an ES256 signature of ${bytes} bytes`, () => {
        expect(bearerCode(compact({ alg: 'ES256' }, {}, bytes))).toBe(accepted ? null : 'token-signature')
      })
    }

    for (const [bytes, accepted] of [
      [64, false],
      [255, false],
      [256, true],
      [384, true],
      [512, true],
      [513, false],
    ] as const) {
      it(`${accepted ? 'reads' : 'refuses'} an RS256 signature of ${bytes} bytes`, () => {
        expect(bearerCode(compact({ alg: 'RS256' }, {}, bytes))).toBe(accepted ? null : 'token-signature')
      })
    }

    it('refuses an empty signature under an algorithm that needs one', () => {
      expect(bearerCode(`${segment({ alg: 'RS256' })}.${segment({})}.`)).toBe('token-signature')
    })

    it('judges the type before the signature', () => {
      expect(bearerCode(compact({ alg: 'ES256', typ: 'id+jwt' }, {}, 63))).toBe('token-type')
    })
  })

  describe('the payload', () => {
    it('refuses a payload that is not UTF-8', () => {
      expect(bearerCode(`${segment({ alg: 'ES256' })}.${Buffer.from([0xc3, 0x28]).toString('base64url')}.${signature(64)}`)).toBe(
        'token-malformed'
      )
    })

    it('refuses a payload that is an array', () => {
      expect(bearerCode(compact({ alg: 'ES256' }, ['sub']))).toBe('token-malformed')
    })

    it('refuses a payload that is a scalar', () => {
      expect(bearerCode(compact({ alg: 'ES256' }, 'u-1'))).toBe('token-malformed')
    })

    it('refuses an empty payload', () => {
      expect(bearerCode(`${segment({ alg: 'ES256' })}..${signature(64)}`)).toBe('token-malformed')
    })

    it('judges the signature length before the payload', () => {
      expect(bearerCode(compact({ alg: 'ES256' }, ['sub'], 63))).toBe('token-signature')
    })

    it('refuses as malformed, and never throws for, a payload nested as deep as the longest id token can hold', () => {
      // note: 12240 levels make a token of 32756 characters, twelve short of what an id token may have
      expect(readJws(nested(12240), 32768, ID_TOKEN_TYPES)).toEqual(MALFORMED)
    })
  })

  it('freezes a refusal', () => {
    expect(Object.isFrozen(readJws('', 8192, BEARER_TYPES))).toBe(true)
  })
})

describe('isAcceptedType', () => {
  it('accepts a type that is listed', () => {
    expect(isAcceptedType('at+jwt', BEARER_TYPES)).toBe(true)
  })

  it('refuses a type that is not listed', () => {
    expect(isAcceptedType('at+jwt', ID_TOKEN_TYPES)).toBe(false)
  })

  it('refuses the type of a header without one', () => {
    expect(isAcceptedType(null, BEARER_TYPES)).toBe(false)
  })

  it('compares the type as given, since a read token carries it in the one spelling', () => {
    expect(isAcceptedType('JWT', BEARER_TYPES)).toBe(false)
  })
})
