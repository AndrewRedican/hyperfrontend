import type { ReadJws } from './jws'
import { createHash } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { ecPair } from './__test-utils__/keys'
import { signToken, tokenTimes } from './__test-utils__/tokens'
import { audienceRefusal, claimsRefusal, credentialId } from './claims'
import { readJws } from './jws'

const SKEW = 60000

/**
 * Builds the claims of a token issued at the hand clock's start and good for five minutes.
 *
 * @param overrides - Claims that replace the sound ones; a claim overridden with `undefined` reads as left out.
 * @returns What the payload of such a token holds.
 */
const claimsWith = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  aud: 'reports',
  ...tokenTimes(handClock().now()),
  ...overrides,
})

/**
 * Judges sound claims some time after they were issued.
 *
 * @param elapsedMs - How far the clock has moved since the token was issued.
 * @param overrides - Claims that replace the sound ones.
 * @returns The failure code, or `null`.
 */
const judgedAfter = (elapsedMs: number, overrides: Record<string, unknown> = {}): string | null => {
  const clock = handClock()
  const claims = claimsWith(overrides)
  clock.shift(elapsedMs)
  return claimsRefusal(claims, clock.now(), SKEW)
}

describe('claimsRefusal', () => {
  it('passes a token within its lifetime', () => {
    expect(judgedAfter(1000)).toBeNull()
  })

  describe('the types of the claims', () => {
    for (const [label, overrides] of [
      ['exp left out', { exp: undefined }],
      ['exp as a string', { exp: '1700000300' }],
      ['exp as null', { exp: null }],
      ['an exp that is not finite', { exp: Infinity }],
      ['nbf as a string', { nbf: '1700000000' }],
      ['nbf as null', { nbf: null }],
      ['iat as a string', { iat: '1700000000' }],
      ['iat as a boolean', { iat: true }],
      ['aud left out', { aud: undefined }],
      ['aud as a number', { aud: 7 }],
      ['aud as an empty array', { aud: [] }],
      ['aud as an array that holds a number', { aud: ['reports', 7] }],
      ['aud as an object', { aud: { reports: true } }],
    ] as const) {
      it(`refuses ${label}`, () => {
        expect(judgedAfter(0, overrides)).toBe('token-claims')
      })
    }

    it('passes a token without nbf and without iat', () => {
      expect(judgedAfter(0, { nbf: undefined, iat: undefined })).toBeNull()
    })

    it('passes an audience written as an array of strings', () => {
      expect(judgedAfter(0, { aud: ['billing', 'reports'] })).toBeNull()
    })

    it('judges the types before the times', () => {
      expect(judgedAfter(86400000, { aud: 7 })).toBe('token-claims')
    })
  })

  describe('expiry', () => {
    it('passes one millisecond before the tolerance on exp ends', () => {
      expect(judgedAfter(300000 + SKEW - 1)).toBeNull()
    })

    it('refuses at the instant the tolerance on exp ends', () => {
      expect(judgedAfter(300000 + SKEW)).toBe('token-expired')
    })

    it('refuses long after expiry', () => {
      expect(judgedAfter(86400000)).toBe('token-expired')
    })

    it('holds expiry to the tolerance it is given and no other', () => {
      const claims = claimsWith()
      expect(claimsRefusal(claims, handClock().now() + 300000, 0)).toBe('token-expired')
    })

    it('judges expiry before a time in the future', () => {
      expect(judgedAfter(86400000, { nbf: 1800000000 })).toBe('token-expired')
    })
  })

  describe('times in the future', () => {
    for (const claim of ['nbf', 'iat']) {
      it(`passes ${claim} in the future by exactly the tolerance`, () => {
        expect(judgedAfter(0, { [claim]: 1700000060, exp: 1700000600 })).toBeNull()
      })

      it(`refuses ${claim} in the future by a millisecond more than the tolerance`, () => {
        expect(judgedAfter(-1, { [claim]: 1700000060, exp: 1700000600 })).toBe('token-not-yet-valid')
      })

      it(`refuses ${claim} far in the future`, () => {
        expect(judgedAfter(0, { [claim]: 1800000000, exp: 1800000600 })).toBe('token-not-yet-valid')
      })

      it(`passes ${claim} in the past`, () => {
        expect(judgedAfter(0, { [claim]: 1600000000 })).toBeNull()
      })
    }
  })
})

describe('audienceRefusal', () => {
  it('passes an audience that is the one expected', () => {
    expect(audienceRefusal({ aud: 'reports' }, 'reports')).toBeNull()
  })

  it('passes an array that holds the one expected', () => {
    expect(audienceRefusal({ aud: ['billing', 'reports'] }, 'reports')).toBeNull()
  })

  it('refuses another audience', () => {
    expect(audienceRefusal({ aud: 'billing' }, 'reports')).toBe('token-audience')
  })

  it('refuses an array without the one expected', () => {
    expect(audienceRefusal({ aud: ['billing', 'reports-staging'] }, 'reports')).toBe('token-audience')
  })

  it('compares exactly: a prefix, another case and a trailing slash are other audiences', () => {
    expect(['report', 'Reports', 'reports/'].map((aud) => audienceRefusal({ aud }, 'reports'))).toEqual([
      'token-audience',
      'token-audience',
      'token-audience',
    ])
  })

  it('refuses a token without an audience', () => {
    expect(audienceRefusal({}, 'reports')).toBe('token-audience')
  })
})

describe('credentialId', () => {
  const INPUT = 'eyJhbGciOiJFUzI1NiJ9.e30'
  const DIGEST_ID = `s256.${createHash('sha256').update(INPUT).digest('base64url')}`

  it('takes a plain jti as the id', () => {
    expect(credentialId({ jti: 'tok-7f3a' }, INPUT)).toBe('tok-7f3a')
  })

  it('takes a jti of 128 characters as the id', () => {
    expect(credentialId({ jti: 'j'.repeat(128) }, INPUT)).toBe('j'.repeat(128))
  })

  it('takes the digest of the signing input for a jti of 129 characters', () => {
    expect(credentialId({ jti: 'j'.repeat(129) }, INPUT)).toBe(DIGEST_ID)
  })

  it('takes the digest of the signing input for a jti with a space', () => {
    expect(credentialId({ jti: 'tok 7f3a' }, INPUT)).toBe(DIGEST_ID)
  })

  it('takes the digest of the signing input for an empty jti', () => {
    expect(credentialId({ jti: '' }, INPUT)).toBe(DIGEST_ID)
  })

  it('takes the digest of the signing input for a jti that is no string', () => {
    expect(credentialId({ jti: 7 }, INPUT)).toBe(DIGEST_ID)
  })

  it('takes the digest of the signing input for a token without a jti', () => {
    expect(credentialId({}, INPUT)).toBe(DIGEST_ID)
  })

  it('gives a digest id of 48 characters, which fits the id of a credential', () => {
    expect(credentialId({}, INPUT)).toHaveLength(48)
  })

  it('gives two signatures over one signing input the same id, so a rewritten signature is no new credential', () => {
    const { privateKey } = ecPair('issuer-a')
    const claims = { iss: 'https://issuer.example', sub: 'u-1' }
    const tokens = [signToken({ alg: 'ES256' }, claims, privateKey), signToken({ alg: 'ES256' }, claims, privateKey)]
    const ids = tokens.map((token) => {
      const jws = readJws(token, 8192, ['jwt']) as ReadJws
      return credentialId(jws.claims, jws.signingInput)
    })
    expect({ sameToken: tokens[0] === tokens[1], sameId: ids[0] === ids[1] }).toEqual({ sameToken: false, sameId: true })
  })
})
