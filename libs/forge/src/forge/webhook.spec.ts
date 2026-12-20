import type { HeldSecret } from '../service/environment'
import { createHmac } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { signPushEvent } from '../service/pushes/event'
import { recordingCrypto, useCryptoReplacement } from '../signature/__test-utils__/crypto'
import { verifyForgeWebhook } from './webhook'

const BODY = '{"schema":1,"event":"push"}'
const CURRENT = 'the-current-hook-secret'
const PREVIOUS = 'the-previous-hook-secret'

/**
 * One value of the header Forge sends for the body under a secret, computed by node:crypto.
 *
 * @param secret - The key, as text.
 * @returns `sha256=` and the digest in lower-case hexadecimal.
 */
function valueOf(secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(BODY).digest('hex')}`
}

/**
 * A secret as an instance holds it.
 *
 * @param value - The secret.
 * @returns The held secret.
 */
function held(value: string): HeldSecret {
  return { reveal: () => value }
}

const BOTH = `${valueOf(CURRENT)}, ${valueOf(PREVIOUS)}`

describe('verifyForgeWebhook', () => {
  it('accepts one value', async () => {
    expect(await verifyForgeWebhook({ 'X-Forge-Signature-256': valueOf(CURRENT) }, BODY, CURRENT)).toBe(true)
  })

  it('accepts two values when the first matches', async () => {
    expect(await verifyForgeWebhook({ 'x-forge-signature-256': BOTH }, BODY, CURRENT)).toBe(true)
  })

  it('accepts two values when the second matches', async () => {
    expect(await verifyForgeWebhook({ 'x-forge-signature-256': BOTH }, BODY, PREVIOUS)).toBe(true)
  })

  it.each([
    ['under its current secret', CURRENT],
    ['under its previous secret', PREVIOUS],
  ])('accepts a delivery signPushEvent signed with two secrets, %s', async (_name, secret) => {
    const header = signPushEvent(BODY, [held(CURRENT), held(PREVIOUS)])
    expect(await verifyForgeWebhook({ 'x-forge-signature-256': header }, BODY, secret)).toBe(true)
  })

  it.each([
    ['two values neither of which matches', { 'x-forge-signature-256': BOTH }, 'another secret'],
    ['two values one of which is malformed', { 'x-forge-signature-256': `${valueOf(CURRENT)}, sha256=0` }, CURRENT],
    ['a lone separator', { 'x-forge-signature-256': ', ' }, CURRENT],
    ['the digest in capitals', { 'x-forge-signature-256': valueOf(CURRENT).toUpperCase().replace('SHA256=', 'sha256=') }, CURRENT],
    ['no header', {}, CURRENT],
    ['an empty secret', { 'x-forge-signature-256': valueOf(CURRENT) }, ''],
  ])('refuses %s', async (_name, headers, secret) => {
    expect(await verifyForgeWebhook(headers, BODY, secret)).toBe(false)
  })

  it('refuses a body of another type', async () => {
    expect(await verifyForgeWebhook({ 'x-forge-signature-256': valueOf(CURRENT) }, [] as unknown as string, CURRENT)).toBe(false)
  })

  describe('calls Web Crypto', () => {
    const replaceCrypto = useCryptoReplacement()

    it("four times to sign for two well-formed values that do not match: the body's digest, the expected value and the two provided", async () => {
      const calls = { sign: 0, importKey: 0 }
      replaceCrypto(recordingCrypto(calls))
      await verifyForgeWebhook({ 'x-forge-signature-256': BOTH }, BODY, 'another secret')
      expect(calls.sign).toBe(4)
    })
  })
})
