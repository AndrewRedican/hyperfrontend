import type { TokenVerifierOptions } from './token-verifier'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { scriptedFetch } from './__test-utils__/scripted-fetch'
import { createTokenVerifier } from './token-verifier'

const NO_ISSUER =
  '"issuers[0].issuer" must be an https URL, or http on a loopback host, without credentials, query or fragment, spelled as its tokens spell it.'
const NO_JWKS = '"issuers[0].jwksUri" must be an https URL, or http on a loopback host, without credentials or fragment.'
const NO_AUDIENCE = '"issuers[0].audience" must be 1 to 255 visible ASCII characters.'
const NO_ALGORITHMS = '"issuers[0].algorithms" must be a non-empty array of "RS256" and "ES256", each listed once.'
const NO_TYPES = '"issuers[0].types" must be a non-empty array of "jwt" and "at+jwt", each listed once.'
const NO_MAPPING = '"issuers[0].mapClaims" must be a function.'
const NO_ISSUERS = '"issuers" must be an array of 1 to 16 issuers.'
const NO_SKEW = '"clockSkewMs" must be an integer between 0 and 300000.'

/**
 * Builds one sound issuer.
 *
 * @param overrides - Members that replace the sound ones; a member overridden with `undefined` reads as left out.
 * @returns The entry.
 */
const issuer = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  issuer: 'https://issuer.example',
  audience: 'reports',
  jwksUri: 'https://issuer.example/jwks',
  mapClaims: () => null,
  ...overrides,
})

/**
 * Builds a verifier from options no compiler has seen, on a hand clock and a provider that is never called, and gives back the lines of the error it threw.
 *
 * @param options - The options as a caller without types would write them.
 * @returns The problem lines, without their indent, or `null` when the verifier was built.
 */
const problems = (options: unknown): string[] | null => {
  try {
    createTokenVerifier(options as TokenVerifierOptions, { clock: handClock(), http: scriptedFetch().http })
    return null
  } catch (error) {
    return (error as Error).message
      .split(/\r?\n/)
      .slice(1)
      .map((line) => line.slice(4))
  }
}

