import type { HandClock } from '../service/__test-utils__/hand-clock'
import type { VerifiedToken } from './types'
import { createHash, createHmac, createPublicKey } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { ecPair, rsaPair } from './__test-utils__/keys'
import { recordingContext } from './__test-utils__/requests'
import { jsonAnswer } from './__test-utils__/scripted-fetch'
import { keySet, segment, signToken, tokenTimes } from './__test-utils__/tokens'
import { ISSUER_A, JWKS_A, KEY_A, KEY_B, settled, tokenOf, verifierBench } from './__test-utils__/verifier-bench'

const ES256 = { alg: 'ES256', kid: 'a1' }
const RS256 = { alg: 'RS256', kid: 'r1' }

// note: The order of the P-256 group: for a signature (r, s), (r, order - s) verifies as well.
const P256_ORDER = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551')

/**
 * Signs a sound ES256 token of issuer A of an exact length, by padding a claim and, where base64url has no text of the length needed, a header member nothing reads.
 *
 * @param clock - The clock the token's times are relative to.
 * @param length - The number of characters the token must have.
 * @returns The token.
 */
const signedOfLength = (clock: HandClock, length: number): string => {
  for (const header of [ES256, { ...ES256, pad: '' }, { ...ES256, pad: 'x' }, { ...ES256, pad: 'xx' }]) {
    const room = length - tokenOf(clock, header, { pad: '' }, KEY_A).length
    for (const trim of [0, 1, 2, 3]) {
      const candidate = tokenOf(clock, header, { pad: 'x'.repeat(Math.floor((room * 3) / 4) - trim) }, KEY_A)
      if (candidate.length === length) {
        return candidate
      }
    }
  }
  throw new Error('no token of that length')
}

/**
 * Rewrites the signature of an ES256 token into the other signature that verifies for the same signing input.
 *
 * @param token - A token with a valid ES256 signature.
 * @returns The same header and payload under a different, equally valid signature.
 */
const withOtherSignature = (token: string): string => {
  const dot = token.lastIndexOf('.')
  const signature = Buffer.from(token.slice(dot + 1), 'base64url')
  const s = P256_ORDER - BigInt(`0x${signature.subarray(32).toString('hex')}`)
  const rewritten = Buffer.concat([signature.subarray(0, 32), Buffer.from(s.toString(16).padStart(64, '0'), 'hex')])
  return `${token.slice(0, dot)}.${rewritten.toString('base64url')}`
}

describe('createTokenVerifier, a token it verifies', () => {
  it('maps a valid ES256 token to a principal with every member as specified', async () => {
    const { verifier, clock } = verifierBench()
    const token = tokenOf(clock, { ...ES256, typ: 'at+jwt' }, { jti: 'tok-7f3a' }, KEY_A)
    expect(await verifier.verify(token, recordingContext())).toStrictEqual({
      ok: true,
      principal: {
        issuer: ISSUER_A,
        subject: 'u-1',
        tenant: 'acme',
        roles: ['reader'],
        credential: { kind: 'bearer', id: 'tok-7f3a', scopes: null, via: null },
      },
    })
  })

  it('verifies a valid RS256 token', async () => {
    const { verifier, clock } = verifierBench()
    expect(await settled(verifier.verify(tokenOf(clock, RS256, {}, rsaPair()), recordingContext()))).toBe('ok')
  })

  it('verifies a token of the second issuer on that issuer own keys and mapping', async () => {
    const { verifier, clock } = verifierBench()
    const token = tokenOf(clock, { alg: 'ES256', kid: 'b1' }, { iss: 'https://b.example/', aud: 'reports-b', jti: 'b-1' }, KEY_B)
    expect(((await verifier.verify(token, recordingContext())) as VerifiedToken).principal).toEqual({
      issuer: 'https://b.example/',
      subject: 'u-1',
      tenant: 'b-tenant',
      roles: [],
      credential: { kind: 'bearer', id: 'b-1', scopes: ['reports:read'], via: null },
    })
  })

  it('names a token without a usable jti by the digest of its signing input', async () => {
    const { verifier, clock } = verifierBench()
    const token = tokenOf(clock, ES256, { jti: 'has a space' }, KEY_A)
    const digest = createHash('sha256')
      .update(token.slice(0, token.lastIndexOf('.')))
      .digest('base64url')
    expect(((await verifier.verify(token, recordingContext())) as VerifiedToken).principal.credential.id).toBe(`s256.${digest}`)
  })

  it('gives the other valid signature of one signing input the same credential id', async () => {
    const { verifier, clock } = verifierBench()
    const token = tokenOf(clock, ES256, {}, KEY_A)
    const verdicts = [
      await verifier.verify(token, recordingContext()),
      await verifier.verify(withOtherSignature(token), recordingContext()),
    ]
    const ids = verdicts.map((verdict) => (verdict as VerifiedToken).principal.credential.id)
    expect({ rewritten: withOtherSignature(token) !== token, same: ids[0] === ids[1], ids: ids.length }).toEqual({
      rewritten: true,
      same: true,
      ids: 2,
    })
  })

  it('freezes the verdict and the principal', async () => {
    const { verifier, clock } = verifierBench()
    const verdict = (await verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext())) as VerifiedToken
    expect(
      [verdict, verdict.principal, verdict.principal.roles, verdict.principal.credential].map((part) => Object.isFrozen(part))
    ).toEqual([true, true, true, true])
  })

  it('verifies a token that names no key id when one key of its type is published', async () => {
    const { verifier, clock } = verifierBench()
    expect(await settled(verifier.verify(tokenOf(clock, { alg: 'ES256' }, {}, KEY_A), recordingContext()))).toBe('ok')
  })

  it('verifies a bearer token of exactly 8192 characters', async () => {
    const { verifier, clock } = verifierBench()
    expect(await settled(verifier.verify(signedOfLength(clock, 8192), recordingContext()))).toBe('ok')
  })

  it('annotates and reports nothing for a token it verifies', async () => {
    const { verifier, clock } = verifierBench()
    const context = recordingContext()
    await verifier.verify(tokenOf(clock, ES256, {}, KEY_A), context)
    expect({ annotations: context.annotations, reports: context.reports }).toEqual({ annotations: [], reports: [] })
  })
})

