import type { VerifyJwk } from './crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { RFC7515_ES256, RFC7515_RS256 } from './__test-utils__/vectors'
import {
  digestEquals,
  importVerifyKey,
  isRandomId,
  mac,
  macKey,
  macVerifies,
  openBytes,
  randomBytes,
  randomId,
  sealBytes,
  sealingKey,
  sha256,
  signatureVerifies,
} from './crypto'
import { fromBase64Url, utf8Bytes } from './encoding'

const SECRET = new Uint8Array(32).fill(7)
const SALT = new Uint8Array(16).fill(1)
const NONCE = new Uint8Array(12).fill(2)
const BOUND = utf8Bytes('bound')
const PAYLOAD = utf8Bytes('{"sid":"s"}')
const SEAL = 'hyperfrontend/identity/v1/seal'
const MAC = 'hyperfrontend/identity/v1/mac'

/**
 * Verifies a published JWS against its published key, optionally with one byte of the signature or of the signing input changed.
 *
 * @param vector - The compact JWS and its public key.
 * @param vector.jws - The compact JWS.
 * @param vector.jwk - The public key.
 * @param change - Which part gets one byte flipped, if any.
 * @returns What the verification answered.
 */
const verified = async (vector: { jws: string; jwk: VerifyJwk }, change?: 'signature' | 'input'): Promise<boolean> => {
  const [header, payload, signature] = vector.jws.split('.') as [string, string, string]
  const key = (await importVerifyKey(vector.jwk)) as CryptoKey
  const bytes = fromBase64Url(signature) as Uint8Array
  const input = utf8Bytes(`${header}.${payload}`)
  if (change === 'signature') bytes[bytes.length - 1] = (bytes[bytes.length - 1] as number) ^ 1
  if (change === 'input') input[input.length - 1] = (input[input.length - 1] as number) ^ 1
  return signatureVerifies(key, bytes, input)
}

