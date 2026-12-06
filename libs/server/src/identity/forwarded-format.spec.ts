import type { ForwardedAssertion } from './forwarded-format'
import type { KeyRing } from './types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { assertionId, FORWARDED_CALLER, forwardedPayload, signForwarded } from './__test-utils__/forwarded'
import { ringOf } from './__test-utils__/rings'
import {
  FORWARDED_PRINCIPAL_HEADER,
  forwardedKeys,
  isAudience,
  isForwardedMethod,
  LONGEST_FORWARDED,
  sharedOptionProblems,
  writeForwarded,
} from './forwarded-format'

const NO_RING = '"keys" must be a key ring, as asKeyRing() reads one: one to four ids, each with a secret of its own of 32 to 64 bytes.'
const NO_AUDIENCE = '"audience" must be 1 to 63 characters of a-z, 0-9, "." and "-", the first a letter or a digit.'

/**
 * Builds the assertion a gateway signs for `POST /reports/7?page=2` towards the service named `reports`.
 *
 * @param overrides - Members that replace the sound ones.
 * @returns What the value says.
 */
const assertion = (overrides: Partial<ForwardedAssertion> = {}): ForwardedAssertion => ({
  audience: 'reports',
  id: assertionId('assertion'),
  issuedAt: handClock().now(),
  expiresAt: handClock().now() + 30000,
  method: 'POST',
  path: '/reports/7',
  query: 'page=2',
  principal: FORWARDED_CALLER,
  ...overrides,
})

/**
 * Writes a value under the first key of a ring of two.
 *
 * @param given - What the value says.
 * @returns The header's value.
 */
const written = async (given: ForwardedAssertion = assertion()): Promise<string> => {
  const ring = ringOf('k2', 'k1')
  return writeForwarded('k2', await (forwardedKeys(ring, given.audience)('k2') as Promise<CryptoKey>), given)
}

/**
 * Writes a value of an exact length by padding its query.
 *
 * @param length - The number of characters the value must have.
 * @returns The assertion that makes a value of that length.
 */
const assertionOfLength = async (length: number): Promise<ForwardedAssertion> => {
  const room = length - (await written(assertion({ query: '' }))).length
  for (const trim of [-2, -1, 0, 1, 2, 3]) {
    const candidate = assertion({ query: 'x'.repeat(Math.floor((room * 3) / 4) - trim) })
    // how: a value over the bound is not written at all, so its length is taken from the independent signer, which writes the same text
    if (
      signForwarded(ringOf('k2', 'k1'), 'k2', 'reports', forwardedPayload(candidate.issuedAt, { query: candidate.query })).length === length
    ) {
      return candidate
    }
  }
  throw new Error('no value of that length')
}

describe('the names of the format', () => {
  it('names the header a forwarded principal travels in', () => {
    expect(FORWARDED_PRINCIPAL_HEADER).toBe('Forwarded-Principal')
  })

  it('bounds a value at 8192 characters', () => {
    expect(LONGEST_FORWARDED).toBe(8192)
  })
})

describe('isAudience', () => {
  for (const audience of ['reports', 'r', '0', 'reports.internal', 'reports-eu.internal', 'r'.repeat(63)]) {
    it(`accepts ${audience.length > 20 ? 'a name of 63 characters' : audience}`, () => {
      expect(isAudience(audience)).toBe(true)
    })
  }

  for (const audience of ['', 'Reports', '.reports', '-reports', 'reports/eu', 'the reports', 'r'.repeat(64), 7, null, undefined]) {
    it(`refuses ${JSON.stringify(audience) ?? 'undefined'}`, () => {
      expect(isAudience(audience)).toBe(false)
    })
  }
})

describe('isForwardedMethod', () => {
  for (const method of ['GET', 'POST', 'QUERY', 'M', 'M'.repeat(16)]) {
    it(`accepts ${method}`, () => {
      expect(isForwardedMethod(method)).toBe(true)
    })
  }

  for (const method of ['', 'post', 'Post', 'M-SEARCH', 'GET ', 'M'.repeat(17), 7, undefined]) {
    it(`refuses ${JSON.stringify(method) ?? 'undefined'}`, () => {
      expect(isForwardedMethod(method)).toBe(false)
    })
  }
})

describe('sharedOptionProblems', () => {
  it('lists nothing for a ring and an audience', () => {
    expect(sharedOptionProblems(ringOf('k1'), 'reports')).toEqual([])
  })

  for (const keys of [undefined, 'k1:c2VjcmV0', { ids: [], reveal: () => undefined }, { ids: ['k1'] }]) {
    it(`refuses keys that are ${JSON.stringify(keys) ?? 'undefined'}`, () => {
      expect(sharedOptionProblems(keys, 'reports')).toEqual([NO_RING])
    })
  }

  it('refuses an audience outside its grammar', () => {
    expect(sharedOptionProblems(ringOf('k1'), 'Reports')).toEqual([NO_AUDIENCE])
  })

  it('lists the ring before the audience', () => {
    expect(sharedOptionProblems(null, null)).toEqual([NO_RING, NO_AUDIENCE])
  })
})

