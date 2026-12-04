import type { ServiceRequest } from '../service/contract'
import type { ForwardedExpectation, ReadForwarded } from './forwarded-format'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { assertionId, FORWARDED_CALLER, forwardedPayload, signForwarded } from './__test-utils__/forwarded'
import { requestFor } from './__test-utils__/requests'
import { ringOf } from './__test-utils__/rings'
import { forwardedKeys, readForwarded, writeForwarded } from './forwarded-format'

const NOW = handClock().now()
const RING = ringOf('k2', 'k1')
const SKEW = 10000
const CALLER = FORWARDED_CALLER
const PRINCIPAL = forwardedPayload(NOW)['principal'] as Record<string, unknown>
const CREDENTIAL = PRINCIPAL['credential'] as Record<string, unknown>

/**
 * Builds what the service named `reports` holds a value against: the request `POST /reports/7?page=2` at the instant the sound payload was signed.
 *
 * @param overrides - Members that replace the sound ones.
 * @returns The expectation.
 */
const expecting = (overrides: Partial<ForwardedExpectation> = {}): ForwardedExpectation => ({
  audience: 'reports',
  now: NOW,
  clockSkewMs: SKEW,
  maxLifetimeMs: 300000,
  request: requestFor('POST', '/reports/7?page=2'),
  ...overrides,
})

/**
 * Signs a payload for the service named `reports` under the ring's first key, with a MAC that verifies whatever the payload holds.
 *
 * @param overrides - Payload members that replace the sound ones.
 * @returns The header's value.
 */
const signed = (overrides: Record<string, unknown> = {}): string => signForwarded(RING, 'k2', 'reports', forwardedPayload(NOW, overrides))

/**
 * Reads a value as the service named `reports` and settles the outcome into its code, or `'ok'`.
 *
 * @param value - The header's value.
 * @param overrides - Members of the expectation that replace the sound ones.
 * @returns The failure code, or `'ok'`.
 */
const codeOf = async (value: unknown, overrides: Partial<ForwardedExpectation> = {}): Promise<string> => {
  const reading = await readForwarded(value, forwardedKeys(RING, 'reports'), expecting(overrides))
  return reading.ok === false ? reading.code : 'ok'
}

/**
 * Signs a sound value of an exact length by padding its query, and builds the request it is bound to.
 *
 * @param length - The number of characters the value must have.
 * @returns The value and the request.
 */
const ofLength = (length: number): { value: string; request: ServiceRequest } => {
  const room = length - signed({ query: '' }).length
  for (const trim of [-2, -1, 0, 1, 2, 3]) {
    const query = 'x'.repeat(Math.floor((room * 3) / 4) - trim)
    if (signed({ query }).length === length) {
      return { value: signed({ query }), request: requestFor('POST', `/reports/7?${query}`) }
    }
  }
  throw new Error('no value of that length')
}

describe('readForwarded, a value it accepts', () => {
  it('gives the caller with the signing key as via, the id and the expiry', async () => {
    expect(await readForwarded(signed(), forwardedKeys(RING, 'reports'), expecting())).toStrictEqual({
      ok: true,
      id: assertionId('assertion'),
      expiresAt: NOW + 30000,
      principal: { ...CALLER, credential: { ...CALLER.credential, via: 'k2' } },
    })
  })

  it('reads what the writer wrote', async () => {
    const assertion = {
      audience: 'reports',
      id: assertionId('a'),
      issuedAt: NOW,
      expiresAt: NOW + 30000,
      method: 'POST',
      path: '/reports/7',
      query: 'page=2',
    }
    const key = await (forwardedKeys(RING, 'reports')('k2') as Promise<CryptoKey>)
    expect(await codeOf(await writeForwarded('k2', key, { ...assertion, principal: CALLER }))).toBe('ok')
  })

  it('verifies under any key of the ring, and names the one that signed', async () => {
    const reading = (await readForwarded(
      signForwarded(RING, 'k1', 'reports', forwardedPayload(NOW)),
      forwardedKeys(RING, 'reports'),
      expecting()
    )) as ReadForwarded
    expect(reading.principal.credential.via).toBe('k1')
  })

  it('believes the kind, the id and the scopes the gateway wrote, a kind of the gateway own included', async () => {
    const credential = { kind: 'device-code', id: 'dev-1', scopes: null }
    const reading = (await readForwarded(
      signed({ principal: { ...PRINCIPAL, credential } }),
      forwardedKeys(RING, 'reports'),
      expecting()
    )) as ReadForwarded
    expect(reading.principal.credential).toEqual({ ...credential, via: 'k2' })
  })

  it('freezes the reading and the caller', async () => {
    const reading = (await readForwarded(signed(), forwardedKeys(RING, 'reports'), expecting())) as ReadForwarded
    expect(
      [reading, reading.principal, reading.principal.roles, reading.principal.credential].map((part) => Object.isFrozen(part))
    ).toEqual([true, true, true, true])
  })

  it('accepts the members of the payload in another order, since it is an object', async () => {
    const reordered = Object.fromEntries(Object.entries(forwardedPayload(NOW)).reverse())
    expect(await codeOf(signForwarded(RING, 'k2', 'reports', reordered))).toBe('ok')
  })

  it('accepts a value of exactly 8192 characters', async () => {
    const { value, request } = ofLength(8192)
    expect(await codeOf(value, { request })).toBe('ok')
  })

  it('accepts a path with a decoded segment and binds the query as written', async () => {
    const value = signed({ path: '/reports/a b', query: 'q=a%20b&page=2' })
    expect(await codeOf(value, { request: requestFor('POST', '/reports/a%20b?q=a%20b&page=2') })).toBe('ok')
  })

  it('accepts an empty query for a target without one', async () => {
    expect(await codeOf(signed({ query: '' }), { request: requestFor('POST', '/reports/7') })).toBe('ok')
  })
})

