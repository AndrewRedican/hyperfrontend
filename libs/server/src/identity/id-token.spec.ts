import type { HandClock } from '../service/__test-utils__/hand-clock'
import type { TestKeyPair } from './__test-utils__/keys'
import type { ScriptedFetch, ScriptStep } from './__test-utils__/scripted-fetch'
import type { IdTokenExpectation } from './id-token'
import type { KeySource } from './jwks'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { ecPair, rsaPair } from './__test-utils__/keys'
import { recordingContext } from './__test-utils__/requests'
import { jsonAnswer, scriptedFetch } from './__test-utils__/scripted-fetch'
import { keySet, signToken, tokenTimes } from './__test-utils__/tokens'
import { idClaimsRefusal, readIdToken } from './id-token'
import { keySource } from './jwks'
import { resolveDocumentOptions } from './remote-document'

/** The keys of a provider on a hand clock. */
interface Bench {
  /** The clock tokens are judged on. */
  readonly clock: HandClock
  /** The scripted provider that serves the key set. */
  readonly provider: ScriptedFetch
  /** The provider's keys. */
  readonly keys: KeySource
}

const ISSUER = 'https://idp.example'
const NONCE = 'n-0S6_WzA2Mj-ABCDEFGHI'
const EC = ecPair('id-token-provider')
const OTHER = ecPair('id-token-another-provider')
const EXPECTED: IdTokenExpectation = {
  issuer: ISSUER,
  clientId: 'reports',
  algorithms: ['RS256', 'ES256'],
  nonce: NONCE,
  clockSkewMs: 60000,
}

/**
 * Builds the key set a sound provider publishes: its P-256 key under `p1` and its RSA key under `r1`.
 *
 * @returns The answer of the key set's address.
 */
const published = (): ScriptStep =>
  jsonAnswer(
    200,
    keySet([
      { kid: 'p1', pair: EC },
      { kid: 'r1', pair: rsaPair() },
    ])
  )

/**
 * Builds the keys of a provider over a scripted fetch.
 *
 * @param steps - The provider's script; one sound key set when omitted.
 * @returns The clock, the provider and the keys.
 */
const bench = (steps: readonly ScriptStep[] = [published()]): Bench => {
  const clock = handClock()
  const provider = scriptedFetch(steps)
  const keys = keySource({ url: 'https://idp.example/jwks', options: resolveDocumentOptions(undefined), http: provider.http, clock })
  return { clock, provider, keys }
}

/**
 * Builds the claims of a sound id token.
 *
 * @param overrides - Claims that replace the sound ones; a claim overridden with `undefined` is left out.
 * @param now - The clock's reading the times are taken from.
 * @returns The payload a sound provider would sign.
 */
const claimsOf = (overrides: Record<string, unknown> = {}, now = 1700000000000): Record<string, unknown> => ({
  iss: ISSUER,
  sub: 'u-1',
  aud: 'reports',
  ...tokenTimes(now),
  nonce: NONCE,
  ...overrides,
})

/**
 * Signs an id token and has it read against a provider's keys.
 *
 * @param overrides - Claims that replace the sound ones.
 * @param header - Header members that replace the sound ones.
 * @param pair - The pair the token is signed with.
 * @param setup - The keys and the clock; a fresh sound provider when omitted.
 * @param expected - What the token must say.
 * @returns The claims of an accepted token, or the code of a refused one, or the status and code of a rejection.
 */
const read = async (
  overrides: Record<string, unknown> = {},
  header: Record<string, unknown> = {},
  pair: TestKeyPair = EC,
  setup: Bench = bench(),
  expected: IdTokenExpectation = EXPECTED
): Promise<unknown> => {
  const token = signToken({ alg: 'ES256', kid: 'p1', typ: 'JWT', ...header }, claimsOf(overrides, setup.clock.now()), pair.privateKey)
  return readIdToken(token, expected, setup.keys, setup.clock, recordingContext()).then(
    (verdict) => (verdict.ok === false ? verdict.code : verdict.claims),
    (error: { status: number; code: string }) => ({ status: error.status, code: error.code })
  )
}

