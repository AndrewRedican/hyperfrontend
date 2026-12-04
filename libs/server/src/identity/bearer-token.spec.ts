import type { Principal, TokenVerdict, TokenVerifier } from './types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { httpError } from '../service/http-error'
import { recordingContext, requestFor } from './__test-utils__/requests'
import { KEY_A, tokenOf, verifierBench } from './__test-utils__/verifier-bench'
import { bearerToken } from './bearer-token'

const TOKEN = 'eyJhbGciOiJFUzI1NiJ9.e30.c2ln'

const PRINCIPAL: Principal = {
  issuer: 'https://issuer.example',
  subject: 'u-1',
  tenant: 'acme',
  roles: ['reader'],
  credential: { kind: 'bearer', id: 'tok-1', scopes: null, via: null },
}

/**
 * Builds a verifier that answers every token with one verdict and keeps what it was handed.
 *
 * @param verdict - What `verify` resolves with, or an error it rejects with.
 * @returns The verifier and the arguments of each call.
 */
const answering = (verdict: TokenVerdict | Error): { verifier: TokenVerifier; calls: unknown[][] } => {
  const calls: unknown[][] = []
  return {
    calls,
    verifier: {
      verify: (token, context) => {
        calls.push([token, context])
        return verdict instanceof Error ? Promise.reject(verdict) : Promise.resolve(verdict)
      },
    },
  }
}

/**
 * Builds a request that carries one `Authorization` header.
 *
 * @param authorization - The header's value.
 * @returns The request.
 */
const carrying = (authorization: string): ReturnType<typeof requestFor> => requestFor('GET', '/reports', { authorization })

