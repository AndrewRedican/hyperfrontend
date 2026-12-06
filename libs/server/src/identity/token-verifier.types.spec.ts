import type { HandClock } from '../service/__test-utils__/hand-clock'
import type { ScriptedFetch } from './__test-utils__/scripted-fetch'
import type { TokenType } from './token-verifier'
import type { TokenAlgorithm, TokenVerifier } from './types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { rsaPair } from './__test-utils__/keys'
import { recordingContext } from './__test-utils__/requests'
import { jsonAnswer, scriptedFetch } from './__test-utils__/scripted-fetch'
import { keySet } from './__test-utils__/tokens'
import { ISSUER_A, ISSUER_B, JWKS_A, JWKS_B, KEY_A, KEY_B, keysOfA, settled, tokenOf } from './__test-utils__/verifier-bench'
import { createTokenVerifier } from './token-verifier'

const ES256 = { alg: 'ES256', kid: 'a1' }

// note: What an id token of a browser application carries when its client id is the audience of the API: a plain type, a nonce and the client as authorised party.
const ID_TOKEN_CLAIMS = { nonce: 'n-0S6_WzA2Mj', azp: 'reports', auth_time: 1700000000, at_hash: '77QmUPtjPfzWtF2AnpK9RQ' }

// note: What a back-channel logout token carries: the logout event and the session it ends, under a header that may name no type.
const LOGOUT_TOKEN_CLAIMS = { events: { 'http://schemas.openid.net/event/backchannel-logout': {} }, sid: 's-08a5019c' }

/** What a spec says about issuer A; a member left out is left out of the entry. */
interface IssuerListing {
  /** The kinds of token issuer A lists. */
  readonly types?: readonly TokenType[]
  /** The algorithms issuer A lists. */
  readonly algorithms?: readonly TokenAlgorithm[]
}

/**
 * Builds a verifier of issuer A for the audience `reports`, and of issuer B, which lists no types, over a scripted provider on a hand clock.
 *
 * @param listing - What issuer A lists; nothing when omitted.
 * @returns The verifier, the clock and the provider.
 */
const benchOf = (listing: IssuerListing = {}): { verifier: TokenVerifier; clock: HandClock; provider: ScriptedFetch } => {
  const clock = handClock()
  const provider = scriptedFetch([], (call) => (call.url === JWKS_A ? keysOfA() : jsonAnswer(200, keySet([{ kid: 'b1', pair: KEY_B }]))))
  const mapClaims = (claims: Readonly<Record<string, unknown>>) => ({
    subject: claims['sub'] as string,
    tenant: 'acme',
    roles: [],
    scopes: null,
  })
  const verifier = createTokenVerifier(
    {
      issuers: [
        { issuer: ISSUER_A, audience: 'reports', jwksUri: JWKS_A, ...listing, mapClaims },
        { issuer: ISSUER_B, audience: 'reports', jwksUri: JWKS_B, mapClaims },
      ],
    },
    { clock, http: provider.http }
  )
  return { verifier, clock, provider }
}

