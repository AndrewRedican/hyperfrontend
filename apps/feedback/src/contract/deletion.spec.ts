import { describe, expect, it } from '@hyperfrontend/testing'
import { createDeletionKey, deletionCode, holdsKey, readDeletionCode } from './deletion'

/**
 * A source of random bytes that answers every byte with one value.
 *
 * @param byte - The value.
 * @returns The source.
 */
const fixed =
  (byte: number) =>
  (size: number): Uint8Array =>
    new Uint8Array(size).fill(byte)

const SECRET = '0123456789abcdefghjkmnpqrs'

describe('createDeletionKey', () => {
  it('draws 26 letters from the source it is given', () => {
    expect(createDeletionKey(fixed(33)).secret).toBe('1'.repeat(26))
  })

  it('keeps the SHA-256 digest of the secret in hexadecimal', () => {
    expect(createDeletionKey(fixed(33)).digest).toMatch(/^[0-9a-f]{64}$/)
  })

  it('draws from the system source when given none', () => {
    expect(createDeletionKey().secret).toMatch(/^[0-9a-hjkmnp-tv-z]{26}$/)
  })
})

describe('deletionCode and readDeletionCode', () => {
  it('writes the reference and the secret as one code', () => {
    expect(deletionCode('fb-mxci7eo0-k7q2m9xw4t', SECRET)).toBe(`fb-mxci7eo0-k7q2m9xw4t-${SECRET}`)
  })

  it('reads a code back in either case and with spaces around it', () => {
    expect(readDeletionCode(` FB-MXCI7EO0-K7Q2M9XW4T-${SECRET.toUpperCase()} `)).toEqual({
      id: '001796601600000-k7q2m9xw4t',
      secret: SECRET,
    })
  })

  it.each([
    ['a reference alone', 'fb-mxci7eo0-k7q2m9xw4t'],
    ['a short secret', `fb-mxci7eo0-k7q2m9xw4t-${SECRET.slice(1)}`],
    ['a secret with a letter outside the alphabet', `fb-mxci7eo0-k7q2m9xw4t-${SECRET.slice(1)}u`],
    ['no reference', SECRET],
    ['no hyphen at all', 'deletion'],
  ])('reads nothing from %s', (_case, text) => {
    expect(readDeletionCode(text)).toBeNull()
  })
})

describe('holdsKey', () => {
  it('holds the secret its digest was made from', () => {
    const key = createDeletionKey()
    expect(holdsKey(key.secret, key.digest)).toBe(true)
  })

  it('refuses any other secret', () => {
    expect(holdsKey(SECRET, createDeletionKey(fixed(33)).digest)).toBe(false)
  })
})