describe('createTokenVerifier, a token it refuses', () => {
  it('refuses a bearer token of 8193 characters, although it is validly signed', async () => {
    const { verifier, clock } = verifierBench()
    expect(await settled(verifier.verify(signedOfLength(clock, 8193), recordingContext()))).toBe('token-malformed')
  })

  it('refuses a text that is no token', async () => {
    expect(await settled(verifierBench().verifier.verify('not.a.token', recordingContext()))).toBe('token-malformed')
  })

  it('refuses a valid token whose signature is spelled a second way', async () => {
    const { verifier, clock } = verifierBench()
    const token = tokenOf(clock, ES256, {}, KEY_A)
    // how: the last character of 64 bytes carries two bits no byte takes; setting one gives the same bytes another spelling
    const last = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'.indexOf(token.slice(-1))
    const respelled = `${token.slice(0, -1)}${'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[last + 1]}`
    expect(await settled(verifier.verify(respelled, recordingContext()))).toBe('token-malformed')
  })

  it('refuses a crit header although the token is validly signed', async () => {
    const { verifier, clock } = verifierBench()
    expect(await settled(verifier.verify(tokenOf(clock, { ...ES256, crit: ['exp'] }, {}, KEY_A), recordingContext()))).toBe(
      'token-malformed'
    )
  })

  it('refuses a token that asks for no signature', async () => {
    const { verifier, clock } = verifierBench()
    const unsigned = `${segment({ alg: 'none', kid: 'a1' })}.${segment({ iss: ISSUER_A, aud: 'reports', sub: 'admin', ...tokenTimes(clock.now()) })}.`
    expect(await settled(verifier.verify(unsigned, recordingContext()))).toBe('token-algorithm')
  })

  it('refuses an HS256 token keyed with the issuer public key', async () => {
    const { verifier, clock } = verifierBench()
    const secret = createPublicKey({ key: { ...rsaPair().jwk }, format: 'jwk' }).export({ type: 'spki', format: 'pem' })
    const input = `${segment({ alg: 'HS256', kid: 'r1' })}.${segment({ iss: ISSUER_A, aud: 'reports', sub: 'admin', ...tokenTimes(clock.now()) })}`
    const forged = `${input}.${createHmac('sha256', secret).update(input).digest('base64url')}`
    expect(await settled(verifier.verify(forged, recordingContext()))).toBe('token-algorithm')
  })

  it('refuses an RS256 token whose key id names a P-256 key', async () => {
    const { verifier, clock } = verifierBench()
    expect(await settled(verifier.verify(tokenOf(clock, { alg: 'RS256', kid: 'a1' }, {}, rsaPair()), recordingContext()))).toBe(
      'token-key-unknown'
    )
  })

  it('refuses an ES256 token whose key id names an RSA key', async () => {
    const { verifier, clock } = verifierBench()
    expect(await settled(verifier.verify(tokenOf(clock, { alg: 'ES256', kid: 'r1' }, {}, KEY_A), recordingContext()))).toBe(
      'token-key-unknown'
    )
  })

  it('refuses a token type that is no access token', async () => {
    const { verifier, clock } = verifierBench()
    expect(await settled(verifier.verify(tokenOf(clock, { ...ES256, typ: 'id+jwt' }, {}, KEY_A), recordingContext()))).toBe('token-type')
  })

  it('refuses a signature of a length its algorithm cannot produce', async () => {
    const { verifier, clock } = verifierBench()
    const token = tokenOf(clock, ES256, {}, KEY_A)
    const short = `${token.slice(0, token.lastIndexOf('.'))}.${Buffer.alloc(63, 1).toString('base64url')}`
    expect(await settled(verifier.verify(short, recordingContext()))).toBe('token-signature')
  })

  it('refuses a token whose payload was changed after it was signed', async () => {
    const { verifier, clock } = verifierBench()
    const [head, , tail] = tokenOf(clock, ES256, {}, KEY_A).split('.')
    const forged = `${head}.${segment({ iss: ISSUER_A, aud: 'reports', sub: 'admin', ...tokenTimes(clock.now()) })}.${tail}`
    expect(await settled(verifier.verify(forged, recordingContext()))).toBe('token-signature')
  })

  it('refuses a token signed by a key of the caller own making, whatever its header says about keys', async () => {
    const attacker = ecPair('attacker')
    const { verifier, clock, provider } = verifierBench()
    const header = { ...ES256, jwk: attacker.jwk, jku: 'https://attacker.example/jwks', x5u: 'https://attacker.example/cert' }
    const code = await settled(verifier.verify(tokenOf(clock, header, { sub: 'admin' }, attacker), recordingContext()))
    expect({ code, fetched: provider.calls.map((call) => call.url) }).toEqual({ code: 'token-signature', fetched: [JWKS_A] })
  })

  for (const [label, claims] of [
    ['an issuer nobody configured', { iss: 'https://c.example' }],
    ['the configured issuer with a trailing slash', { iss: `${ISSUER_A}/` }],
    ['the configured issuer in another case', { iss: 'https://A.example' }],
    ['an issuer that is no string', { iss: [ISSUER_A] }],
    ['no issuer', { iss: undefined }],
    ['a member of the object prototype as issuer', { iss: 'constructor' }],
  ] as const) {
    it(`refuses ${label}`, async () => {
      const { verifier, clock } = verifierBench()
      expect(await settled(verifier.verify(tokenOf(clock, ES256, claims, KEY_A), recordingContext()))).toBe('token-issuer-unknown')
    })
  }

  it('fetches no key set for a token of an unknown issuer', async () => {
    const { verifier, clock, provider } = verifierBench()
    await verifier.verify(tokenOf(clock, ES256, { iss: 'https://c.example' }, KEY_A), recordingContext())
    expect(provider.calls).toEqual([])
  })

  it('refuses a key id the issuer does not publish', async () => {
    const { verifier, clock } = verifierBench()
    expect(await settled(verifier.verify(tokenOf(clock, { alg: 'ES256', kid: 'a9' }, {}, KEY_A), recordingContext()))).toBe(
      'token-key-unknown'
    )
  })

  it('refuses a token that names no key id when several keys of its type are published', async () => {
    const twoKeys = keySet([
      { kid: 'a1', pair: KEY_A },
      { kid: 'a2', pair: ecPair('issuer-a-next') },
    ])
    const { verifier, clock } = verifierBench({ answer: () => jsonAnswer(200, twoKeys) })
    expect(await settled(verifier.verify(tokenOf(clock, { alg: 'ES256' }, {}, KEY_A), recordingContext()))).toBe('token-key-unknown')
  })

  it('refuses a key id the issuer publishes twice', async () => {
    const twice = keySet([
      { kid: 'a1', pair: KEY_A },
      { kid: 'a1', pair: ecPair('issuer-a-next') },
    ])
    const { verifier, clock } = verifierBench({ answer: () => jsonAnswer(200, twice) })
    expect(await settled(verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext()))).toBe('token-key-unknown')
  })

  it('fetches the key set once more for an unknown key id after the cooldown, and never again within it', async () => {
    const { verifier, clock, provider } = verifierBench()
    await verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext())
    clock.shift(30000)
    for (const kid of ['x1', 'x2', 'x3', 'x4', 'x5']) {
      await verifier.verify(tokenOf(clock, { alg: 'ES256', kid }, {}, KEY_A), recordingContext())
    }
    expect(provider.calls.map((call) => call.url)).toEqual([JWKS_A, JWKS_A])
  })

  it('refuses a token under a key with an exponent of 1, since such a key set has no usable key', async () => {
    const weak = keySet([{ kid: 'r1', pair: rsaPair() }], { exponentOne: true })
    const { verifier, clock } = verifierBench({ answer: () => jsonAnswer(200, weak) })
    expect(await settled(verifier.verify(tokenOf(clock, RS256, {}, rsaPair()), recordingContext()))).toEqual({
      status: 503,
      code: 'identity-unavailable',
    })
  })

  for (const [label, claims] of [
    ['no exp', { exp: undefined }],
    ['an exp that is a string', { exp: '1700000300' }],
    ['an nbf that is a string', { nbf: 'now' }],
    ['an iat that is null', { iat: null }],
    ['no audience', { aud: undefined }],
    ['an empty audience list', { aud: [] }],
  ] as const) {
    it(`refuses a validly signed token with ${label}`, async () => {
      const { verifier, clock } = verifierBench()
      expect(await settled(verifier.verify(tokenOf(clock, ES256, claims, KEY_A), recordingContext()))).toBe('token-claims')
    })
  }

  for (const [label, claims] of [
    ['another audience', { aud: 'billing' }],
    ['the audience of the other issuer', { aud: 'reports-b' }],
    ['a list without this audience', { aud: ['billing', 'reports-b'] }],
  ] as const) {
    it(`refuses a token for ${label}`, async () => {
      const { verifier, clock } = verifierBench()
      expect(await settled(verifier.verify(tokenOf(clock, ES256, claims, KEY_A), recordingContext()))).toBe('token-audience')
    })
  }

  it('verifies a token whose audience list holds this audience', async () => {
    const { verifier, clock } = verifierBench()
    expect(await settled(verifier.verify(tokenOf(clock, ES256, { aud: ['billing', 'reports'] }, KEY_A), recordingContext()))).toBe('ok')
  })

  it('annotates and reports nothing for a token it refuses', async () => {
    const { verifier, clock } = verifierBench()
    const context = recordingContext()
    await verifier.verify(tokenOf(clock, ES256, { aud: 'billing' }, KEY_A), context)
    expect({ annotations: context.annotations, reports: context.reports }).toEqual({ annotations: [], reports: [] })
  })

  it('freezes a refusal', async () => {
    expect(Object.isFrozen(await verifierBench().verifier.verify('x', recordingContext()))).toBe(true)
  })
})

