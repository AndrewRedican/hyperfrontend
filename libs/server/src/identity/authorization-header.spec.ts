import { describe, expect, it } from '@hyperfrontend/testing'
import { readAuthorization } from './authorization-header'

describe('readAuthorization', () => {
  it('returns null for a request without the header', () => {
    expect(readAuthorization(undefined)).toBeNull()
  })

  it('reads a scheme and its credentials', () => {
    expect(readAuthorization('Bearer x')).toEqual({ scheme: 'bearer', credentials: 'x' })
  })

  it('skips several spaces between the scheme and the credentials', () => {
    expect(readAuthorization('Bearer    abc.def')).toEqual({ scheme: 'bearer', credentials: 'abc.def' })
  })

  it('reads a lower-case scheme', () => {
    expect(readAuthorization('basic Z2l0OnRva2Vu')).toEqual({ scheme: 'basic', credentials: 'Z2l0OnRva2Vu' })
  })

  it('reads a scheme alone as a scheme without credentials', () => {
    expect(readAuthorization('Bearer')).toEqual({ scheme: 'bearer', credentials: null })
  })

  it('reads a scheme followed only by spaces as a scheme without credentials', () => {
    expect(readAuthorization('Bearer  ')).toEqual({ scheme: 'bearer', credentials: null })
  })

  it('reads the scheme of a header with parameters and gives it no credentials', () => {
    expect(readAuthorization('Digest username="x", realm="y"')).toEqual({ scheme: 'digest', credentials: null })
  })

  it('reads a first word that is no scheme as the empty scheme', () => {
    expect(readAuthorization('@token abc')).toEqual({ scheme: '', credentials: 'abc' })
  })

  it('reads an empty header as the empty scheme without credentials', () => {
    expect(readAuthorization('')).toEqual({ scheme: '', credentials: null })
  })

  it('does not take a tab for the space after a scheme', () => {
    expect(readAuthorization('Bearer\tabc')).toEqual({ scheme: '', credentials: null })
  })

  it('reads the credentials of a header of 8192 characters', () => {
    expect(readAuthorization(`Bearer ${'a'.repeat(8185)}`)?.credentials).toHaveLength(8185)
  })

  it('reads the scheme of a header of 8193 characters and none of its credentials', () => {
    expect(readAuthorization(`Bearer ${'a'.repeat(8186)}`)).toEqual({ scheme: 'bearer', credentials: null })
  })

  it('gives no credentials when they hold a non-ASCII character', () => {
    expect(readAuthorization('Bearer abcé')).toEqual({ scheme: 'bearer', credentials: null })
  })

  it('gives no credentials when they hold a space', () => {
    expect(readAuthorization('Bearer abc def')).toEqual({ scheme: 'bearer', credentials: null })
  })

  it('freezes what it returns', () => {
    expect(Object.isFrozen(readAuthorization('Bearer x'))).toBe(true)
  })
})
