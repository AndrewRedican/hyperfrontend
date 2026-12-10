import { createHmac } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { checkPushEvent, verifyPushSignature } from './push-event'

const EVENT = {
  schema: 1,
  event: 'push',
  delivery: '3b241101-e2bb-4255-8caf-4136c566a962',
  repository: {
    id: '9f1c2a7be0d34c6f8a5e1b2c3d4e5f60',
    path: 'hyperfrontend/hyperfrontend',
    url: 'https://forge.example/hyperfrontend/hyperfrontend',
  },
  ref: 'refs/heads/main',
  before: '1de61db98e4fb143d671656221295fc1a281fde0',
  after: 'eeb29a493ff6b725b0a798a4f1192ebffc273a62',
  pusher: { kind: 'person', profile: '4c0d9e5f6a7b8c9d0e1f2a3b4c5d6e7f', name: 'Owner Name' },
  at: 1765062000000,
} as const

const SHA256_ZERO = '0'.repeat(64)
const SHA256_ID = 'a'.repeat(64)

describe('checkPushEvent', () => {
  it.each([
    ['the documented event', EVENT],
    ['a tag', { ...EVENT, event: 'tag', ref: 'refs/tags/v1.0.0' }],
    ['a SHA-256 repository creating a ref', { ...EVENT, before: SHA256_ZERO, after: SHA256_ID }],
    ['a person without a name', { ...EVENT, pusher: { kind: 'person', profile: EVENT.pusher.profile, name: null } }],
    ['the pull mirror', { ...EVENT, pusher: { kind: 'mirror', name: 'pull' } }],
    ['an unknown pusher', { ...EVENT, pusher: { kind: 'unknown' } }],
    ['an http address', { ...EVENT, repository: { ...EVENT.repository, url: 'http://127.0.0.1:8080/e2e/public' } }],
  ])('accepts %s', (_name, value) => {
    expect(checkPushEvent(value)).toBe(value)
  })

  it.each([
    ['null', null],
    ['a list', [EVENT]],
    ['a text', 'push'],
    ['an extra member', { ...EVENT, extra: true }],
    ['a missing member', { ...EVENT, at: undefined }],
    ['schema 2', { ...EVENT, schema: 2 }],
    ['an unknown event', { ...EVENT, event: 'delete' }],
    ['a delivery that is not a UUID', { ...EVENT, delivery: 'delivery-1' }],
    ['a delivery of version 1', { ...EVENT, delivery: '3b241101-e2bb-1255-8caf-4136c566a962' }],
    ['a delivery that is a number', { ...EVENT, delivery: 7 }],
    ['a repository that is null', { ...EVENT, repository: null }],
    ['a repository with an extra member', { ...EVENT, repository: { ...EVENT.repository, owner: 'x' } }],
    ['a repository id in upper case', { ...EVENT, repository: { ...EVENT.repository, id: EVENT.repository.id.toUpperCase() } }],
    ['a repository id that is a number', { ...EVENT, repository: { ...EVENT.repository, id: 1 } }],
    ['a path of one segment', { ...EVENT, repository: { ...EVENT.repository, path: 'hyperfrontend' } }],
    ['a path that is a number', { ...EVENT, repository: { ...EVENT.repository, path: 1 } }],
    ['an address of another scheme', { ...EVENT, repository: { ...EVENT.repository, url: 'ftp://forge.example/a/b' } }],
    ['an address with a control character', { ...EVENT, repository: { ...EVENT.repository, url: 'https://forge.example/a\n' } }],
    ['an address that is a number', { ...EVENT, repository: { ...EVENT.repository, url: 1 } }],
    ['a push of a tag', { ...EVENT, ref: 'refs/tags/v1' }],
    ['a tag event for a branch', { ...EVENT, event: 'tag' }],
    ['a ref that is only its prefix', { ...EVENT, ref: 'refs/heads/' }],
    ['a ref with a space', { ...EVENT, ref: 'refs/heads/a b' }],
    ['a ref with a control character', { ...EVENT, ref: 'refs/heads/a\u0085' }],
    ['a ref that is a number', { ...EVENT, ref: 1 }],
    ['a before that is a number', { ...EVENT, before: 1 }],
    ['an after that is a number', { ...EVENT, after: 1 }],
    ['an abbreviated id', { ...EVENT, before: '1de61db' }],
    ['an after of another hash', { ...EVENT, after: SHA256_ID }],
    ['an id in upper case', { ...EVENT, after: EVENT.after.toUpperCase() }],
    ['a person with an extra member', { ...EVENT, pusher: { ...EVENT.pusher, email: 'a@b.c' } }],
    ['a person of another kind', { ...EVENT, pusher: { ...EVENT.pusher, kind: 'robot' } }],
    ['a person whose profile is short', { ...EVENT, pusher: { ...EVENT.pusher, profile: 'abc' } }],
    ['a person whose profile is a number', { ...EVENT, pusher: { ...EVENT.pusher, profile: 1 } }],
    ['a person with an empty name', { ...EVENT, pusher: { ...EVENT.pusher, name: '' } }],
    ['a person with a name over 100 characters', { ...EVENT, pusher: { ...EVENT.pusher, name: 'n'.repeat(101) } }],
    ['a person with a name holding a control character', { ...EVENT, pusher: { ...EVENT.pusher, name: 'a\u0000' } }],
    ['a person whose name is a number', { ...EVENT, pusher: { ...EVENT.pusher, name: 1 } }],
    ['a mirror that pushes', { ...EVENT, pusher: { kind: 'mirror', name: 'push' } }],
    ['a mirror of another kind', { ...EVENT, pusher: { kind: 'person', name: 'pull' } }],
    ['an unknown pusher of another kind', { ...EVENT, pusher: { kind: 'person' } }],
    ['a pusher that is a text', { ...EVENT, pusher: 'unknown' }],
    ['a time that is a text', { ...EVENT, at: '1765062000000' }],
    ['a time with a fraction', { ...EVENT, at: 1.5 }],
    ['a time before the epoch', { ...EVENT, at: -1 }],
  ])('refuses %s', (_name, value) => {
    expect(checkPushEvent(value)).toBeNull()
  })
})