describe('createTokenVerifier, the times of a token on the hand clock', () => {
  it('verifies one millisecond before the default tolerance on exp ends', async () => {
    const { verifier, clock } = verifierBench()
    const token = tokenOf(clock, ES256, {}, KEY_A)
    clock.shift(300000 + 59999)
    expect(await settled(verifier.verify(token, recordingContext()))).toBe('ok')
  })

  it('refuses at the instant the default tolerance on exp ends', async () => {
    const { verifier, clock } = verifierBench()
    const token = tokenOf(clock, ES256, {}, KEY_A)
    clock.shift(300000 + 60000)
    expect(await settled(verifier.verify(token, recordingContext()))).toBe('token-expired')
  })

  it('refuses at exp itself under a tolerance of zero', async () => {
    const { verifier, clock } = verifierBench({ clockSkewMs: 0 })
    const token = tokenOf(clock, ES256, {}, KEY_A)
    clock.shift(300000)
    expect(await settled(verifier.verify(token, recordingContext()))).toBe('token-expired')
  })

  for (const claim of ['nbf', 'iat']) {
    it(`verifies a token whose ${claim} is ahead by exactly the tolerance`, async () => {
      const { verifier, clock } = verifierBench()
      const token = tokenOf(clock, ES256, { [claim]: clock.now() / 1000 + 60, exp: clock.now() / 1000 + 600 }, KEY_A)
      expect(await settled(verifier.verify(token, recordingContext()))).toBe('ok')
    })

    it(`refuses a token whose ${claim} is ahead by a second more than the tolerance`, async () => {
      const { verifier, clock } = verifierBench()
      const token = tokenOf(clock, ES256, { [claim]: clock.now() / 1000 + 61, exp: clock.now() / 1000 + 600 }, KEY_A)
      expect(await settled(verifier.verify(token, recordingContext()))).toBe('token-not-yet-valid')
    })
  }

  it('reads the clock when the token is judged, so a token minted for later becomes valid when the clock gets there', async () => {
    const { verifier, clock } = verifierBench()
    const token = tokenOf(clock, ES256, { nbf: clock.now() / 1000 + 120, exp: clock.now() / 1000 + 600 }, KEY_A)
    const before = await settled(verifier.verify(token, recordingContext()))
    clock.shift(60000)
    expect({ before, after: await settled(verifier.verify(token, recordingContext())) }).toEqual({
      before: 'token-not-yet-valid',
      after: 'ok',
    })
  })

  it('judges the signature before the times, so a forged token never learns whether it would have expired', async () => {
    const { verifier, clock } = verifierBench()
    const token = signToken(ES256, { iss: ISSUER_A, aud: 'reports', sub: 'u-1', exp: 1 }, ecPair('attacker').privateKey)
    clock.shift(1000)
    expect(await settled(verifier.verify(token, recordingContext()))).toBe('token-signature')
  })
})