describe('readForwarded, the shape of a value', () => {
  it('refuses a value of 8193 characters, although it is validly signed for the request', async () => {
    const { value, request } = ofLength(8193)
    expect(await codeOf(value, { request })).toBe('forwarded-malformed')
  })

  for (const [label, value] of [
    ['no string', undefined],
    ['a list of two values, as a repeated header could be handed over', [signed(), signed()]],
    ['an empty text', ''],
    ['three segments', signed().split('.').slice(1).join('.')],
    ['five segments', `${signed()}.${'A'.repeat(43)}`],
    ['another version', signed().replace(/^v1/, 'v2')],
    ['a version in upper case', signed().replace(/^v1/, 'V1')],
    ['a key id in upper case', signed().replace('.k2.', '.K2.')],
    ['an empty key id', signed().replace('.k2.', '..')],
    ['a key id of 17 characters', signed().replace('.k2.', `.${'k'.repeat(17)}.`)],
    ['a payload outside the alphabet', signed().replace(/\.([^.]+)\.([^.]+)$/, '.$1+.$2')],
    ['a payload with padding', signed().replace(/\.([^.]+)\.([^.]+)$/, '.$1=.$2')],
    ['a MAC of 42 characters', signed().slice(0, -1)],
    ['a MAC of 44 characters', `${signed()}A`],
    ['a MAC of 86 characters', `${signed()}${'A'.repeat(43)}`],
    ['a MAC outside the alphabet', `${signed().slice(0, -1)}+`],
    ['a MAC spelled a second way', `${signed().slice(0, -1)}${signed().endsWith('B') ? 'C' : 'B'}`],
    ['a signed token in its place', 'eyJhbGciOiJFUzI1NiJ9.e30.c2ln'],
  ] as const) {
    it(`refuses ${label}`, async () => {
      expect(await codeOf(value)).toBe('forwarded-malformed')
    })
  }
})

