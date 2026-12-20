import { describe, expect, it } from '@hyperfrontend/testing'
import { verifyGithubWebhook } from '../github/webhook'
import { useCryptoReplacement } from './__test-utils__/crypto'
import { bodyBytesOf, bytesOfBase64, bytesOfHex, hmacKey, hmacSha256, matchesAny, utf8Of } from './digest'

const UNAVAILABLE =
  'Web Crypto is unavailable: this runtime has no crypto.subtle, which webhook verification needs; a browser gives it only to a secure context.'

const GITHUB_HEADERS = { 'x-hub-signature-256': 'sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17' }

/**
 * The HMAC-SHA-256 of some bytes under a key, in hexadecimal, through the code under test.
 *
 * @param key - The key's bytes.
 * @param data - The bytes signed.
 * @returns The digest in lower-case hexadecimal.
 */
async function hexOf(key: Uint8Array<ArrayBuffer>, data: Uint8Array<ArrayBuffer>): Promise<string> {
  return Buffer.from(await hmacSha256(await hmacKey(key), data)).toString('hex')
}

describe('hmacSha256', () => {
  it("answers GitHub's published vector", async () => {
    expect(await hexOf(utf8Of("It's a Secret to Everybody"), utf8Of('Hello, World!'))).toBe(
      '757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17'
    )
  })

  it("answers RFC 4231's second test case", async () => {
    expect(await hexOf(utf8Of('Jefe'), utf8Of('what do ya want for nothing?'))).toBe(
      '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843'
    )
  })

  it('answers a key that is not ASCII over a body that is not UTF-8', async () => {
    expect(await hexOf(utf8Of('clé-secrète'), new Uint8Array([0xff, 0x00, 0xfe]))).toBe(
      '8fcf14dcffa25bc22e059d5315d5b2746a9303a53fd3a25d1496ecc2f9bd8240'
    )
  })

  it("answers Standard Webhooks' published vector under a key given in base64", async () => {
    const digest = await hmacSha256(
      await hmacKey(bytesOfBase64('MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw')),
      utf8Of('msg_p5jXN8AQM9LWM0D4loKWxJek.1614265330.{"test": 2432232314}')
    )
    expect(Buffer.from(digest).toString('base64')).toBe('g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=')
  })
})

describe('bytesOfHex', () => {
  it('decodes digits and letters', () => {
    expect([...bytesOfHex('00ff7a09')]).toEqual([0x00, 0xff, 0x7a, 0x09])
  })
})

describe('bytesOfBase64', () => {
  it('decodes padded base64', () => {
    expect([...bytesOfBase64('AP9+/w==')]).toEqual([0x00, 0xff, 0x7e, 0xff])
  })
})

describe('bodyBytesOf', () => {
  it('takes a text as its UTF-8 bytes', () => {
    expect([...(bodyBytesOf('é') ?? [])]).toEqual([0xc3, 0xa9])
  })

  it('takes a Uint8Array as the view it is', () => {
    const body = new Uint8Array([1, 2, 3])
    expect(bodyBytesOf(body)).toBe(body)
  })

  it.each([
    ['a number', 5],
    ['a view of another type', new Uint16Array(2)],
    ['an ArrayBuffer', new ArrayBuffer(2)],
    ['a Uint8Array on a SharedArrayBuffer', new Uint8Array(new SharedArrayBuffer(2))],
  ])('refuses %s', (_name, body) => {
    expect(bodyBytesOf(body)).toBe(null)
  })
})

describe('matchesAny', () => {
  const bytes = (...values: number[]): Uint8Array<ArrayBuffer> => new Uint8Array(values)

  it('answers true for equal bytes', async () => {
    expect(await matchesAny(bytes(1, 2, 3), [bytes(1, 2, 3)])).toBe(true)
  })

  it('answers false for one byte different', async () => {
    expect(await matchesAny(bytes(1, 2, 3), [bytes(1, 2, 4)])).toBe(false)
  })

  it('answers false for a prefix', async () => {
    expect(await matchesAny(bytes(0x61, 0x62, 0x63), [bytes(0x61, 0x62)])).toBe(false)
  })

  it('answers false for empty bytes against bytes', async () => {
    expect(await matchesAny(bytes(), [bytes(1)])).toBe(false)
  })

  it('answers true for empty bytes against empty bytes', async () => {
    expect(await matchesAny(bytes(), [bytes()])).toBe(true)
  })

  it('answers true when only the second of two values matches', async () => {
    expect(await matchesAny(bytes(1, 2, 3), [bytes(9), bytes(1, 2, 3)])).toBe(true)
  })

  it('answers true when the first of two values matches', async () => {
    expect(await matchesAny(bytes(1, 2, 3), [bytes(1, 2, 3), bytes(9)])).toBe(true)
  })

  it('answers false for no values', async () => {
    expect(await matchesAny(bytes(1, 2, 3), [])).toBe(false)
  })
})

describe('a runtime without Web Crypto', () => {
  const replaceCrypto = useCryptoReplacement()

  it('rejects a verifier where there is no crypto global', async () => {
    replaceCrypto(undefined)
    await expect(verifyGithubWebhook(GITHUB_HEADERS, 'Hello, World!', "It's a Secret to Everybody")).rejects.toMatchObject({
      message: UNAVAILABLE,
    })
  })

  it('rejects a verifier where the crypto global has no subtle, as outside a secure context', async () => {
    replaceCrypto({ getRandomValues: (array: Uint8Array) => array })
    await expect(verifyGithubWebhook(GITHUB_HEADERS, 'Hello, World!', "It's a Secret to Everybody")).rejects.toMatchObject({
      message: UNAVAILABLE,
    })
  })
})