describe('bearerToken', () => {
  it('is an explicit authenticator named bearer that reads Authorization', () => {
    const { name, ambient, authorization } = bearerToken(answering({ ok: false, code: 'token-expired' }).verifier)
    expect({ name, ambient, authorization }).toEqual({ name: 'bearer', ambient: false, authorization: true })
  })

  it('freezes the authenticator', () => {
    expect(Object.isFrozen(bearerToken(answering({ ok: false, code: 'token-expired' }).verifier))).toBe(true)
  })

  for (const value of [undefined, null, 'verifier', {}, { verify: 'no function' }]) {
    it(`throws a TypeError for a verifier that is ${JSON.stringify(value) ?? 'undefined'}`, () => {
      let thrown: unknown
      try {
        bearerToken(value as unknown as TokenVerifier)
      } catch (error) {
        thrown = error
      }
      expect({ type: thrown instanceof TypeError, message: (thrown as Error).message }).toEqual({
        type: true,
        message: 'Invalid bearerToken options:\n  - "verifier.verify" must be a function.',
      })
    })
  }

  describe('claims', () => {
    const authenticator = bearerToken(answering({ ok: false, code: 'token-expired' }).verifier)

    for (const header of [
      `Bearer ${TOKEN}`,
      `bearer ${TOKEN}`,
      `BEARER ${TOKEN}`,
      `Bearer   ${TOKEN}`,
      'Bearer a.b.c',
      'Bearer a-_.b-_.c-_',
    ]) {
      it(`claims "${header}"`, () => {
        expect(authenticator.claims(carrying(header))).toBe(true)
      })
    }

    for (const [label, header] of [
      ['another scheme', `Basic ${TOKEN}`],
      ['a registry token, which holds no dot', 'Bearer hfp_0123456789abcdefghij'],
      ['two segments', 'Bearer a.b'],
      ['four segments', 'Bearer a.b.c.d'],
      ['an empty signature', 'Bearer a.b.'],
      ['an empty header segment', 'Bearer .b.c'],
      ['a character outside base64url', 'Bearer a+.b.c'],
      ['padding', 'Bearer a=.b.c'],
      ['two tokens', `Bearer ${TOKEN} ${TOKEN}`],
      ['the scheme alone', 'Bearer'],
      ['a token without a scheme', TOKEN],
      ['a header of 8193 characters', `Bearer a.b.${'c'.repeat(8182)}`],
    ] as const) {
      it(`does not claim ${label}`, () => {
        expect(authenticator.claims(carrying(header))).toBe(false)
      })
    }

    it('does not claim a request without the header', () => {
      expect(authenticator.claims(requestFor('GET', '/reports'))).toBe(false)
    })

    it('does not claim a token in a query parameter or another header', () => {
      expect(authenticator.claims(requestFor('GET', `/reports?access_token=${TOKEN}`, { 'x-api-key': TOKEN }))).toBe(false)
    })

    it('calls the verifier for no claim', () => {
      const { verifier, calls } = answering({ ok: false, code: 'token-expired' })
      bearerToken(verifier).claims(carrying(`Bearer ${TOKEN}`))
      expect(calls).toEqual([])
    })
  })

  describe('read', () => {
    it('hands the verifier the credentials of the header and the context', async () => {
      const { verifier, calls } = answering({ ok: true, principal: PRINCIPAL })
      const context = recordingContext()
      await bearerToken(verifier).read(carrying(`Bearer   ${TOKEN}`), context)
      expect(calls).toEqual([[TOKEN, context]])
    })

    it('identifies the caller of a verified token', async () => {
      const reading = await bearerToken(answering({ ok: true, principal: PRINCIPAL }).verifier).read(
        carrying(`Bearer ${TOKEN}`),
        recordingContext()
      )
      expect(reading).toStrictEqual({ outcome: 'identified', principal: PRINCIPAL })
    })

    it('refuses a token the verifier turned down, with 401 and the verifier code', async () => {
      const reading = await bearerToken(answering({ ok: false, code: 'token-expired' }).verifier).read(
        carrying(`Bearer ${TOKEN}`),
        recordingContext()
      )
      expect(reading).toStrictEqual({ outcome: 'refused', status: 401, code: 'token-expired' })
    })

    it('lets the 503 of a key set that cannot be reached through', async () => {
      const failure = httpError(503, 'identity-unavailable')
      const pending = bearerToken(answering(failure).verifier).read(carrying(`Bearer ${TOKEN}`), recordingContext())
      expect(await Promise.resolve(pending).catch((error: unknown) => error)).toBe(failure)
    })

    it('refuses a request it would not have claimed, and never hands the verifier something that is no token', async () => {
      const { verifier, calls } = answering({ ok: true, principal: PRINCIPAL })
      const reading = await bearerToken(verifier).read(requestFor('GET', '/reports'), recordingContext())
      expect({ reading, calls }).toEqual({ reading: { outcome: 'refused', status: 401, code: 'token-malformed' }, calls: [] })
    })

    it('freezes its readings', async () => {
      const readings = [
        await bearerToken(answering({ ok: true, principal: PRINCIPAL }).verifier).read(carrying(`Bearer ${TOKEN}`), recordingContext()),
        await bearerToken(answering({ ok: false, code: 'token-expired' }).verifier).read(carrying(`Bearer ${TOKEN}`), recordingContext()),
        await bearerToken(answering({ ok: false, code: 'token-expired' }).verifier).read(requestFor('GET', '/'), recordingContext()),
      ]
      expect(readings.map((reading) => Object.isFrozen(reading))).toEqual([true, true, true])
    })
  })

  describe('with a real verifier', () => {
    it('identifies the caller of a signed token of a configured issuer', async () => {
      const { verifier, clock } = verifierBench()
      const token = tokenOf(clock, { alg: 'ES256', kid: 'a1' }, { jti: 'tok-1' }, KEY_A)
      expect(await bearerToken(verifier).read(carrying(`Bearer ${token}`), recordingContext())).toEqual({
        outcome: 'identified',
        principal: expect.objectContaining({ subject: 'u-1', credential: { kind: 'bearer', id: 'tok-1', scopes: null, via: null } }),
      })
    })

    it('refuses an expired token with 401 token-expired', async () => {
      const { verifier, clock } = verifierBench()
      const token = tokenOf(clock, { alg: 'ES256', kid: 'a1' }, {}, KEY_A)
      clock.shift(3600000)
      expect(await bearerToken(verifier).read(carrying(`Bearer ${token}`), recordingContext())).toEqual({
        outcome: 'refused',
        status: 401,
        code: 'token-expired',
      })
    })

    it('rejects with 503 when the issuer key set cannot be reached', async () => {
      const { verifier, clock } = verifierBench({ answer: () => Promise.reject(new Error('down')) })
      const pending = bearerToken(verifier).read(
        carrying(`Bearer ${tokenOf(clock, { alg: 'ES256', kid: 'a1' }, {}, KEY_A)}`),
        recordingContext()
      )
      expect(await Promise.resolve(pending).catch((error: { status: number; code: string }) => [error.status, error.code])).toEqual([
        503,
        'identity-unavailable',
      ])
    })
  })
})
