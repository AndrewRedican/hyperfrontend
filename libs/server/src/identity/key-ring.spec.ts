import type { KeyRing } from './types'
import { createHash } from 'node:crypto'
import { inspect } from 'node:util'
import { describe, expect, it } from '@hyperfrontend/testing'
import { ringOf, ringText } from './__test-utils__/rings'
import { asKeyRing, isKeyRing, keyRingProblems } from './key-ring'

/**
 * Writes a secret of a given length as base64url.
 *
 * @param bytes - How many bytes the secret has.
 * @param fill - The byte every position holds.
 * @returns The text of the secret.
 */
const secretOf = (bytes: number, fill = 7): string => Buffer.alloc(bytes, fill).toString('base64url')

const read = (text: string): KeyRing | undefined => asKeyRing().read(text)

const NO_RING = '"keys" must be a key ring, as asKeyRing() reads one: one to four ids, each with a secret of its own of 32 to 64 bytes.'

const MARKER = 'marker-value-given'

/**
 * Stands in for a member of a ring that cannot be read.
 *
 * @throws {Error} Always, with a message a check must not repeat.
 */
const failing = (): never => {
  throw new Error(MARKER)
}

/**
 * Builds a ring by hand, as a service does over a key service or a file, without the reader.
 *
 * @param secrets - The secret under each id, current first: its bytes, or the byte that fills 32 of them.
 * @returns An object of the shape of a ring, which holds whatever it was given.
 */
const handRing = (secrets: Readonly<Record<string, Uint8Array | number>>): KeyRing => ({
  ids: Object.keys(secrets),
  reveal: (id: string) => {
    const secret = secrets[id]
    return typeof secret === 'number' ? Buffer.alloc(32, secret) : secret
  },
})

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

  it('accepts a hand-built ring whose secrets are 32 and 64 bytes', () => {
    expect(isKeyRing(handRing({ a: Buffer.alloc(32, 1), b: Buffer.alloc(64, 2) }))).toBe(true)
  })

  it('reveals each secret as a method of the ring, so a ring written as a class is one', () => {
    class VaultRing implements KeyRing {
      readonly ids = ['k1']
      private readonly held = Buffer.alloc(32, 3)
      reveal(): Uint8Array {
        return this.held
      }
    }
    expect(isKeyRing(new VaultRing())).toBe(true)
  })

  it('asks for the secret of every id once, in the order listed', () => {
    const asked: string[] = []
    isKeyRing({ ids: ['k2', 'k1'], reveal: (id: string) => (asked.push(id), ringOf('k2', 'k1').reveal(id)) })
    expect(asked).toEqual(['k2', 'k1'])
  })

  for (const [title, value] of [
    ['the text of a ring', ringText('k1')],
    ['undefined', undefined],
    ['null', null],
    ['a ring without ids', { ids: [], reveal: () => new Uint8Array(32) }],
    ['a ring of five ids', handRing({ a: 1, b: 2, c: 3, d: 4, e: 5 })],
    ['a ring whose id is no key id', handRing({ K1: 1 })],
    ['a ring that lists an id twice', { ids: ['k1', 'k1'], reveal: () => new Uint8Array(32) }],
    ['a ring whose ids are no array', { ids: 'k1', reveal: () => new Uint8Array(32) }],
    ['a ring without reveal', { ids: ['k1'] }],
    ['a ring that reveals nothing under an id it lists', { ids: ['k1'], reveal: () => undefined }],
    ['a ring that reveals nothing under its second id', { ids: ['k2', 'k1'], reveal: (id: string) => ringOf('k2').reveal(id) }],
    ['a ring whose secret is one byte', handRing({ k1: new Uint8Array([0]) })],
    ['a ring whose secret is the bytes of a passphrase', handRing({ k1: new TextEncoder().encode('correct horse battery staple') })],
    ['a ring whose secret is 31 bytes', handRing({ k1: Buffer.alloc(31, 7) })],
    ['a ring whose secret is 65 bytes', handRing({ k1: Buffer.alloc(65, 7) })],
    ['a ring whose secret is a text', { ids: ['k1'], reveal: () => 's'.repeat(32) }],
    ['a ring whose secret is an array of numbers', { ids: ['k1'], reveal: () => Array.from({ length: 32 }, () => 7) }],
    ['a ring whose secret is a buffer that is no view', { ids: ['k1'], reveal: () => new ArrayBuffer(32) }],
    ['a ring that promises its secret', { ids: ['k1'], reveal: () => Promise.resolve(new Uint8Array(32)) }],
    ['a ring that holds one secret under two ids', handRing({ k2: 4, k1: 4 })],
    ['a ring that throws when a secret is revealed', { ids: ['k1'], reveal: failing }],
    ['a ring that throws when its ids are read', Object.defineProperty({ reveal: () => new Uint8Array(32) }, 'ids', { get: failing })],
  ] as const) {
    it(`refuses ${title}`, () => {
      expect(isKeyRing(value)).toBe(false)
    })
  }
})

describe('keyRingProblems', () => {
  it('lists nothing for a ring the reader made', () => {
    expect(keyRingProblems('keys', ringOf('k2', 'k1'))).toEqual([])
  })

  it('names the option and says the whole rule in one line', () => {
    expect(keyRingProblems('keys', undefined)).toEqual([NO_RING])
  })

  it('names the option as the caller wrote it', () => {
    expect(keyRingProblems('sessions.keys', {})).toEqual([NO_RING.replace('"keys"', '"sessions.keys"')])
  })

  it('says the same line for a secret that is too short, and nothing of the secret', () => {
    expect(keyRingProblems('keys', handRing({ k1: new TextEncoder().encode(MARKER) }))).toEqual([NO_RING])
  })

  it('says the same line for a ring that throws, and nothing of what it threw', () => {
    expect(keyRingProblems('keys', { ids: ['k1'], reveal: failing })).toEqual([NO_RING])
  })
})