/**
 * Signs a sound id token of an exact length, by growing a claim that means nothing and, where base64url cannot reach the length, a header member nothing reads.
 *
 * @param length - The number of characters the token must have.
 * @returns The token.
 */
const sized = (length: number): string => {
  for (const filler of ['', 'a', 'aa', 'aaa']) {
    const header = { alg: 'ES256', kid: 'p1', typ: 'JWT', filler }
    const least = signToken(header, claimsOf({ pad: '' }), EC.privateKey).length
    // how: three characters of a claim are four of base64url, so the search starts a little below the length asked for
    for (let pad = Math.floor(((length - least) * 3) / 4) - 8; pad < length; pad += 1) {
      const token = signToken(header, claimsOf({ pad: 'p'.repeat(pad) }), EC.privateKey)
      if (token.length === length) {
        return token
      }
      if (token.length > length) {
        break
      }
    }
  }
  return ''
}

describe('readIdToken', () => {
  it('accepts a sound ES256 token and hands back its claims', async () => {
    expect(await read()).toEqual(claimsOf())
  })

  it('accepts a sound RS256 token', async () => {
    expect(await read({}, { alg: 'RS256', kid: 'r1' }, rsaPair())).toEqual(claimsOf())
  })

  it('freezes the claims all the way down', async () => {
    const claims = (await read({ groups: ['admin'], address: { country: 'CR' } })) as { groups: unknown; address: unknown }
    expect([Object.isFrozen(claims), Object.isFrozen(claims.groups), Object.isFrozen(claims.address)]).toEqual([true, true, true])
  })

  it('accepts a token without a typ and one whose typ is a media type', async () => {
    expect([await read({}, { typ: undefined }), await read({}, { typ: 'application/jwt' })]).toEqual([claimsOf(), claimsOf()])
  })

  it('accepts a valid token of more than 8192 characters, which a bearer token may not have', async () => {
    const groups = Array.from({ length: 400 }, (_, index) => `group-${index}-${'g'.repeat(20)}`)
    const token = signToken({ alg: 'ES256', kid: 'p1', typ: 'JWT' }, claimsOf({ groups }), EC.privateKey)
    const { keys, clock } = bench()
    const verdict = await readIdToken(token, EXPECTED, keys, clock, recordingContext())
    expect({ longer: token.length > 8192, ok: verdict.ok }).toEqual({ longer: true, ok: true })
  })

  it('accepts a valid token of exactly 32768 characters and refuses a valid one of 32769 as malformed', async () => {
    const { keys, clock } = bench()
    const verdicts = [
      await readIdToken(sized(32768), EXPECTED, keys, clock, recordingContext()),
      await readIdToken(sized(32769), EXPECTED, keys, clock, recordingContext()),
    ]
    expect([sized(32768).length, verdicts[0]?.ok, sized(32769).length, verdicts[1]]).toEqual([
      32768,
      true,
      32769,
      { ok: false, code: 'token-malformed' },
    ])
  })

  it.each([
    ['no text', 7],
    ['nothing', undefined],
    ['an empty text', ''],
    ['two segments', 'aGVhZA.Ym9keQ'],
  ])('refuses %s as malformed', async (_label, token) => {
    const { keys, clock } = bench()
    expect(await readIdToken(token, EXPECTED, keys, clock, recordingContext())).toEqual({ ok: false, code: 'token-malformed' })
  })

  it('freezes a refusal', async () => {
    const { keys, clock } = bench()
    expect(Object.isFrozen(await readIdToken('', EXPECTED, keys, clock, recordingContext()))).toBe(true)
  })

  it.each([['at+jwt'], ['application/at+jwt'], ['logout+jwt'], ['JWS']])('refuses a token whose typ is %s', async (typ) => {
    expect(await read({}, { typ })).toBe('token-type')
  })

  it.each([['none'], ['HS256'], ['RS512'], ['PS256']])('refuses a token whose algorithm is %s', async (alg) => {
    expect(await read({}, { alg })).toBe('token-algorithm')
  })

  it('refuses a token under an algorithm the relying party does not list, before any key is fetched', async () => {
    const setup = bench()
    const verdict = await read({}, {}, EC, setup, { ...EXPECTED, algorithms: ['RS256'] })
    expect([verdict, setup.provider.calls.length]).toEqual(['token-algorithm', 0])
  })

  it("refuses a token signed by another provider's key under this provider's key id", async () => {
    expect(await read({}, {}, OTHER)).toBe('token-signature')
  })

  it('refuses a token whose key id the provider does not publish, after one more fetch', async () => {
    const setup = bench([published(), published()])
    await read({}, {}, EC, setup)
    setup.clock.shift(30000)
    expect([await read({}, { kid: 'p9' }, OTHER, setup), setup.provider.calls.length]).toEqual(['token-key-unknown', 2])
  })

  it('accepts a token whose key id a refetch of the key set finds', async () => {
    const rotated = ecPair('id-token-rotated')
    const setup = bench([published(), jsonAnswer(200, keySet([{ kid: 'p2', pair: rotated }]))])
    await read({}, {}, EC, setup)
    setup.clock.shift(30000)
    expect(await read({}, { kid: 'p2' }, rotated, setup)).toEqual(claimsOf({}, setup.clock.now()))
  })

  it('rejects 503 when the key set cannot be reached', async () => {
    expect(await read({}, {}, EC, bench([new Error('down')]))).toEqual({ status: 503, code: 'identity-unavailable' })
  })

  it('refuses a token whose payload was changed after it was signed', async () => {
    const { keys, clock } = bench()
    const [head, , signature] = signToken({ alg: 'ES256', kid: 'p1' }, claimsOf(), EC.privateKey).split('.')
    const forged = `${head}.${Buffer.from(JSON.stringify(claimsOf({ sub: 'u-2' }))).toString('base64url')}.${signature}`
    expect(await readIdToken(forged, EXPECTED, keys, clock, recordingContext())).toEqual({ ok: false, code: 'token-signature' })
  })

  it.each([
    ['without an exp', { exp: undefined }, 'token-claims'],
    ['whose exp is a text', { exp: '1700000300' }, 'token-claims'],
    ['whose iat is a text', { iat: '1700000000' }, 'token-claims'],
    ['whose aud is a number', { aud: 7 }, 'token-claims'],
    ['whose aud is an empty list', { aud: [] }, 'token-claims'],
    ['that expired exactly the clock tolerance ago', { exp: 1700000000 - 60 }, 'token-expired'],
    ['issued further in the future than the clock tolerance', { iat: 1700000000 + 61 }, 'token-not-yet-valid'],
    ['not valid before a moment beyond the clock tolerance', { nbf: 1700000000 + 61 }, 'token-not-yet-valid'],
  ])('refuses a token %s', async (_label, overrides, code) => {
    expect(await read(overrides)).toBe(code)
  })

  it('accepts a token that expired less than the clock tolerance ago', async () => {
    expect(await read({ exp: 1700000000 - 59 })).toEqual(expect.objectContaining({ sub: 'u-1' }))
  })

  it('judges the times on the clock it was given', async () => {
    const setup = bench()
    setup.clock.shift(3600000)
    const token = signToken({ alg: 'ES256', kid: 'p1' }, claimsOf({}, 1700000000000), EC.privateKey)
    expect(await readIdToken(token, EXPECTED, setup.keys, setup.clock, recordingContext())).toEqual({ ok: false, code: 'token-expired' })
  })

  it('applies the clock tolerance it was given', async () => {
    expect(await read({ exp: 1700000000 - 59 }, {}, EC, bench(), { ...EXPECTED, clockSkewMs: 0 })).toBe('token-expired')
  })

  it.each([
    ['of another issuer', { iss: 'https://other.example' }, 'token-issuer-unknown'],
    ['whose nonce is that of another sign-in', { nonce: 'n-another-sign-in-0000' }, 'token-claims'],
    ['without a nonce', { nonce: undefined }, 'token-claims'],
    ['made for another client', { aud: 'billing' }, 'token-audience'],
  ])('refuses a correctly signed token %s', async (_label, overrides, code) => {
    expect(await read(overrides)).toBe(code)
  })
})

