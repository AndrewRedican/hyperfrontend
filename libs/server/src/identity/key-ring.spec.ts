import type { KeyRing } from './types'
import { createHash } from 'node:crypto'
import { inspect } from 'node:util'
import { describe, expect, it } from '@hyperfrontend/testing'
import { ringOf, ringText } from './__test-utils__/rings'
import { asKeyRing, isKeyRing } from './key-ring'

/**
 * Writes a secret of a given length as base64url.
 *
 * @param bytes - How many bytes the secret has.
 * @param fill - The byte every position holds.
 * @returns The text of the secret.
 */
const secretOf = (bytes: number, fill = 7): string => Buffer.alloc(bytes, fill).toString('base64url')

const read = (text: string): KeyRing | undefined => asKeyRing().read(text)

describe('asKeyRing', () => {
  it('says what it expects', () => {
    expect(asKeyRing().expected).toBe(
      'a key ring: one to four comma-separated id:secret entries, each secret 32 to 64 random bytes in base64url'
    )
  })

  it('is marked secret, so a declaration cannot give it a fallback', () => {
    expect(asKeyRing().secret).toBe(true)
  })

  it('is frozen', () => {
    expect(Object.isFrozen(asKeyRing())).toBe(true)
  })

  it('reads one entry', () => {
    expect(read(ringText('k1'))?.ids).toEqual(['k1'])
  })

  it('reads four entries and keeps their order, current first', () => {
    expect(read(ringText('k4', 'k3', '2026-11', 'k1'))?.ids).toEqual(['k4', 'k3', '2026-11', 'k1'])
  })

  it('reads a secret of 32 bytes and one of 64', () => {
    expect(read(`a:${secretOf(32, 1)},b:${secretOf(64, 2)}`)?.ids).toEqual(['a', 'b'])
  })

  it('reveals the bytes of the secret under an id', () => {
    expect(Buffer.from(ringOf('k1').reveal('k1') as Uint8Array).equals(createHash('sha256').update('k1').digest())).toBe(true)
  })

  it('reveals a copy, so a change to it does not reach the ring', () => {
    const ring = ringOf('k1')
    ;(ring.reveal('k1') as Uint8Array).fill(0)
    expect(Buffer.from(ring.reveal('k1') as Uint8Array).equals(createHash('sha256').update('k1').digest())).toBe(true)
  })

  it('reveals nothing under an id it does not hold', () => {
    expect(ringOf('k1').reveal('k2')).toBeUndefined()
  })

  it('freezes the ring and its ids', () => {
    const ring = ringOf('k2', 'k1')
    expect([Object.isFrozen(ring), Object.isFrozen(ring.ids)]).toEqual([true, true])
  })

  for (const [title, text] of [
    ['an empty text', ''],
    ['five entries', ringText('k5', 'k4', 'k3', 'k2', 'k1')],
    ['an id with an upper-case letter', `K1:${secretOf(32)}`],
    ['an id of 17 characters', `${'k'.repeat(17)}:${secretOf(32)}`],
    ['an empty id', `:${secretOf(32)}`],
    ['a secret of 31 bytes', `k1:${secretOf(31)}`],
    ['a secret of 65 bytes', `k1:${secretOf(65)}`],
    ['an empty secret', 'k1:'],
    ['a secret that is not canonical base64url', `k1:${secretOf(32).slice(0, -1)}B`],
    ['a secret in the standard alphabet with padding', `k1:${Buffer.alloc(32, 0xff).toString('base64')}`],
    ['a repeated id', `k1:${secretOf(32, 1)},k1:${secretOf(32, 2)}`],
    ['a repeated secret', `k1:${secretOf(32)},k2:${secretOf(32)}`],
    ['a space after the comma', `k2:${secretOf(32, 1)}, k1:${secretOf(32, 2)}`],
    ['a trailing line feed', `${ringText('k1')}\n`],
    ['a trailing comma', `${ringText('k1')},`],
    ['a missing colon', `k1${secretOf(32)}`],
    ['a second colon', `k1:${secretOf(32)}:x`],
  ] as const) {
    it(`refuses ${title}`, () => {
      expect(read(text)).toBeUndefined()
    })
  }

  it('prints the mask through String', () => {
    expect(String(ringOf('k1'))).toBe('[secret]')
  })

  it('prints the mask in a template', () => {
    expect(`${ringOf('k1')}`).toBe('[secret]')
  })

  it('prints the mask through JSON', () => {
    expect(JSON.stringify({ keys: ringOf('k1') })).toBe('{"keys":"[secret]"}')
  })

  it('prints the mask through inspection', () => {
    expect(inspect(ringOf('k1'))).toBe('[secret]')
  })

  it('holds no secret among its own members', () => {
    expect(Object.keys(ringOf('k1')).sort()).toEqual(['ids', 'reveal', 'toJSON', 'toString'])
  })
})

describe('isKeyRing', () => {
  it('knows a ring the reader made', () => {
    expect(isKeyRing(ringOf('k2', 'k1'))).toBe(true)
  })

  it('accepts an object of the same shape', () => {
    expect(isKeyRing({ ids: ['k1'], reveal: () => new Uint8Array(32) })).toBe(true)
  })

  for (const [title, value] of [
    ['the text of a ring', ringText('k1')],
    ['undefined', undefined],
    ['null', null],
    ['a ring without ids', { ids: [], reveal: () => undefined }],
    ['a ring of five ids', { ids: ['a', 'b', 'c', 'd', 'e'], reveal: () => undefined }],
    ['a ring whose id is no key id', { ids: ['K1'], reveal: () => undefined }],
    ['a ring that lists an id twice', { ids: ['k1', 'k1'], reveal: () => undefined }],
    ['a ring whose ids are no array', { ids: 'k1', reveal: () => undefined }],
    ['a ring without reveal', { ids: ['k1'] }],
  ] as const) {
    it(`refuses ${title}`, () => {
      expect(isKeyRing(value)).toBe(false)
    })
  }
})
