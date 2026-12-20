import { createHmac } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { recordingCrypto, useCryptoReplacement } from '../signature/__test-utils__/crypto'
import { verifyForgejoWebhook } from './webhook'

// note: GitHub's published test delivery, whose digest Forgejo sends with no scheme before it.
const SECRET = "It's a Secret to Everybody"
const BODY = 'Hello, World!'
const DIGEST = '757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17'
const OTHER_DIGEST = createHmac('sha256', 'another secret').update(BODY).digest('hex')

describe('verifyForgejoWebhook', () => {
  it('accepts the digest in X-Forgejo-Signature', async () => {
    expect(await verifyForgejoWebhook({ 'X-Forgejo-Signature': DIGEST }, BODY, SECRET)).toBe(true)
  })

  it('accepts the digest in X-Gitea-Signature alone', async () => {
    expect(await verifyForgejoWebhook({ 'X-Gitea-Signature': DIGEST }, BODY, SECRET)).toBe(true)
  })

  it('accepts a valid X-Forgejo-Signature beside a wrong X-Gitea-Signature', async () => {
    expect(await verifyForgejoWebhook({ 'x-forgejo-signature': DIGEST, 'x-gitea-signature': OTHER_DIGEST }, BODY, SECRET)).toBe(true)
  })

  it('refuses an empty X-Forgejo-Signature beside a valid X-Gitea-Signature: a present header is never passed over', async () => {
    expect(await verifyForgejoWebhook({ 'x-forgejo-signature': '', 'x-gitea-signature': DIGEST }, BODY, SECRET)).toBe(false)
  })

  it('refuses two X-Forgejo-Signature keys beside a valid X-Gitea-Signature: a repeated header is present', async () => {
    const headers = { 'x-forgejo-signature': DIGEST, 'X-Forgejo-Signature': DIGEST, 'x-gitea-signature': DIGEST }
    expect(await verifyForgejoWebhook(headers, BODY, SECRET)).toBe(false)
  })

  it.each([
    ['the empty headers of a hook with no secret', { 'x-forgejo-signature': '', 'x-gitea-signature': '', 'x-hub-signature-256': '' }],
    ['the digest in capitals', { 'x-forgejo-signature': DIGEST.toUpperCase() }],
    ["GitHub's scheme before the digest", { 'x-forgejo-signature': `sha256=${DIGEST}` }],
    ['a digest under another secret', { 'x-forgejo-signature': OTHER_DIGEST }],
    ['no header', {}],
  ])('refuses %s', async (_name, headers) => {
    expect(await verifyForgejoWebhook(headers, BODY, SECRET)).toBe(false)
  })

  it('refuses an empty secret', async () => {
    expect(await verifyForgejoWebhook({ 'x-forgejo-signature': DIGEST }, BODY, '')).toBe(false)
  })

  it('refuses a body of another type', async () => {
    expect(await verifyForgejoWebhook({ 'x-forgejo-signature': DIGEST }, null as unknown as string, SECRET)).toBe(false)
  })

  describe('calls Web Crypto', () => {
    const replaceCrypto = useCryptoReplacement()

    it('three times to sign for a well-formed header with a wrong digest', async () => {
      const calls = { sign: 0, importKey: 0 }
      replaceCrypto(recordingCrypto(calls))
      await verifyForgejoWebhook({ 'x-forgejo-signature': OTHER_DIGEST }, BODY, SECRET)
      expect(calls.sign).toBe(3)
    })
  })
})