describe('readForwarded, the key and the MAC', () => {
  it('refuses a key id the ring lacks', async () => {
    expect(await codeOf(signForwarded(ringOf('k9'), 'k9', 'reports', forwardedPayload(NOW)))).toBe('forwarded-key-unknown')
  })

  it('refuses a key the ring holds under another secret', async () => {
    const other = ringOf('k2')
    const stranger = { ids: other.ids, reveal: () => other.reveal('k2')?.reverse() }
    expect(await codeOf(signForwarded(stranger, 'k2', 'reports', forwardedPayload(NOW)))).toBe('forwarded-signature')
  })

  it('refuses a value whose key id was changed to another key of the ring', async () => {
    expect(await codeOf(signed().replace('.k2.', '.k1.'))).toBe('forwarded-signature')
  })

  it('refuses a payload that was changed after it was signed', async () => {
    const [version, keyId, , mac] = signed().split('.')
    const forged = Buffer.from(JSON.stringify(forwardedPayload(NOW, { principal: { ...PRINCIPAL, roles: ['admin'] } }))).toString(
      'base64url'
    )
    expect(await codeOf(`${version}.${keyId}.${forged}.${mac}`)).toBe('forwarded-signature')
  })

  it('refuses a MAC that is not the key own', async () => {
    expect(await codeOf(`${signed().slice(0, -43)}${Buffer.alloc(32, 7).toString('base64url')}`)).toBe('forwarded-signature')
  })

  it('refuses a value signed for another audience, on the MAC, although its payload names this one', async () => {
    expect(await codeOf(signForwarded(RING, 'k2', 'billing', forwardedPayload(NOW)))).toBe('forwarded-signature')
  })

  it('refuses a value signed for another audience whose payload names that audience, on the MAC as well', async () => {
    expect(await codeOf(signForwarded(RING, 'k2', 'billing', forwardedPayload(NOW, { audience: 'billing' })))).toBe('forwarded-signature')
  })

  it('judges the MAC before it parses anything of the payload', async () => {
    const [version, keyId, , mac] = signed().split('.')
    expect(await codeOf(`${version}.${keyId}.${Buffer.from('not json').toString('base64url')}.${mac}`)).toBe('forwarded-signature')
  })

  it('judges the key before the MAC', async () => {
    expect(await codeOf(signed().replace('.k2.', '.k9.'))).toBe('forwarded-key-unknown')
  })
})

describe('readForwarded, the payload of a value whose MAC verifies', () => {
  for (const [label, payload] of [
    ['bytes that are not UTF-8', Buffer.from([0xff, 0xfe])],
    ['a text that is no JSON', Buffer.from('{"audience":')],
    ['an array', [forwardedPayload(NOW)]],
    ['a string', 'reports'],
    ['nothing', Buffer.alloc(0)],
    ['a member more', { ...forwardedPayload(NOW), body: 'sha256' }],
    ['a member fewer', forwardedPayload(NOW, { query: undefined })],
    ['no principal', forwardedPayload(NOW, { principal: undefined })],
  ] as const) {
    it(`refuses ${label}`, async () => {
      expect(await codeOf(signForwarded(RING, 'k2', 'reports', payload))).toBe('forwarded-malformed')
    })
  }

  for (const [label, overrides] of [
    ['an audience outside its grammar', { audience: 'Reports' }],
    ['an audience that is no string', { audience: ['reports'] }],
    ['an id of 21 characters', { id: assertionId('assertion').slice(1) }],
    ['an id of 23 characters', { id: `${assertionId('assertion')}A` }],
    ['an id with a dot', { id: `${assertionId('assertion').slice(0, 21)}.` }],
    ['an id with a colon, which would reach into another store key', { id: `${assertionId('assertion').slice(0, 21)}:` }],
    ['an id that is no string', { id: 7 }],
    ['a fractional issuedAt', { issuedAt: NOW + 0.5 }],
    ['an issuedAt that is a string', { issuedAt: String(NOW) }],
    ['an issuedAt beyond a safe integer', { issuedAt: 2 ** 53 }],
    ['a fractional expiresAt', { expiresAt: NOW + 30000.5 }],
    ['an expiresAt that is null', { expiresAt: null }],
    ['a method in lower case', { method: 'post' }],
    ['a method of 17 letters', { method: 'M'.repeat(17) }],
    ['a method that is no string', { method: null }],
    ['a path that does not start with a slash', { path: 'reports/7' }],
    ['a path that is no string', { path: ['reports', '7'] }],
    ['a query that is no string', { query: null }],
    ['a principal that is a string', { principal: 'u-1' }],
    ['a principal that is an array', { principal: [PRINCIPAL] }],
    ['a principal that is null', { principal: null }],
    ['a principal with a member more', { principal: { ...PRINCIPAL, email: 'u@issuer.example' } }],
    ['a principal without roles', { principal: { ...PRINCIPAL, roles: undefined } }],
    ['a credential that is no object', { principal: { ...PRINCIPAL, credential: 'bearer' } }],
    ['a credential that is an array', { principal: { ...PRINCIPAL, credential: [CREDENTIAL] } }],
    ['a credential that already carries a via', { principal: { ...PRINCIPAL, credential: { ...CREDENTIAL, via: 'k2' } } }],
    ['a credential without scopes written out', { principal: { ...PRINCIPAL, credential: { kind: 'bearer', id: 'tok-1' } } }],
    ['a subject with a space', { principal: { ...PRINCIPAL, subject: 'Jo Doe' } }],
    ['a tenant of 129 characters', { principal: { ...PRINCIPAL, tenant: 't'.repeat(129) } }],
    ['65 roles', { principal: { ...PRINCIPAL, roles: Array.from({ length: 65 }, (_, index) => `r${index}`) } }],
    ['a credential kind in upper case', { principal: { ...PRINCIPAL, credential: { ...CREDENTIAL, kind: 'Bearer' } } }],
    ['a scope with a space', { principal: { ...PRINCIPAL, credential: { ...CREDENTIAL, scopes: ['reports read'] } } }],
    ['a lifetime of zero', { expiresAt: NOW }],
    ['an expiry before it was issued', { expiresAt: NOW - 1 }],
    ['a lifetime one millisecond above the longest accepted', { expiresAt: NOW + 300001 }],
  ] as const) {
    it(`refuses ${label}`, async () => {
      expect(await codeOf(signed(overrides))).toBe('forwarded-malformed')
    })
  }

  it('accepts the longest lifetime accepted', async () => {
    expect(await codeOf(signed({ expiresAt: NOW + 300000 }))).toBe('ok')
  })

  it('holds a lifetime to the maximum it is given', async () => {
    expect(await codeOf(signed(), { maxLifetimeMs: 29999 })).toBe('forwarded-malformed')
  })

  it('judges the payload before the audience', async () => {
    expect(await codeOf(signForwarded(RING, 'k2', 'reports', forwardedPayload(NOW, { audience: 'billing', method: 'post' })))).toBe(
      'forwarded-malformed'
    )
  })
})

