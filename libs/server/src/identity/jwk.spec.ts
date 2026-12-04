import type { VerifyKey } from './jwk'
import { describe, expect, it } from '@hyperfrontend/testing'
import { ecPair, rsaPair, weakRsaPair } from './__test-utils__/keys'
import { ENTRA_TENANT_KEY_SET } from './__test-utils__/recorded/entra'
import { GITHUB_ACTIONS_KEY_SET } from './__test-utils__/recorded/github-actions'
import { GITLAB_KEY_SET } from './__test-utils__/recorded/gitlab'
import { GOOGLE_KEY_SET } from './__test-utils__/recorded/google'
import { signToken } from './__test-utils__/tokens'
import { RFC7515_ES256, RFC7515_RS256 } from './__test-utils__/vectors'
import { signatureVerifies } from './crypto'
import { readVerifyKey } from './jwk'

const RECORDED: readonly (readonly [string, string])[] = [
  ['Google', GOOGLE_KEY_SET],
  ['Entra', ENTRA_TENANT_KEY_SET],
  ['GitLab', GITLAB_KEY_SET],
  ['GitHub Actions', GITHUB_ACTIONS_KEY_SET],
]

const PRIVATE_MEMBERS = ['d', 'p', 'q', 'dp', 'dq', 'qi', 'oth', 'k']

/**
 * Builds an RSA entry as a provider publishes one.
 *
 * @param overrides - Members that replace the sound ones; a member overridden with `undefined` reads as left out.
 * @returns One member of a key set.
 */
const rsaEntry = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  ...rsaPair().jwk,
  kid: 'r1',
  use: 'sig',
  alg: 'RS256',
  ...overrides,
})

/**
 * Builds a P-256 entry as a provider publishes one.
 *
 * @param overrides - Members that replace the sound ones.
 * @returns One member of a key set.
 */
const ecEntry = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  ...ecPair('issuer-a').jwk,
  kid: 'a1',
  use: 'sig',
  alg: 'ES256',
  ...overrides,
})

/**
 * Writes an unsigned number of a length in bytes, with every bit set, so it is odd and its first byte is not zero.
 *
 * @param bytes - How many bytes the number has.
 * @returns The base64url text.
 */
const oddNumber = (bytes: number): string => Buffer.alloc(bytes, 0xff).toString('base64url')

/**
 * Puts zero bytes in front of a number written as base64url.
 *
 * @param text - The number.
 * @param zeros - How many zero bytes to put in front.
 * @returns The same number in a spelling the standard forbids.
 */
const withLeadingZeros = (text: string, zeros: number): string =>
  Buffer.concat([Buffer.alloc(zeros), Buffer.from(text, 'base64url')]).toString('base64url')

/**
 * Tells whether a key verifies a token.
 *
 * @param key - The key as read.
 * @param token - A compact JWS.
 * @returns What the verification gave.
 */
const verifies = (key: VerifyKey | null, token: string): Promise<boolean> => {
  const dot = token.lastIndexOf('.')
  return signatureVerifies((key as VerifyKey).key, Buffer.from(token.slice(dot + 1), 'base64url'), Buffer.from(token.slice(0, dot)))
}