describe('createTokenVerifier, its options', () => {
  it('builds a verifier from one sound issuer', () => {
    expect(problems({ issuers: [issuer()] })).toBeNull()
  })

  it('builds a verifier on the system clock and the default client when nothing is injected', () => {
    expect(Object.keys(createTokenVerifier({ issuers: [issuer()] } as unknown as TokenVerifierOptions))).toEqual(['verify'])
  })

  it('freezes the verifier', () => {
    expect(Object.isFrozen(createTokenVerifier({ issuers: [issuer()] } as unknown as TokenVerifierOptions))).toBe(true)
  })

  it('throws a TypeError whose first line names the function', () => {
    let thrown: unknown
    try {
      createTokenVerifier(undefined as unknown as TokenVerifierOptions)
    } catch (error) {
      thrown = error
    }
    expect({ type: thrown instanceof TypeError, message: (thrown as Error).message }).toEqual({
      type: true,
      message: 'Invalid createTokenVerifier options:\n  - "options" must be an object.',
    })
  })

  describe('the list of issuers', () => {
    for (const [label, issuers] of [
      ['left out', undefined],
      ['no array', { 0: issuer() }],
      ['empty', []],
      ['of 17 entries', Array.from({ length: 17 }, (_, index) => issuer({ issuer: `https://issuer-${index}.example` }))],
    ] as const) {
      it(`refuses a list that is ${label}`, () => {
        expect(problems({ issuers })).toEqual([NO_ISSUERS])
      })
    }

    it('accepts 16 issuers', () => {
      expect(
        problems({ issuers: Array.from({ length: 16 }, (_, index) => issuer({ issuer: `https://issuer-${index}.example` })) })
      ).toBeNull()
    })

    for (const [label, entry] of [
      ['null', null],
      ['a string', 'https://issuer.example'],
    ] as const) {
      it(`refuses an entry that is ${label}`, () => {
        expect(problems({ issuers: [entry] })).toEqual(['"issuers[0]" must be an object.'])
      })
    }

    it('refuses a hole in the list', () => {
      expect(problems({ issuers: Object.assign(new Array(2), { 0: issuer() }) })).toEqual(['"issuers[1]" must be an object.'])
    })
  })

  describe('the issuer rule', () => {
    for (const [label, text] of [
      ['an upper-case host', 'https://Issuer.Example'],
      ['a default port', 'https://issuer.example:443'],
      ['a dot segment', 'https://issuer.example/a/../b'],
      ['a leading space', ' https://issuer.example'],
      ['a trailing line break', 'https://issuer.example\n'],
      ['a query', 'https://issuer.example/?tenant=a'],
      ['a fragment', 'https://issuer.example/#a'],
      ['credentials', 'https://user:pass@issuer.example'],
      ['256 characters', `https://issuer.example/${'a'.repeat(233)}`],
      ['http off loopback', 'http://issuer.example'],
      ['a text that does not parse', 'issuer.example'],
      ['the service-key scheme', 'urn:service-keys:reports'],
      ['no string', 7],
      ['nothing', undefined],
    ] as const) {
      it(`refuses an issuer with ${label}`, () => {
        expect(problems({ issuers: [issuer({ issuer: text })] })).toEqual([NO_ISSUER])
      })
    }

    for (const text of ['https://accounts.google.com', 'https://tenant.example/', 'http://127.0.0.1:9000', 'http://localhost:9000/realm']) {
      it(`accepts the issuer ${text}`, () => {
        expect(problems({ issuers: [issuer({ issuer: text })] })).toBeNull()
      })
    }

    it('refuses the second of two entries with one issuer', () => {
      expect(problems({ issuers: [issuer(), issuer({ audience: 'billing' })] })).toEqual([
        '"issuers[1].issuer" must not repeat the issuer of another entry.',
      ])
    })

    it('takes an issuer with and without its trailing slash as two issuers, since each is compared as written', () => {
      expect(problems({ issuers: [issuer(), issuer({ issuer: 'https://issuer.example/' })] })).toBeNull()
    })

    it('says once that a refused issuer is refused, and not also that it repeats', () => {
      expect(problems({ issuers: [issuer({ issuer: 'issuer.example' }), issuer({ issuer: 'issuer.example' })] })).toEqual([
        NO_ISSUER,
        NO_ISSUER.replace('[0]', '[1]'),
      ])
    })
  })

  describe('the address of a key set', () => {
    for (const [label, text] of [
      ['http off loopback', 'http://issuer.example/jwks'],
      ['a fragment', 'https://issuer.example/jwks#keys'],
      ['credentials', 'https://user:pass@issuer.example/jwks'],
      ['another scheme', 'file:///etc/passwd'],
      ['no string', 7],
      ['nothing', undefined],
    ] as const) {
      it(`refuses an address with ${label}`, () => {
        expect(problems({ issuers: [issuer({ jwksUri: text })] })).toEqual([NO_JWKS])
      })
    }

    for (const text of ['https://issuer.example/jwks?v=2', 'http://localhost:9000/jwks', 'http://[::1]:9000/jwks']) {
      it(`accepts the address ${text}`, () => {
        expect(problems({ issuers: [issuer({ jwksUri: text })] })).toBeNull()
      })
    }
  })

  describe('the audience', () => {
    for (const [label, audience] of [
      ['empty', ''],
      ['with a space', 'the reports'],
      ['of 256 characters', 'a'.repeat(256)],
      ['no string', ['reports']],
      ['left out', undefined],
    ] as const) {
      it(`refuses an audience that is ${label}`, () => {
        expect(problems({ issuers: [issuer({ audience })] })).toEqual([NO_AUDIENCE])
      })
    }

    it('accepts an audience of 255 characters', () => {
      expect(problems({ issuers: [issuer({ audience: 'a'.repeat(255) })] })).toBeNull()
    })
  })

  describe('the algorithms', () => {
    for (const [label, algorithms] of [
      ['an empty array', []],
      ['a keyed-hash algorithm', ['HS256']],
      ['none beside a sound one', ['RS256', 'none']],
      ['an algorithm listed twice', ['RS256', 'RS256']],
      ['an algorithm listed twice around the other', ['ES256', 'RS256', 'ES256']],
      ['a hole before a sound one', Object.assign(new Array(2), { 1: 'RS256' })],
      ['a string', 'RS256'],
      ['null', null],
    ] as const) {
      it(`refuses ${label}`, () => {
        expect(problems({ issuers: [issuer({ algorithms })] })).toEqual([NO_ALGORITHMS])
      })
    }

    for (const algorithms of [['RS256'], ['ES256'], ['ES256', 'RS256']]) {
      it(`accepts ${algorithms.join(' and ')}`, () => {
        expect(problems({ issuers: [issuer({ algorithms })] })).toBeNull()
      })
    }
  })

  describe('the types', () => {
    for (const [label, types] of [
      ['an empty array', []],
      ['a type the tier does not know', ['id+jwt']],
      ['an unknown type beside a sound one', ['at+jwt', 'logout+jwt']],
      ['a type in upper case', ['JWT']],
      ['a media type', ['application/at+jwt']],
      ['a type listed twice', ['at+jwt', 'at+jwt']],
      ['a hole before a sound one', Object.assign(new Array(2), { 1: 'at+jwt' })],
      ['a string', 'at+jwt'],
      ['null', null],
    ] as const) {
      it(`refuses ${label}`, () => {
        expect(problems({ issuers: [issuer({ types })] })).toEqual([NO_TYPES])
      })
    }

    for (const types of [['jwt'], ['at+jwt'], ['at+jwt', 'jwt']]) {
      it(`accepts ${types.join(' and ')}`, () => {
        expect(problems({ issuers: [issuer({ types })] })).toBeNull()
      })
    }

    it('takes types set to undefined as left out', () => {
      expect(problems({ issuers: [issuer({ types: undefined })] })).toBeNull()
    })

    it('refuses the types under a mistyped name', () => {
      expect(problems({ issuers: [issuer({ type: ['at+jwt'] })] })).toEqual(['"issuers[0].type" is not an option.'])
    })
  })

  describe('the mapping', () => {
    for (const [label, mapClaims] of [
      ['left out', undefined],
      ['an object', { subject: 'u-1' }],
    ] as const) {
      it(`refuses a mapping that is ${label}`, () => {
        expect(problems({ issuers: [issuer({ mapClaims })] })).toEqual([NO_MAPPING])
      })
    }
  })

  describe('the numbers', () => {
    for (const clockSkewMs of [-1, 300001, 1.5, '60000', null]) {
      it(`refuses a clock tolerance of ${JSON.stringify(clockSkewMs)}`, () => {
        expect(problems({ issuers: [issuer()], clockSkewMs })).toEqual([NO_SKEW])
      })
    }

    for (const clockSkewMs of [0, 300000]) {
      it(`accepts a clock tolerance of ${clockSkewMs}`, () => {
        expect(problems({ issuers: [issuer()], clockSkewMs })).toBeNull()
      })
    }

    it('refuses key set options that are no object', () => {
      expect(problems({ issuers: [issuer()], keySets: 'fast' })).toEqual(['"keySets" must be an object.'])
    })

    it('refuses an option it does not know, such as a clock tolerance under a mistyped name', () => {
      expect(problems({ issuers: [issuer()], clockSkew: 0 })).toEqual(['"clockSkew" is not an option.'])
    })

    it('refuses a member of an issuer it does not know, such as the algorithms under a mistyped name', () => {
      expect(problems({ issuers: [issuer(), issuer({ issuer: 'https://other.example', algorithm: ['ES256'] })] })).toEqual([
        '"issuers[1].algorithm" is not an option.',
      ])
    })

    it('refuses a number of the key set cache under a mistyped name', () => {
      expect(problems({ issuers: [issuer()], keySets: { coolDownMs: 1000 } })).toEqual(['"keySets.coolDownMs" is not an option.'])
    })

    it('lists a member that is no option after the problems of the known ones', () => {
      expect(problems({ issuers: [issuer()], clockSkew: 0, clockSkewMs: -1, keySets: { timeoutMs: 1, timeout: 1 } })).toEqual([
        '"clockSkewMs" must be an integer between 0 and 300000.',
        '"keySets.timeoutMs" must be an integer between 100 and 30000.',
        '"keySets.timeout" is not an option.',
        '"clockSkew" is not an option.',
      ])
    })

    it('takes a number of the key set cache set to undefined as left out', () => {
      expect(problems({ issuers: [issuer()], keySets: { cooldownMs: undefined, refreshMs: undefined } })).toBeNull()
    })

    it('refuses each number of the key set cache outside its bounds', () => {
      expect(
        problems({
          issuers: [issuer()],
          keySets: { cooldownMs: 999, refreshMs: 86400001, maxStaleMs: 604800001, timeoutMs: 99, maxBytes: 1023 },
        })
      ).toEqual([
        '"keySets.cooldownMs" must be an integer between 1000 and 3600000.',
        '"keySets.refreshMs" must be an integer between "keySets.cooldownMs" and 86400000.',
        '"keySets.maxStaleMs" must be an integer between "keySets.refreshMs" and 604800000.',
        '"keySets.timeoutMs" must be an integer between 100 and 30000.',
        '"keySets.maxBytes" must be an integer between 1024 and 1048576.',
      ])
    })

    it('refuses a refresh shorter than the cooldown', () => {
      expect(problems({ issuers: [issuer()], keySets: { cooldownMs: 60000, refreshMs: 59999 } })).toEqual([
        '"keySets.refreshMs" must be an integer between "keySets.cooldownMs" and 86400000.',
      ])
    })

    it('refuses a stale limit shorter than the refresh', () => {
      expect(problems({ issuers: [issuer()], keySets: { refreshMs: 600000, maxStaleMs: 599999 } })).toEqual([
        '"keySets.maxStaleMs" must be an integer between "keySets.refreshMs" and 604800000.',
      ])
    })

    it('accepts the bounds of the key set cache themselves', () => {
      expect(
        problems({ issuers: [issuer()], keySets: { cooldownMs: 1000, refreshMs: 1000, maxStaleMs: 1000, timeoutMs: 100, maxBytes: 1024 } })
      ).toBeNull()
    })
  })

  describe('the clock', () => {
    it('refuses a clock that does not read Unix time', () => {
      let thrown: unknown
      try {
        createTokenVerifier({ issuers: [issuer()] } as unknown as TokenVerifierOptions, { clock: { ...handClock(), now: () => 5000 } })
      } catch (error) {
        thrown = error
      }
      expect((thrown as Error).message).toBe('Invalid createTokenVerifier options:\n  - "clock.now()" must be Unix time in milliseconds.')
    })
  })

  describe('several problems at once', () => {
    it('lists every problem in the stated order', () => {
      expect(
        problems({
          issuers: [
            issuer({
              issuer: 'https://Issuer.Example',
              jwksUri: 'http://issuer.example/jwks',
              audience: '',
              algorithms: [],
              types: [],
              mapClaims: null,
            }),
            issuer(),
            issuer({ mapClaims: 'map' }),
          ],
          clockSkewMs: -1,
          keySets: { timeoutMs: 1 },
        })
      ).toEqual([
        NO_ISSUER,
        NO_JWKS,
        NO_AUDIENCE,
        NO_ALGORITHMS,
        NO_TYPES,
        NO_MAPPING,
        '"issuers[2].issuer" must not repeat the issuer of another entry.',
        '"issuers[2].mapClaims" must be a function.',
        NO_SKEW,
        '"keySets.timeoutMs" must be an integer between 100 and 30000.',
      ])
    })

    it('holds nothing of a value that was given', () => {
      const marker = 'marker-value-given'
      const lines = problems({
        issuers: [
          issuer({
            issuer: `https://${marker}.Example`,
            jwksUri: `http://${marker}/jwks`,
            audience: `${marker} x`,
            algorithms: [marker],
            types: [marker],
          }),
        ],
        clockSkewMs: marker,
        keySets: { cooldownMs: marker },
      }) as string[]
      expect(lines.filter((line) => line.includes(marker))).toEqual([])
    })
  })
})