describe('sha256', () => {
  it('digests a text to the known answer', () => {
    expect(sha256('abc').toString('hex')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })

  it('digests bytes as it digests the text they spell', () => {
    expect(sha256(utf8Bytes('abc')).equals(sha256('abc'))).toBe(true)
  })
})

describe('digestEquals', () => {
  it('holds for equal inputs', () => {
    expect(digestEquals('state-1', 'state-1')).toBe(true)
  })

  it('holds for a text and the bytes that spell it', () => {
    expect(digestEquals('state-1', utf8Bytes('state-1'))).toBe(true)
  })

  it('fails for different inputs of one length', () => {
    expect(digestEquals('state-1', 'state-2')).toBe(false)
  })

  it('fails, and does not throw, for inputs of different lengths', () => {
    expect(digestEquals('state-1', 'state-10')).toBe(false)
  })
})

describe('randomBytes', () => {
  it('draws as many bytes as asked', () => {
    expect([randomBytes(1).length, randomBytes(16).length, randomBytes(32).length]).toEqual([1, 16, 32])
  })

  it('draws different bytes each time', () => {
    expect(Buffer.from(randomBytes(16)).equals(Buffer.from(randomBytes(16)))).toBe(false)
  })
})

describe('randomId', () => {
  it('asks its source once, for 16 bytes', () => {
    const asked: number[] = []
    randomId((length) => (asked.push(length), new Uint8Array(length)))
    expect(asked).toEqual([16])
  })

  it('writes the bytes it drew as 22 characters of base64url', () => {
    expect(randomId((length) => new Uint8Array(length).fill(0xfb))).toBe('-_v7-_v7-_v7-_v7-_v7-w')
  })
})

describe('isRandomId', () => {
  it('knows an id it made', () => {
    expect(isRandomId(randomId(randomBytes))).toBe(true)
  })

  for (const [title, value] of [
    ['21 characters', 'A'.repeat(21)],
    ['23 characters', 'A'.repeat(23)],
    ['a character of the standard alphabet', `${'A'.repeat(21)}+`],
    ['padding', `${'A'.repeat(21)}=`],
    ['a trailing line break', `${'A'.repeat(22)}\n`],
    ['an empty text', ''],
    ['a value that is no string', 22],
    ['undefined', undefined],
  ] as const) {
    it(`refuses ${title}`, () => {
      expect(isRandomId(value)).toBe(false)
    })
  }
})

describe('sealingKey, sealBytes and openBytes', () => {
  it('opens what it sealed', async () => {
    const key = await sealingKey(SECRET, SALT, SEAL)
    const opened = await openBytes(key, NONCE, BOUND, await sealBytes(key, NONCE, BOUND, PAYLOAD))
    expect(Buffer.from(opened as Uint8Array).toString()).toBe('{"sid":"s"}')
  })

  it('appends a tag of 16 bytes to the ciphertext', async () => {
    const key = await sealingKey(SECRET, SALT, SEAL)
    expect(await sealBytes(key, NONCE, BOUND, PAYLOAD)).toHaveLength(PAYLOAD.length + 16)
  })

  it('derives a key that cannot be extracted', async () => {
    expect((await sealingKey(SECRET, SALT, SEAL)).extractable).toBe(false)
  })

  it('derives another key from another salt', async () => {
    const sealed = await sealBytes(await sealingKey(SECRET, SALT, SEAL), NONCE, BOUND, PAYLOAD)
    expect(await openBytes(await sealingKey(SECRET, new Uint8Array(16).fill(9), SEAL), NONCE, BOUND, sealed)).toBeNull()
  })

  it('derives another key from another info', async () => {
    const sealed = await sealBytes(await sealingKey(SECRET, SALT, SEAL), NONCE, BOUND, PAYLOAD)
    expect(await openBytes(await sealingKey(SECRET, SALT, `${SEAL}/other`), NONCE, BOUND, sealed)).toBeNull()
  })

  it('derives another key from another secret', async () => {
    const sealed = await sealBytes(await sealingKey(SECRET, SALT, SEAL), NONCE, BOUND, PAYLOAD)
    expect(await openBytes(await sealingKey(new Uint8Array(32).fill(8), SALT, SEAL), NONCE, BOUND, sealed)).toBeNull()
  })

  it('does not open under other bound data', async () => {
    const key = await sealingKey(SECRET, SALT, SEAL)
    expect(await openBytes(key, NONCE, utf8Bytes('other'), await sealBytes(key, NONCE, BOUND, PAYLOAD))).toBeNull()
  })

  it('does not open with a changed byte of the ciphertext', async () => {
    const key = await sealingKey(SECRET, SALT, SEAL)
    const sealed = await sealBytes(key, NONCE, BOUND, PAYLOAD)
    sealed[0] = (sealed[0] as number) ^ 1
    expect(await openBytes(key, NONCE, BOUND, sealed)).toBeNull()
  })

  it('answers null, and does not throw, for a body no longer than a tag', async () => {
    expect(await openBytes(await sealingKey(SECRET, SALT, SEAL), NONCE, BOUND, new Uint8Array(16))).toBeNull()
  })
})

describe('macKey, mac and macVerifies', () => {
  it('verifies a code it made', async () => {
    const key = await macKey(SECRET, SALT, MAC)
    expect(await macVerifies(key, await mac(key, PAYLOAD), PAYLOAD)).toBe(true)
  })

  it('makes a code of 32 bytes', async () => {
    expect(await mac(await macKey(SECRET, SALT, MAC), PAYLOAD)).toHaveLength(32)
  })

  it('derives a key that cannot be extracted', async () => {
    expect((await macKey(SECRET, SALT, MAC)).extractable).toBe(false)
  })

  it('derives a key from an empty salt', async () => {
    const key = await macKey(SECRET, new Uint8Array(0), `${MAC}/reports`)
    expect(await macVerifies(key, await mac(key, PAYLOAD), PAYLOAD)).toBe(true)
  })

  it('does not verify a changed byte of the data', async () => {
    const key = await macKey(SECRET, SALT, MAC)
    expect(await macVerifies(key, await mac(key, PAYLOAD), utf8Bytes('{"sid":"t"}'))).toBe(false)
  })

  it('does not verify a changed byte of the code', async () => {
    const key = await macKey(SECRET, SALT, MAC)
    const code = await mac(key, PAYLOAD)
    code[31] = (code[31] as number) ^ 1
    expect(await macVerifies(key, code, PAYLOAD)).toBe(false)
  })

  it('does not verify a code cut short', async () => {
    const key = await macKey(SECRET, SALT, MAC)
    expect(await macVerifies(key, (await mac(key, PAYLOAD)).subarray(0, 31), PAYLOAD)).toBe(false)
  })

  it('derives another key from another salt', async () => {
    const code = await mac(await macKey(SECRET, SALT, MAC), PAYLOAD)
    expect(await macVerifies(await macKey(SECRET, new Uint8Array(16).fill(9), MAC), code, PAYLOAD)).toBe(false)
  })

  it('derives another key from another info', async () => {
    const code = await mac(await macKey(SECRET, SALT, `${MAC}/reports`), PAYLOAD)
    expect(await macVerifies(await macKey(SECRET, SALT, `${MAC}/billing`), code, PAYLOAD)).toBe(false)
  })

  it('answers false, and does not throw, for a key that is no HMAC key', async () => {
    expect(await macVerifies(await sealingKey(SECRET, SALT, SEAL), new Uint8Array(32), PAYLOAD)).toBe(false)
  })
})

describe('importVerifyKey and signatureVerifies', () => {
  it('verifies the RS256 vector of RFC 7515', async () => {
    expect(await verified(RFC7515_RS256)).toBe(true)
  })

  it('fails the RS256 vector with one byte of its signature changed', async () => {
    expect(await verified(RFC7515_RS256, 'signature')).toBe(false)
  })

  it('fails the RS256 vector with one byte of its signing input changed', async () => {
    expect(await verified(RFC7515_RS256, 'input')).toBe(false)
  })

  it('verifies the ES256 vector of RFC 7515', async () => {
    expect(await verified(RFC7515_ES256)).toBe(true)
  })

  it('fails the ES256 vector with one byte of its signature changed', async () => {
    expect(await verified(RFC7515_ES256, 'signature')).toBe(false)
  })

  it('fails the ES256 vector with one byte of its signing input changed', async () => {
    expect(await verified(RFC7515_ES256, 'input')).toBe(false)
  })

  it('imports a key that can only verify and cannot be extracted', async () => {
    const key = (await importVerifyKey(RFC7515_ES256.jwk)) as CryptoKey
    expect({ usages: key.usages, extractable: key.extractable, type: key.type }).toEqual({
      usages: ['verify'],
      extractable: false,
      type: 'public',
    })
  })

  it('hands the runtime only the members it names', async () => {
    const entry = { ...RFC7515_RS256.jwk, use: 'enc', alg: 'RS512', key_ops: ['encrypt'] } as VerifyJwk
    expect(await importVerifyKey(entry)).not.toBeNull()
  })

  it('answers null for a point that is not on the curve', async () => {
    expect(await importVerifyKey({ ...RFC7515_ES256.jwk, y: RFC7515_ES256.jwk.x })).toBeNull()
  })

  it('answers false, and does not throw, for a key that verifies no signature', async () => {
    expect(await signatureVerifies(await macKey(SECRET, SALT, MAC), new Uint8Array(64), PAYLOAD)).toBe(false)
  })
})