describe('readVerifyKey', () => {
  describe('a key that is kept', () => {
    it('keeps an RSA key with its id and the algorithm of its type', async () => {
      expect(await readVerifyKey(rsaEntry())).toEqual({ kid: 'r1', algorithm: 'RS256', key: expect.objectContaining({ type: 'public' }) })
    })

    it('keeps a P-256 key with its id and the algorithm of its type', async () => {
      expect(await readVerifyKey(ecEntry())).toEqual({ kid: 'a1', algorithm: 'ES256', key: expect.objectContaining({ type: 'public' }) })
    })

    it('imports a key that cannot be extracted and can only verify', async () => {
      const { key } = (await readVerifyKey(rsaEntry())) as VerifyKey
      expect({ extractable: key.extractable, usages: key.usages }).toEqual({ extractable: false, usages: ['verify'] })
    })

    it('keeps a key without use, alg, key_ops and kid', async () => {
      expect(await readVerifyKey({ ...ecPair('issuer-a').jwk })).toEqual(expect.objectContaining({ kid: undefined, algorithm: 'ES256' }))
    })

    it('keeps a key whose key_ops holds verify among others', async () => {
      expect(await readVerifyKey(rsaEntry({ key_ops: ['encrypt', 'verify'] }))).not.toBeNull()
    })

    it('keeps a key beside members it does not know', async () => {
      expect(await readVerifyKey(rsaEntry({ x5c: ['MIIB'], x5t: 'unknown', issuer: 'https://issuer.example', ext: true }))).not.toBeNull()
    })

    it('keeps a key id of 256 characters', async () => {
      expect(await readVerifyKey(rsaEntry({ kid: 'k'.repeat(256) }))).not.toBeNull()
    })

    it('keeps an RSA key with an exponent of 3', async () => {
      expect(await readVerifyKey(rsaEntry({ e: 'Aw' }))).not.toBeNull()
    })

    it('freezes what it returns', async () => {
      expect(Object.isFrozen(await readVerifyKey(ecEntry()))).toBe(true)
    })

    it('verifies the published RS256 signature of RFC 7515 with the key it read', async () => {
      expect(await verifies(await readVerifyKey(RFC7515_RS256.jwk), RFC7515_RS256.jws)).toBe(true)
    })

    it('verifies the published ES256 signature of RFC 7515 with the key it read', async () => {
      expect(await verifies(await readVerifyKey(RFC7515_ES256.jwk), RFC7515_ES256.jws)).toBe(true)
    })
  })

  describe('leading zero bytes', () => {
    const token = signToken({ alg: 'RS256' }, { sub: 'u-1' }, rsaPair().privateKey)

    it('keeps a modulus with a leading zero byte, and the key verifies', async () => {
      expect(await verifies(await readVerifyKey(rsaEntry({ n: withLeadingZeros(rsaPair().jwk.n, 1) })), token)).toBe(true)
    })

    it('keeps an exponent with leading zero bytes, and the key verifies', async () => {
      expect(await verifies(await readVerifyKey(rsaEntry({ e: withLeadingZeros(rsaPair().jwk.e, 3) })), token)).toBe(true)
    })

    it('counts the length of a modulus without its zero bytes, so padding does not make a short key long', async () => {
      expect(await readVerifyKey(rsaEntry({ n: withLeadingZeros(weakRsaPair().jwk.n, 128) }))).toBeNull()
    })

    it('skips an exponent that is nothing but zero bytes', async () => {
      expect(await readVerifyKey(rsaEntry({ e: 'AAAA' }))).toBeNull()
    })
  })

  describe('a key type the tier does not verify', () => {
    for (const entry of [{ kty: 'oct', k: 'c2VjcmV0' }, { kty: 'oct' }, { kty: 'OKP', crv: 'Ed25519', x: oddNumber(32) }, { kid: 'r1' }]) {
      it(`skips ${JSON.stringify(Object.keys(entry))} of type ${String(entry.kty)}`, async () => {
        expect(await readVerifyKey(entry)).toBeNull()
      })
    }

    for (const [label, entry] of [
      ['null', null],
      ['a string', 'RSA'],
      ['an array', [rsaPair().jwk]],
      ['undefined', undefined],
    ] as const) {
      it(`skips an entry that is ${label}`, async () => {
        expect(await readVerifyKey(entry)).toBeNull()
      })
    }
  })

  describe('an RSA key outside the rule', () => {
    for (const [label, overrides] of [
      ['a modulus of 1024 bits', { n: weakRsaPair().jwk.n }],
      ['a modulus of 255 bytes', { n: oddNumber(255) }],
      ['a modulus of 513 bytes', { n: oddNumber(513) }],
      ['a modulus of 8192 bits', { n: oddNumber(1024) }],
      ['an even modulus', { n: Buffer.concat([Buffer.alloc(255, 0xff), Buffer.from([0xfe])]).toString('base64url') }],
      ['a modulus that is not canonical base64url', { n: `${rsaPair().jwk.n}=` }],
      ['a modulus that is no string', { n: 7 }],
      ['a missing modulus', { n: undefined }],
      ['a missing exponent', { e: undefined }],
      ['an exponent of 1', { e: 'AQ' }],
      ['an exponent of 2', { e: 'Ag' }],
      ['an exponent of 4', { e: 'BA' }],
      ['an even exponent of two bytes', { e: 'AQA' }],
      ['an exponent of 9 bytes', { e: oddNumber(9) }],
      ['an exponent that is not canonical base64url', { e: 'AQAB=' }],
      ['an empty exponent', { e: '' }],
    ] as const) {
      it(`skips ${label}`, async () => {
        expect(await readVerifyKey(rsaEntry(overrides))).toBeNull()
      })
    }

    it('keeps a modulus of 512 bytes, the upper bound', async () => {
      expect(await readVerifyKey(rsaEntry({ n: oddNumber(512) }))).not.toBeNull()
    })

    it('keeps an exponent of 8 bytes, the upper bound', async () => {
      expect(await readVerifyKey(rsaEntry({ e: oddNumber(8) }))).not.toBeNull()
    })
  })

  describe('a point outside the rule', () => {
    const { x, y } = ecPair('issuer-a').jwk

    for (const [label, overrides] of [
      ['a P-256 point whose crv says P-384, which the floor would import', { crv: 'P-384' }],
      ['a P-256 point without crv, which the floor would import', { crv: undefined }],
      ['a crv in another case', { crv: 'p-256' }],
      ['an x of 31 bytes', { x: oddNumber(31) }],
      ['an x of 33 bytes', { x: withLeadingZeros(x, 1) }],
      ['a y of 31 bytes', { y: oddNumber(31) }],
      ['a y of 33 bytes', { y: withLeadingZeros(y, 1) }],
      ['an x that is not canonical base64url', { x: `${x}=` }],
      ['a y that is no string', { y: 7 }],
      ['a point off the curve', { x: oddNumber(32), y: oddNumber(32) }],
    ] as const) {
      it(`skips ${label}`, async () => {
        expect(await readVerifyKey(ecEntry(overrides))).toBeNull()
      })
    }
  })

  describe('an entry that is no public signing key', () => {
    for (const member of PRIVATE_MEMBERS) {
      it(`skips an RSA entry with the private member ${member}`, async () => {
        expect(await readVerifyKey(rsaEntry({ [member]: 'AQAB' }))).toBeNull()
      })
    }

    it('skips a P-256 entry with its private scalar', async () => {
      expect(await readVerifyKey(ecEntry({ d: oddNumber(32) }))).toBeNull()
    })

    it('skips a private member that is null, since it is there', async () => {
      expect(await readVerifyKey(rsaEntry({ d: null }))).toBeNull()
    })

    for (const [label, overrides] of [
      ['use of enc', { use: 'enc' }],
      ['use of another type', { use: ['sig'] }],
      ['key_ops without verify', { key_ops: ['sign', 'encrypt'] }],
      ['empty key_ops', { key_ops: [] }],
      ['key_ops that is no array', { key_ops: 'verify' }],
      ['an RSA key whose alg says ES256', { alg: 'ES256' }],
      ['an RSA key whose alg says RS512', { alg: 'RS512' }],
      ['an alg that is null', { alg: null }],
      ['a kid that is a number', { kid: 7 }],
      ['a kid with a space', { kid: 'r 1' }],
      ['a kid of 257 characters', { kid: 'k'.repeat(257) }],
      ['an empty kid', { kid: '' }],
    ] as const) {
      it(`skips ${label}`, async () => {
        expect(await readVerifyKey(rsaEntry(overrides))).toBeNull()
      })
    }

    it('skips a P-256 key whose alg says RS256', async () => {
      expect(await readVerifyKey(ecEntry({ alg: 'RS256' }))).toBeNull()
    })
  })

  describe('the recorded key sets of real providers', () => {
    for (const [provider, document] of RECORDED) {
      it(`keeps every key of the ${provider} key set as it was published`, async () => {
        const entries = (JSON.parse(document) as { keys: Record<string, unknown>[] }).keys
        const read = await Promise.all(entries.map((entry) => readVerifyKey(entry)))
        expect(entries.filter((_, index) => read[index] === null).map((entry) => entry['kid'])).toEqual([])
      })
    }

    it('reads at least one key from each recorded set, so that the case above is not empty', () => {
      expect(RECORDED.map(([, document]) => (JSON.parse(document) as { keys: unknown[] }).keys.length > 0)).toEqual([
        true,
        true,
        true,
        true,
      ])
    })
  })
})