describe('createTokenVerifier, the token types of an issuer', () => {
  describe('an issuer that lists at+jwt', () => {
    it('refuses an id token of the issuer whose audience is the configured one', async () => {
      const { verifier, clock } = benchOf({ types: ['at+jwt'] })
      const token = tokenOf(clock, { ...ES256, typ: 'JWT' }, ID_TOKEN_CLAIMS, KEY_A)
      expect(await settled(verifier.verify(token, recordingContext()))).toBe('token-type')
    })

    it('refuses a token whose header names no type, as a logout token may', async () => {
      const { verifier, clock } = benchOf({ types: ['at+jwt'] })
      const token = tokenOf(clock, ES256, LOGOUT_TOKEN_CLAIMS, KEY_A)
      expect(await settled(verifier.verify(token, recordingContext()))).toBe('token-type')
    })

    for (const typ of ['at+jwt', 'AT+JWT', 'application/at+jwt', 'Application/AT+JWT']) {
      it(`verifies an access token whose header says ${typ}`, async () => {
        const { verifier, clock } = benchOf({ types: ['at+jwt'] })
        expect(await settled(verifier.verify(tokenOf(clock, { ...ES256, typ }, {}, KEY_A), recordingContext()))).toBe('ok')
      })
    }

    it('refuses the media type of a plain token', async () => {
      const { verifier, clock } = benchOf({ types: ['at+jwt'] })
      const token = tokenOf(clock, { ...ES256, typ: 'application/jwt' }, {}, KEY_A)
      expect(await settled(verifier.verify(token, recordingContext()))).toBe('token-type')
    })

    it('fetches no key for a token of another type', async () => {
      const { verifier, clock, provider } = benchOf({ types: ['at+jwt'] })
      await verifier.verify(tokenOf(clock, { ...ES256, typ: 'JWT' }, {}, KEY_A), recordingContext())
      expect(provider.calls).toEqual([])
    })

    it('refuses a forged token of another type by its type, before its signature is judged', async () => {
      const { verifier, clock } = benchOf({ types: ['at+jwt'] })
      const token = tokenOf(clock, { ...ES256, typ: 'JWT' }, {}, KEY_B)
      expect(await settled(verifier.verify(token, recordingContext()))).toBe('token-type')
    })

    it('still refuses a forged token of the listed type by its signature', async () => {
      const { verifier, clock } = benchOf({ types: ['at+jwt'] })
      const token = tokenOf(clock, { ...ES256, typ: 'at+jwt' }, {}, KEY_B)
      expect(await settled(verifier.verify(token, recordingContext()))).toBe('token-signature')
    })

    it('refuses an algorithm the issuer does not list before it reads the type', async () => {
      const { verifier, clock } = benchOf({ types: ['at+jwt'], algorithms: ['ES256'] })
      const token = tokenOf(clock, { alg: 'RS256', kid: 'r1', typ: 'JWT' }, {}, rsaPair())
      expect(await settled(verifier.verify(token, recordingContext()))).toBe('token-algorithm')
    })

    it('leaves the tokens of another issuer, which lists no types, as they are', async () => {
      const { verifier, clock } = benchOf({ types: ['at+jwt'] })
      const token = tokenOf(clock, { alg: 'ES256', kid: 'b1' }, { iss: ISSUER_B }, KEY_B)
      expect(await settled(verifier.verify(token, recordingContext()))).toBe('ok')
    })
  })

  describe('an issuer that lists jwt', () => {
    for (const typ of ['JWT', 'jwt', 'application/jwt']) {
      it(`verifies a token whose header says ${typ}`, async () => {
        const { verifier, clock } = benchOf({ types: ['jwt'] })
        expect(await settled(verifier.verify(tokenOf(clock, { ...ES256, typ }, {}, KEY_A), recordingContext()))).toBe('ok')
      })
    }

    it('refuses a token whose header says at+jwt', async () => {
      const { verifier, clock } = benchOf({ types: ['jwt'] })
      expect(await settled(verifier.verify(tokenOf(clock, { ...ES256, typ: 'at+jwt' }, {}, KEY_A), recordingContext()))).toBe('token-type')
    })

    it('refuses a token whose header names no type', async () => {
      const { verifier, clock } = benchOf({ types: ['jwt'] })
      expect(await settled(verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext()))).toBe('token-type')
    })
  })

  describe('an issuer that lists both', () => {
    for (const typ of ['JWT', 'at+jwt']) {
      it(`verifies a token whose header says ${typ}`, async () => {
        const { verifier, clock } = benchOf({ types: ['jwt', 'at+jwt'] })
        expect(await settled(verifier.verify(tokenOf(clock, { ...ES256, typ }, {}, KEY_A), recordingContext()))).toBe('ok')
      })
    }

    it('refuses a token whose header names no type, which an issuer that lists nothing accepts', async () => {
      const { verifier, clock } = benchOf({ types: ['jwt', 'at+jwt'] })
      expect(await settled(verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext()))).toBe('token-type')
    })

    it('refuses a type the tier does not know', async () => {
      const { verifier, clock } = benchOf({ types: ['jwt', 'at+jwt'] })
      const token = tokenOf(clock, { ...ES256, typ: 'logout+jwt' }, LOGOUT_TOKEN_CLAIMS, KEY_A)
      expect(await settled(verifier.verify(token, recordingContext()))).toBe('token-type')
    })
  })

  describe('an issuer that lists nothing', () => {
    it('verifies an id token of the issuer whose audience is the configured one', async () => {
      const { verifier, clock } = benchOf()
      const token = tokenOf(clock, { ...ES256, typ: 'JWT' }, ID_TOKEN_CLAIMS, KEY_A)
      expect(await settled(verifier.verify(token, recordingContext()))).toBe('ok')
    })

    it('verifies a token whose header names no type', async () => {
      const { verifier, clock } = benchOf()
      const token = tokenOf(clock, ES256, LOGOUT_TOKEN_CLAIMS, KEY_A)
      expect(await settled(verifier.verify(token, recordingContext()))).toBe('ok')
    })

    it('verifies a token whose header says at+jwt', async () => {
      const { verifier, clock } = benchOf()
      expect(await settled(verifier.verify(tokenOf(clock, { ...ES256, typ: 'at+jwt' }, {}, KEY_A), recordingContext()))).toBe('ok')
    })

    it('takes types set to undefined as left out', async () => {
      const { verifier, clock } = benchOf({ types: undefined } as IssuerListing)
      expect(await settled(verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext()))).toBe('ok')
    })
  })

  it('keeps the kinds it was built with when the list it was given changes afterwards', async () => {
    const types: TokenType[] = ['at+jwt']
    const { verifier, clock } = benchOf({ types })
    types.push('jwt')
    expect(await settled(verifier.verify(tokenOf(clock, { ...ES256, typ: 'JWT' }, {}, KEY_A), recordingContext()))).toBe('token-type')
  })
})