describe('readForwarded, the audience, the times and the target', () => {
  it('refuses a payload that names another audience under a MAC that verifies', async () => {
    expect(await codeOf(signed({ audience: 'billing' }))).toBe('forwarded-audience')
  })

  it('judges the audience before the times', async () => {
    expect(await codeOf(signed({ audience: 'billing' }), { now: NOW + 86400000 })).toBe('forwarded-audience')
  })

  it('accepts a value issued ahead of this clock by exactly the tolerance', async () => {
    expect(await codeOf(signed(), { now: NOW - SKEW })).toBe('ok')
  })

  it('refuses a value issued ahead of this clock by a millisecond more than the tolerance', async () => {
    expect(await codeOf(signed(), { now: NOW - SKEW - 1 })).toBe('forwarded-expired')
  })

  it('accepts a value past its expiry by exactly the tolerance', async () => {
    expect(await codeOf(signed(), { now: NOW + 30000 + SKEW })).toBe('ok')
  })

  it('refuses a value past its expiry by a millisecond more than the tolerance', async () => {
    expect(await codeOf(signed(), { now: NOW + 30000 + SKEW + 1 })).toBe('forwarded-expired')
  })

  it('refuses at the expiry itself under a tolerance of zero, one millisecond later', async () => {
    expect(await codeOf(signed(), { now: NOW + 30001, clockSkewMs: 0 })).toBe('forwarded-expired')
  })

  it('judges the times before the target', async () => {
    expect(await codeOf(signed(), { now: NOW + 86400000, request: requestFor('GET', '/other') })).toBe('forwarded-expired')
  })

  for (const [label, request] of [
    ['another method', requestFor('DELETE', '/reports/7?page=2')],
    ['another path', requestFor('POST', '/reports/8?page=2')],
    ['a path with a trailing slash', requestFor('POST', '/reports/7/?page=2')],
    ['a longer path', requestFor('POST', '/reports/7/export?page=2')],
    ['another query', requestFor('POST', '/reports/7?page=3')],
    ['no query', requestFor('POST', '/reports/7')],
    ['a query with one parameter more', requestFor('POST', '/reports/7?page=2&all=1')],
    ['the same query spelled with an escape', requestFor('POST', '/reports/7?page=%32')],
  ] as const) {
    it(`refuses a value presented with ${label}`, async () => {
      expect(await codeOf(signed(), { request })).toBe('forwarded-target')
    })
  }

  it('refuses a value on a request whose target the kernel would not have accepted', async () => {
    const request = { method: 'POST', path: '/reports/7', url: '/reports/../reports/7?page=2' }
    expect(await codeOf(signed(), { request })).toBe('forwarded-target')
  })

  it('freezes a refusal', async () => {
    expect(Object.isFrozen(await readForwarded('', forwardedKeys(RING, 'reports'), expecting()))).toBe(true)
  })
})