describe('verifyPushSignature', () => {
  const body = JSON.stringify(EVENT)
  const signature = `sha256=${createHmac('sha256', 'the-hook-secret').update(body).digest('hex')}`

  it('accepts the signature of the body under its secret', () => {
    expect(verifyPushSignature(body, signature, 'the-hook-secret')).toBe(true)
  })

  it('accepts the body given as its bytes', () => {
    expect(verifyPushSignature(new TextEncoder().encode(body), signature, 'the-hook-secret')).toBe(true)
  })

  it('refuses the signature under another secret', () => {
    expect(verifyPushSignature(body, signature, 'another-secret')).toBe(false)
  })

  it('refuses a body that changed', () => {
    expect(verifyPushSignature(`${body} `, signature, 'the-hook-secret')).toBe(false)
  })

  const previous = `sha256=${createHmac('sha256', 'the-previous-secret').update(body).digest('hex')}`

  it('accepts two values when the first is the signature under its secret', () => {
    expect(verifyPushSignature(body, `${signature}, ${previous}`, 'the-hook-secret')).toBe(true)
  })

  it('accepts two values when the second is the signature under its secret', () => {
    expect(verifyPushSignature(body, `${signature}, ${previous}`, 'the-previous-secret')).toBe(true)
  })

  it('refuses two values when neither is the signature under its secret', () => {
    expect(verifyPushSignature(body, `${signature}, ${previous}`, 'another-secret')).toBe(false)
  })

  it.each([
    ['no header', undefined],
    ['a list separated by a comma alone', `${signature},${previous}`],
    ['a list separated by a space alone', `${signature} ${previous}`],
    ['a list that ends with its separator', `${signature}, `],
    ['a list with an empty value', `${signature}, , ${previous}`],
    ['a digest of the wrong length', signature.slice(0, -2)],
    ['another algorithm', signature.replace('sha256=', 'sha1=')],
    ['a digest in upper case', `sha256=${signature.slice(7).toUpperCase()}`],
  ])('refuses %s', (_name, header) => {
    expect(verifyPushSignature(body, header, 'the-hook-secret')).toBe(false)
  })
})
