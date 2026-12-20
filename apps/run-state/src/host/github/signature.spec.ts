import { describe, expect, it } from '@hyperfrontend/testing'
import { WEBHOOK_SECRET } from '../../__test-utils__/run'
import { signatureOf } from './__test-utils__/deliveries'
import { isSignedDelivery } from './signature'

const BODY = '{"action":"requested"}'

describe('isSignedDelivery', () => {
  it('accepts a body signed with the secret', () => {
    expect(isSignedDelivery(signatureOf(BODY), Buffer.from(BODY), WEBHOOK_SECRET)).toBe(true)
  })

  it('refuses a body signed with another secret', () => {
    expect(isSignedDelivery(signatureOf(BODY, 'another-secret-of-at-least-32-characters'), Buffer.from(BODY), WEBHOOK_SECRET)).toBe(false)
  })

  it('refuses a body other than the one signed', () => {
    expect(isSignedDelivery(signatureOf(BODY), Buffer.from(`${BODY} `), WEBHOOK_SECRET)).toBe(false)
  })

  it.each([
    ['no header', undefined],
    ['two headers', [signatureOf(BODY), signatureOf(BODY)]],
    ['the digest in capitals', signatureOf(BODY).toUpperCase().replace('SHA256=', 'sha256=')],
    ['another scheme', signatureOf(BODY).replace('sha256=', 'sha1=')],
    ['a digest cut short', signatureOf(BODY).slice(0, -2)],
  ])('refuses %s', (_title, header) => {
    expect(isSignedDelivery(header, Buffer.from(BODY), WEBHOOK_SECRET)).toBe(false)
  })
})
