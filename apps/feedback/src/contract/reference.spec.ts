import { describe, expect, it } from '@hyperfrontend/testing'
import { idOfReference, idTime, nameRecord, referenceOfId, timeOfId } from './reference'

const AT = 1796601600000

/**
 * A source of random bytes that hands out the same bytes every time.
 *
 * @param byte - The value every byte it hands out holds.
 * @returns The source.
 */
const fixed = (byte: number) => (size: number) => new Uint8Array(size).fill(byte)

describe('nameRecord', () => {
  it('names a record by its time and random letters', () => {
    expect(nameRecord(AT, fixed(33))).toEqual({ id: '001796601600000-1111111111', reference: 'fb-mxci7eo0-1111111111' })
  })

  it('writes ten letters of the alphabet from the system source', () => {
    expect(nameRecord(AT).reference).toMatch(/^fb-mxci7eo0-[0-9a-hjkmnp-tv-z]{10}$/)
  })
})

describe('idOfReference', () => {
  it('reads a reference back into its id, in either case and with spaces around it', () => {
    expect(idOfReference(' FB-MXCI7EO0-1111111111 ')).toBe('001796601600000-1111111111')
  })

  it.each(['fb-mxci7eo0-111111111', 'fb-mxci7eo0-iiiiiiiiii', 'mxci7eo0-1111111111', 'fb--1111111111'])('refuses %j', (text) => {
    expect(idOfReference(text)).toBeNull()
  })
})

describe('referenceOfId and timeOfId', () => {
  it('writes the reference of an id', () => {
    expect(referenceOfId('001796601600000-1111111111')).toBe('fb-mxci7eo0-1111111111')
  })

  it('reads the time of an id', () => {
    expect(timeOfId(`${idTime(AT)}-1111111111`)).toBe(AT)
  })

  it('writes a time in fifteen digits', () => {
    expect(idTime(5)).toBe('000000000000005')
  })
})
