import type { WebhookReading } from '../webhook'
import { createHash, createHmac } from 'node:crypto'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { forgeWebhookTypeOf, readForgeWebhook } from './event'

const SECRET = 'a-hook-secret'

// note: The documented event of the push event's contract.
const EVENT = {
  schema: 1,
  event: 'push',
  delivery: '3b241101-e2bb-4255-8caf-4136c566a962',
  repository: { id: '9f1c2a7be0d34c6f8a5e1b2c3d4e5f60', path: 'acme/widgets', url: 'https://git.acme.example/acme/widgets' },
  ref: 'refs/heads/main',
  before: '1de61db98e4fb143d671656221295fc1a281fde0',
  after: 'eeb29a493ff6b725b0a798a4f1192ebffc273a62',
  pusher: { kind: 'person', profile: '4c0d9e5f6a7b8c9d0e1f2a3b4c5d6e7f', name: 'Owner Name' },
  at: 1765062000000,
}

// how: Reads a body delivered under an event, signed with the secret.
function read(event: string | undefined, body: string): Promise<WebhookReading> {
  const headers = {
    'x-forge-signature-256': `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`,
    ...(event === undefined ? {} : { 'x-forge-event': event }),
  }
  return readForgeWebhook(headers, body, SECRET)
}

describe('readForgeWebhook', () => {
  it("reads a push as a ref event, keyed by the body's delivery", async () => {
    expect(await read('push', stringify(EVENT))).toEqual({
      event: {
        kind: 'forge',
        name: 'push',
        delivery: '3b241101-e2bb-4255-8caf-4136c566a962',
        type: 'ref',
        repository: { path: 'acme/widgets', url: 'https://git.acme.example/acme/widgets' },
        ref: 'refs/heads/main',
        before: '1de61db98e4fb143d671656221295fc1a281fde0',
        after: 'eeb29a493ff6b725b0a798a4f1192ebffc273a62',
      },
      problem: null,
      member: null,
    })
  })

  it('reads a tag as a ref event', async () => {
    const { event } = await read('tag', stringify({ ...EVENT, event: 'tag', ref: 'refs/tags/v1.0.0' }))
    expect(event?.type === 'ref' ? event.ref : event).toBe('refs/tags/v1.0.0')
  })

  it('refuses a body whose event is not the one its header names', async () => {
    expect(await read('tag', stringify(EVENT))).toEqual({ event: null, problem: 'event', member: '/event' })
  })

  it('refuses a body with a member the push event does not know, naming no member', async () => {
    expect(await read('push', stringify({ ...EVENT, extra: true }))).toEqual({ event: null, problem: 'event', member: null })
  })

  it('counts an event present only on the prototype as missing', async () => {
    const body = `{"__proto__":{"event":"push"},${stringify({ ...EVENT, event: undefined }).slice(1)}`
    expect((await read('push', body)).member).toBe('/event')
  })

  it('refuses a body that is not JSON', async () => {
    expect((await read('push', 'push')).problem).toBe('body')
  })

  it("reads a signed push resent under an unknown event as another event, keyed by the body's digest", async () => {
    const body = stringify(EVENT)
    expect((await read('ping', body)).event).toEqual({
      kind: 'forge',
      name: 'ping',
      delivery: createHash('sha256').update(body).digest('base64url'),
      type: 'other',
    })
  })

  it('refuses a delivery its secret did not sign', async () => {
    expect((await readForgeWebhook({ 'x-forge-event': 'push' }, stringify(EVENT), SECRET)).problem).toBe('signature')
  })
})

describe('forgeWebhookTypeOf', () => {
  it.each([
    ['push', 'ref'],
    ['tag', 'ref'],
    ['workflow_run', 'other'],
    [undefined, 'other'],
  ])('reads %s as %s', (event, type) => {
    expect(forgeWebhookTypeOf({ 'x-forge-event': event })).toBe(type)
  })
})
