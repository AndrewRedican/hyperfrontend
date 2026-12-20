import { createHmac } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { recordingCrypto, useCryptoReplacement } from '../signature/__test-utils__/crypto'
import { verifyGithubWebhook } from './webhook'

// note: GitHub's published test delivery.
const SECRET = "It's a Secret to Everybody"
const BODY = 'Hello, World!'
const SIGNATURE = 'sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17'

/**
 * The header GitHub would send for a body under a secret, computed by node:crypto.
 *
 * @param body - What was signed.
 * @param secret - The key, as text.
 * @returns `sha256=` and the digest in lower-case hexadecimal.
 */
function signatureOf(body: string | Uint8Array, secret = SECRET): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`
}

/**
 * A `Buffer` of a body small enough to be a slice of Node's shared pool.
 *
 * @returns The pooled buffer.
 */
function pooledBody(): Buffer {
  return Buffer.from(BODY)
}

describe('verifyGithubWebhook', () => {
  describe('accepts', () => {
    it("GitHub's published delivery, as a text", async () => {
      expect(await verifyGithubWebhook({ 'X-Hub-Signature-256': SIGNATURE }, BODY, SECRET)).toBe(true)
    })

    it("GitHub's published delivery, as bytes", async () => {
      expect(await verifyGithubWebhook({ 'x-hub-signature-256': SIGNATURE }, new TextEncoder().encode(BODY), SECRET)).toBe(true)
    })

    it('a body in a Buffer that is a slice of the shared pool', async () => {
      expect(await verifyGithubWebhook({ 'x-hub-signature-256': SIGNATURE }, pooledBody(), SECRET)).toBe(true)
    })

    it('a view with an offset into a larger buffer, holding other bytes around it', async () => {
      const buffer = new Uint8Array(64).fill(0x7a)
      buffer.set(new TextEncoder().encode(BODY), 10)
      expect(await verifyGithubWebhook({ 'x-hub-signature-256': SIGNATURE }, buffer.subarray(10, 10 + BODY.length), SECRET)).toBe(true)
    })

    it('a Headers', async () => {
      expect(await verifyGithubWebhook(new Headers({ 'X-Hub-Signature-256': SIGNATURE }), BODY, SECRET)).toBe(true)
    })

    it('a secret that is not ASCII over a body that is not UTF-8', async () => {
      const body = new Uint8Array([0xff, 0x00, 0xfe])
      const header = 'sha256=8fcf14dcffa25bc22e059d5315d5b2746a9303a53fd3a25d1496ecc2f9bd8240'
      expect(await verifyGithubWebhook({ 'x-hub-signature-256': header }, body, 'clé-secrète')).toBe(true)
    })
  })

  it('is given a pooled Buffer for the case above', () => {
    expect(pooledBody().byteOffset).toBeGreaterThan(0)
  })

  describe('refuses', () => {
    it('a delivery signed with another secret', async () => {
      expect(await verifyGithubWebhook({ 'x-hub-signature-256': signatureOf(BODY, 'another secret') }, BODY, SECRET)).toBe(false)
    })

    it('a body other than the one signed', async () => {
      expect(await verifyGithubWebhook({ 'x-hub-signature-256': SIGNATURE }, `${BODY} `, SECRET)).toBe(false)
    })

    it.each([
      ['no header', {}],
      ['two headers as a list', { 'x-hub-signature-256': [SIGNATURE, SIGNATURE] }],
      ['two headers as two keys', { 'x-hub-signature-256': SIGNATURE, 'X-Hub-Signature-256': SIGNATURE }],
      ['two headers joined', { 'x-hub-signature-256': `${SIGNATURE}, ${SIGNATURE}` }],
      ['the digest in capitals', { 'x-hub-signature-256': SIGNATURE.toUpperCase().replace('SHA256=', 'sha256=') }],
      ['another scheme', { 'x-hub-signature-256': SIGNATURE.replace('sha256=', 'sha1=') }],
      ['a digest cut short', { 'x-hub-signature-256': SIGNATURE.slice(0, -2) }],
      ['the scheme with nothing after it', { 'x-hub-signature-256': 'sha256=' }],
      ['a padded value', { 'x-hub-signature-256': ` ${SIGNATURE} ` }],
    ])('%s', async (_name, headers) => {
      expect(await verifyGithubWebhook(headers, BODY, SECRET)).toBe(false)
    })

    it('an empty secret', async () => {
      expect(await verifyGithubWebhook({ 'x-hub-signature-256': signatureOf(BODY, '') }, BODY, '')).toBe(false)
    })

    it('a secret of another type', async () => {
      expect(await verifyGithubWebhook({ 'x-hub-signature-256': SIGNATURE }, BODY, 5 as unknown as string)).toBe(false)
    })

    it('a body of another type', async () => {
      expect(await verifyGithubWebhook({ 'x-hub-signature-256': SIGNATURE }, 5 as unknown as string, SECRET)).toBe(false)
    })

    it('a Uint8Array on a SharedArrayBuffer', async () => {
      const body = new Uint8Array(new SharedArrayBuffer(BODY.length))
      body.set(new TextEncoder().encode(BODY))
      expect(await verifyGithubWebhook({ 'x-hub-signature-256': SIGNATURE }, body as Uint8Array, SECRET)).toBe(false)
    })
  })

  describe('calls Web Crypto', () => {
    const replaceCrypto = useCryptoReplacement()

    it("three times to sign and twice to import a key for a well-formed header with a wrong digest: the body's digest, then both sides of the comparison", async () => {
      const calls = { sign: 0, importKey: 0 }
      replaceCrypto(recordingCrypto(calls))
      await verifyGithubWebhook({ 'x-hub-signature-256': signatureOf(BODY, 'another secret') }, BODY, SECRET)
      expect(calls).toEqual({ sign: 3, importKey: 2 })
    })

    it('never for a malformed header', async () => {
      const calls = { sign: 0, importKey: 0 }
      replaceCrypto(recordingCrypto(calls))
      await verifyGithubWebhook({ 'x-hub-signature-256': 'sha1=0' }, BODY, SECRET)
      expect(calls).toEqual({ sign: 0, importKey: 0 })
    })
  })
})
