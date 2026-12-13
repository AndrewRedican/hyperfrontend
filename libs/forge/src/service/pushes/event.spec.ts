import type { HeldSecret } from '../environment'
import type { EventInput } from './event'
import { createHmac } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { checkPushEvent, verifyPushSignature } from '../../forge/push-event'
import { signPushEvent, writePushEvent } from './event'

const INPUT: EventInput = {
  event: 'push',
  id: '9f1c2a7be0d34c6f8a5e1b2c3d4e5f60',
  path: 'acme/widgets',
  url: 'https://git.acme.example/acme/widgets',
  ref: 'refs/heads/main',
  before: '1de61db98e4fb143d671656221295fc1a281fde0',
  after: 'eeb29a493ff6b725b0a798a4f1192ebffc273a62',
  pusher: { kind: 'person', profile: '4c0d9e5f6a7b8c9d0e1f2a3b4c5d6e7f', name: 'Owner Name' },
  at: 1765062000000,
}

const CURRENT = 'the-secret-in-use-now'
const PREVIOUS = 'the-secret-used-before'

/**
 * Holds a secret as the environment's reader does.
 *
 * @param value - The secret.
 * @returns The secret behind `reveal`.
 */
function held(value: string): HeldSecret {
  return { reveal: () => value }
}

describe('the push event against the reader a receiver uses', () => {
  it.each([
    ['a branch pushed by a person', INPUT],
    ['a person without a name', { ...INPUT, pusher: { kind: 'person', profile: '4c0d9e5f6a7b8c9d0e1f2a3b4c5d6e7f', name: null } }],
    ['a tag brought in by the pull mirror', { ...INPUT, event: 'tag', ref: 'refs/tags/v1.0.0', pusher: { kind: 'mirror', name: 'pull' } }],
    ['a change nobody is known to have made', { ...INPUT, pusher: { kind: 'unknown' } }],
    ['a ref created in a SHA-256 repository', { ...INPUT, before: '0'.repeat(64), after: 'a'.repeat(64) }],
  ] as [string, EventInput][])('writes %s as an event the reader accepts', (_name, input) => {
    expect(checkPushEvent(JSON.parse(writePushEvent(input).body))).not.toBeNull()
  })

  it('writes exactly the members of schema 1, the delivery id among them', () => {
    const written = writePushEvent(INPUT)
    expect(JSON.parse(written.body)).toEqual({
      schema: 1,
      event: 'push',
      delivery: written.delivery,
      repository: { id: INPUT.id, path: INPUT.path, url: INPUT.url },
      ref: INPUT.ref,
      before: INPUT.before,
      after: INPUT.after,
      pusher: INPUT.pusher,
      at: INPUT.at,
    })
  })

  it('gives every event a delivery id of its own', () => {
    expect(writePushEvent(INPUT).delivery).not.toBe(writePushEvent(INPUT).delivery)
  })
})

describe('signPushEvent', () => {
  const { body } = writePushEvent(INPUT)

  it('signs under one secret with one value, sha256= and the HMAC-SHA256 of the body in lower-case hexadecimal', () => {
    expect(signPushEvent(body, [held(CURRENT)])).toBe(`sha256=${createHmac('sha256', CURRENT).update(body).digest('hex')}`)
  })

  it('signs under two secrets with two values, the first secret first, separated by a comma and a space', () => {
    expect(signPushEvent(body, [held(CURRENT), held(PREVIOUS)])).toBe(
      [CURRENT, PREVIOUS].map((secret) => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`).join(', ')
    )
  })

  it('writes a single value the reader accepts under the secret it was signed with', () => {
    expect(verifyPushSignature(body, signPushEvent(body, [held(CURRENT)]), CURRENT)).toBe(true)
  })

  it('writes a single value the reader refuses under another secret', () => {
    expect(verifyPushSignature(body, signPushEvent(body, [held(CURRENT)]), PREVIOUS)).toBe(false)
  })

  it.each([
    ['the secret in use', CURRENT],
    ['the previous secret', PREVIOUS],
  ])('writes two values the reader accepts under %s', (_name, secret) => {
    expect(verifyPushSignature(body, signPushEvent(body, [held(CURRENT), held(PREVIOUS)]), secret)).toBe(true)
  })

  it('writes two values the reader refuses under a secret that is neither', () => {
    expect(verifyPushSignature(body, signPushEvent(body, [held(CURRENT), held(PREVIOUS)]), 'a-secret-nobody-holds')).toBe(false)
  })

  it('writes values the reader refuses for a body changed by one character', () => {
    expect(verifyPushSignature(body.replace('acme/widgets', 'acme/widgetz'), signPushEvent(body, [held(CURRENT)]), CURRENT)).toBe(false)
  })

  it('signs the UTF-8 bytes of a body and keys by the UTF-8 bytes of a secret', () => {
    const named = writePushEvent({ ...INPUT, pusher: { kind: 'person', profile: '4c0d9e5f6a7b8c9d0e1f2a3b4c5d6e7f', name: 'Zoë 東' } }).body
    expect(verifyPushSignature(Buffer.from(named, 'utf8'), signPushEvent(named, [held('clé-secrète-de-16+')]), 'clé-secrète-de-16+')).toBe(
      true
    )
  })

  it('answers nothing of a secret', () => {
    expect(signPushEvent(body, [held(CURRENT), held(PREVIOUS)])).toMatch(/^sha256=[0-9a-f]{64}, sha256=[0-9a-f]{64}$/)
  })
})
