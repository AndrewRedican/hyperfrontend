import { createHash } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { readWebhook, verifyWebhook, webhookTypeOf } from './webhook'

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

// note: The published delivery under each host's signature header.
const SIGNED_BY = [
  ['github', { 'x-hub-signature-256': `sha256=${DIGEST}` }],
  ['forgejo', { 'x-forgejo-signature': DIGEST }],
  ['forge', { 'x-forge-signature-256': `sha256=${DIGEST}` }],
  ['gitlab', { 'x-gitlab-token': SECRET }],
] as const

describe('verifyWebhook', () => {
  it.each(SIGNED_BY)("dispatches a delivery from %s to that host's verifier", async (kind, headers) => {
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

describe('readWebhook', () => {
  it.each(SIGNED_BY)("dispatches a delivery from %s to that host's reader", async (kind, headers) => {
    expect((await readWebhook(kind, headers, BODY, SECRET)).event).toEqual({
      kind,
      name: null,
      delivery: createHash('sha256').update(BODY).digest('base64url'),
      type: 'other',
    })
  })

  it.each([
    ['accepts', 1614265330000, null],
    ['refuses an hour later', 1614268930000, 'signature'],
  ])("passes the options to GitLab's reader: %s the signed delivery", async (_name, now, problem) => {
    expect((await readWebhook('gitlab', SIGNED, SIGNED_BODY, SIGNING_TOKEN, { now })).problem).toBe(problem)
  })

  it('refuses a kind it does not know as a signature it cannot check', async () => {
    expect(await readWebhook('bitbucket' as 'github', { 'x-hub-signature-256': `sha256=${DIGEST}` }, BODY, SECRET)).toEqual({
      event: null,
      problem: 'signature',
      member: null,
    })
  })
})

describe('webhookTypeOf', () => {
  it.each([
    ['github', { 'x-github-event': 'push' }, 'ref'],
    ['gitlab', { 'x-gitlab-event': 'Pipeline Hook' }, 'run'],
    ['forgejo', { 'x-forgejo-event-type': 'workflow_run_success' }, 'run'],
    ['forge', { 'x-forge-event': 'tag' }, 'ref'],
    ['bitbucket', { 'x-github-event': 'push' }, 'other'],
  ] as const)("reads a delivery from %s by that host's header", (kind, headers, type) => {
    expect(webhookTypeOf(kind as 'github', headers)).toBe(type)
  })
})