describe('forwardedKeys', () => {
  it('derives an HMAC key that cannot be extracted for an id the ring holds', async () => {
    const key = await (forwardedKeys(ringOf('k1'), 'reports')('k1') as Promise<CryptoKey>)
    expect({ name: key.algorithm.name, extractable: key.extractable, usages: [...key.usages].sort() }).toEqual({
      name: 'HMAC',
      extractable: false,
      usages: ['sign', 'verify'],
    })
  })

  it('derives a key once per id and keeps it', () => {
    const keys = forwardedKeys(ringOf('k2', 'k1'), 'reports')
    expect(keys('k1')).toBe(keys('k1'))
  })

  it('reveals a secret once per id, however often the key is asked for', async () => {
    const ring = ringOf('k2', 'k1')
    const revealed: string[] = []
    const counting: KeyRing = { ids: ring.ids, reveal: (id) => (revealed.push(id), ring.reveal(id)) }
    const keys = forwardedKeys(counting, 'reports')
    await Promise.all([keys('k1'), keys('k1'), keys('k2'), keys('k1')])
    expect(revealed).toEqual(['k1', 'k2'])
  })

  it('answers null for an id the ring does not list', () => {
    expect(forwardedKeys(ringOf('k1'), 'reports')('k9')).toBeNull()
  })

  it('reveals nothing for an id the ring does not list, so invented ids cost nothing and are kept nowhere', () => {
    const revealed: string[] = []
    const keys = forwardedKeys({ ids: ['k1'], reveal: (id) => (revealed.push(id), undefined) }, 'reports')
    Array.from({ length: 50 }, (_, index) => keys(`x${index}`))
    expect(revealed).toEqual([])
  })

  it('answers null for an id the ring lists and has no secret for', () => {
    expect(forwardedKeys({ ids: ['k1'], reveal: () => undefined }, 'reports')('k1')).toBeNull()
  })
})

describe('writeForwarded', () => {
  it('writes four segments: v1, the key id, the payload and a MAC of 43 characters', async () => {
    const [version, keyId, payload, mac] = (await written()).split('.')
    expect({
      version,
      keyId,
      payload: /^[A-Za-z0-9_-]+$/.test(payload ?? ''),
      mac: mac?.length,
      segments: (await written()).split('.').length,
    }).toEqual({
      version: 'v1',
      keyId: 'k2',
      payload: true,
      mac: 43,
      segments: 4,
    })
  })

  it('writes the members of the payload, of its principal and of its credential in the order of the format', async () => {
    const payload = JSON.parse(Buffer.from((await written()).split('.')[2] ?? '', 'base64url').toString()) as Record<
      string,
      Record<string, object>
    >
    expect([
      Object.keys(payload),
      Object.keys(payload['principal'] ?? {}),
      Object.keys(payload['principal']?.['credential'] ?? {}),
    ]).toEqual([
      ['audience', 'id', 'issuedAt', 'expiresAt', 'method', 'path', 'query', 'principal'],
      ['issuer', 'subject', 'tenant', 'roles', 'credential'],
      ['kind', 'id', 'scopes'],
    ])
  })

  it('writes what the assertion says, and nothing of a via the credential already had', async () => {
    const forwardedOnce = { ...FORWARDED_CALLER, credential: { ...FORWARDED_CALLER.credential, via: 'k0' } }
    const value = await written(assertion({ principal: forwardedOnce }))
    expect(JSON.parse(Buffer.from(value.split('.')[2] ?? '', 'base64url').toString())).toStrictEqual(forwardedPayload(handClock().now()))
  })

  it('writes the same text as an independent HMAC-SHA-256 under the key HKDF derives for the audience', async () => {
    expect(await written()).toBe(signForwarded(ringOf('k2', 'k1'), 'k2', 'reports', forwardedPayload(handClock().now())))
  })

  it('signs for one audience: the MAC for another audience differs although the payload is the same text', async () => {
    const ring = ringOf('k2', 'k1')
    const forBilling = await writeForwarded('k2', await (forwardedKeys(ring, 'billing')('k2') as Promise<CryptoKey>), assertion())
    expect((await written()).split('.').map((segment, index) => segment === forBilling.split('.')[index])).toEqual([
      true,
      true,
      true,
      false,
    ])
  })

  it('writes a path that holds a space and a character outside ASCII, as a decoded path may', async () => {
    const value = await written(assertion({ path: '/reports/a b/é' }))
    expect((JSON.parse(Buffer.from(value.split('.')[2] ?? '', 'base64url').toString()) as { path: string }).path).toBe('/reports/a b/é')
  })

  it('writes a value of exactly 8192 characters', async () => {
    expect(await written(await assertionOfLength(8192))).toHaveLength(8192)
  })

  it('rejects with a TypeError for a value of 8193 characters', async () => {
    const thrown = await written(await assertionOfLength(8193)).catch((error: unknown) => error)
    expect({ type: thrown instanceof TypeError, message: (thrown as Error).message }).toEqual({
      type: true,
      message: 'identity: a forwarded principal must not be longer than 8192 characters.',
    })
  })

  it('rejects for the largest principal the bounds allow, which the header cannot carry: 64 roles of 64 characters beside 64 scopes of 128', async () => {
    const principal = {
      ...FORWARDED_CALLER,
      roles: Array.from({ length: 64 }, (_, index) => `${index}`.padStart(64, 'r')),
      credential: { ...FORWARDED_CALLER.credential, scopes: Array.from({ length: 64 }, (_, index) => `${index}`.padStart(128, 's')) },
    }
    expect(await written(assertion({ principal })).catch((error: unknown) => error)).toBeInstanceOf(TypeError)
  })
})