describe('idClaimsRefusal', () => {
  /**
   * Judges the claims of a token whose signature and times have passed.
   *
   * @param overrides - Claims that replace the sound ones.
   * @returns The code of the check that failed, or `null`.
   */
  const judged = (overrides: Record<string, unknown> = {}): string | null => idClaimsRefusal(claimsOf(overrides), EXPECTED)

  it('passes the claims of a sound token', () => {
    expect(judged()).toBeNull()
  })

  it.each([
    ['another issuer', 'https://other.example'],
    ['the issuer with a trailing slash', 'https://idp.example/'],
    ['the issuer without its scheme', 'idp.example'],
    ['no issuer', undefined],
    ['a list that holds the issuer', [ISSUER]],
  ])('refuses %s as an unknown issuer', (_label, iss) => {
    expect(judged({ iss })).toBe('token-issuer-unknown')
  })

  it.each([
    ['no sub', undefined],
    ['an empty sub', ''],
    ['a sub of 256 characters', 's'.repeat(256)],
    ['a sub that is a number', 7],
  ])('refuses %s', (_label, sub) => {
    expect(judged({ sub })).toBe('token-claims')
  })

  it('accepts a sub of 255 characters', () => {
    expect(judged({ sub: 's'.repeat(255) })).toBeNull()
  })

  it.each([
    ['an audience that is another client', { aud: 'billing' }],
    ['a list of audiences without the client', { aud: ['billing', 'mail'] }],
    ['two audiences, the client among them, and no azp', { aud: ['reports', 'billing'] }],
    ['two audiences and the azp of another client', { aud: ['reports', 'billing'], azp: 'billing' }],
    ['one audience and the azp of another client', { azp: 'billing' }],
    ['one audience in a list and the azp of another client', { aud: ['reports'], azp: 'billing' }],
    ['an azp that is null', { azp: null }],
    ['an azp that is a list holding the client', { azp: ['reports'] }],
  ])('refuses %s', (_label, overrides) => {
    expect(judged(overrides)).toBe('token-audience')
  })

  it.each([
    ['the client as the one audience', { aud: 'reports' }],
    ['a list that holds only the client', { aud: ['reports'] }],
    ['a list that holds only the client, twice', { aud: ['reports', 'reports'], azp: 'reports' }],
    ['one audience and the client as azp', { azp: 'reports' }],
    ['two audiences and the client as azp', { aud: ['billing', 'reports'], azp: 'reports' }],
  ])('accepts %s', (_label, overrides) => {
    expect(judged(overrides)).toBeNull()
  })

  it.each([
    ['no iat', { iat: undefined }],
    ['no nonce', { nonce: undefined }],
    ['a nonce that is a number', { nonce: 7 }],
    ['a nonce that is a list holding the nonce', { nonce: [NONCE] }],
    ['another nonce of the same length', { nonce: 'n-0S6_WzA2Mj-ABCDEFGHJ' }],
    ['the nonce with a character more', { nonce: `${NONCE}A` }],
    ['an empty nonce', { nonce: '' }],
  ])('refuses %s', (_label, overrides) => {
    expect(judged(overrides)).toBe('token-claims')
  })

  it('names the issuer before the subject, the subject before the audience and the audience before the nonce', () => {
    expect([
      judged({ iss: 'x', sub: '', aud: 'billing', nonce: 'x' }),
      judged({ sub: '', aud: 'billing', nonce: 'x' }),
      judged({ aud: 'billing', nonce: 'x' }),
      judged({ nonce: 'x' }),
    ]).toEqual(['token-issuer-unknown', 'token-claims', 'token-audience', 'token-claims'])
  })
})
