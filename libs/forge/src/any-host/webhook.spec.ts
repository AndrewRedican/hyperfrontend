import { createHmac } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { verifyWebhook } from './webhook'

// note: GitHub's published test delivery, and Standard Webhooks' for GitLab's signing token.
const SECRET = "It's a Secret to Everybody"
const BODY = 'Hello, World!'
const DIGEST = '757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17'
const SIGNED = {
  'webhook-id': 'msg_p5jXN8AQM9LWM0D4loKWxJek',
  'webhook-timestamp': '1614265330',
  'webhook-signature': 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=',
}
const SIGNED_BODY = '{"test": 2432232314}'
const SIGNING_TOKEN = 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw'

describe('verifyWebhook', () => {
  it.each([
    ['github', { 'x-hub-signature-256': `sha256=${DIGEST}` }],
    ['forgejo', { 'x-forgejo-signature': DIGEST }],
    ['forge', { 'x-forge-signature-256': `sha256=${createHmac('sha256', SECRET).update(BODY).digest('hex')}` }],
    ['gitlab', { 'x-gitlab-token': SECRET }],
  ] as const)("dispatches a delivery from %s to that host's verifier", async (kind, headers) => {
    expect(await verifyWebhook(kind, headers, BODY, SECRET)).toBe(true)
  })

  it.each([
    ['accepts', 1614265330000, true],
    ['refuses an hour later', 1614268930000, false],
  ])("passes the options to GitLab's verifier: %s the signed delivery", async (_name, now, expected) => {
    expect(await verifyWebhook('gitlab', SIGNED, SIGNED_BODY, SIGNING_TOKEN, { now })).toBe(expected)
  })

  it('refuses a kind it does not know', async () => {
    expect(await verifyWebhook('bitbucket' as 'github', { 'x-hub-signature-256': `sha256=${DIGEST}` }, BODY, SECRET)).toBe(false)
  })
})
