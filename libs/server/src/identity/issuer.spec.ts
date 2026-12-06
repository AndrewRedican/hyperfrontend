import { describe, expect, it } from '@hyperfrontend/testing'
import { asUrl } from '../environment/readers'
import { asIssuer, isIssuer, parseProviderUrl } from './issuer'

describe('isIssuer', () => {
  for (const issuer of [
    'https://accounts.google.com',
    'https://accounts.google.com/',
    'https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0',
    'https://tenant.example/realms/main/',
    'https://issuer.example:8443',
    'http://localhost:9000',
    'http://127.0.0.1:9000',
    'http://[::1]:9000/',
    `https://issuer.example/${'a'.repeat(232)}`,
  ]) {
    it(`accepts ${issuer.length > 80 ? 'an issuer of 255 characters' : issuer}`, () => {
      expect(isIssuer(issuer)).toBe(true)
    })
  }

  for (const [title, issuer] of [
    ['an upper-case host', 'https://Accounts.Google.com'],
    ['a default port', 'https://issuer.example:443'],
    ['a dot segment', 'https://issuer.example/a/../b'],
    ['a leading space', ' https://issuer.example'],
    ['a trailing line break', 'https://issuer.example\n'],
    ['a query', 'https://issuer.example/?tenant=a'],
    ['an empty query', 'https://issuer.example/?'],
    ['a fragment', 'https://issuer.example/#a'],
    ['an empty fragment', 'https://issuer.example/#'],
    ['credentials', 'https://user:pass@issuer.example'],
    ['a user name alone', 'https://user@issuer.example'],
    ['256 characters', `https://issuer.example/${'a'.repeat(233)}`],
    ['http off loopback', 'http://issuer.example'],
    ['another scheme', 'urn:service-keys:reports'],
    ['text that does not parse', 'accounts.google.com'],
    ['a backslash the parser turns into a slash', 'https://issuer.example\\'],
    ['an empty text', ''],
    ['a value that is no string', 7],
  ] as const) {
    it(`refuses ${title}`, () => {
      expect(isIssuer(issuer)).toBe(false)
    })
  }
})

describe('parseProviderUrl', () => {
  it('accepts an https URL without a query', () => {
    expect(parseProviderUrl('https://issuer.example/jwks')?.href).toBe('https://issuer.example/jwks')
  })

  it('accepts an https URL with a query and keeps it', () => {
    expect(parseProviderUrl('https://issuer.example/authorize?tenant=a')?.search).toBe('?tenant=a')
  })

  for (const host of ['localhost', '127.0.0.1', '[::1]']) {
    it(`accepts http on the loopback host ${host}`, () => {
      expect(parseProviderUrl(`http://${host}:9000/token`)?.pathname).toBe('/token')
    })
  }

  for (const host of ['issuer.example', '127.0.0.2', 'localhost.example', '[::2]']) {
    it(`refuses http on ${host}, which is no loopback host`, () => {
      expect(parseProviderUrl(`http://${host}:9000/token`)).toBeNull()
    })
  }

  it('reads an address exactly as the URL reader of the environment entry does', () => {
    expect(parseProviderUrl('https://Issuer.Example:443/jwks')?.href).toBe(asUrl().read('https://Issuer.Example:443/jwks'))
  })

  for (const [title, value] of [
    ['http off loopback', 'http://issuer.example/jwks'],
    ['another scheme', 'ftp://issuer.example/jwks'],
    ['credentials', 'https://user:pass@issuer.example/jwks'],
    ['a password alone', 'https://:pass@issuer.example/jwks'],
    ['a fragment', 'https://issuer.example/jwks#keys'],
    ['an empty fragment', 'https://issuer.example/jwks#'],
    ['text that does not parse', '/jwks'],
    ['a value that is no string', undefined],
  ] as const) {
    it(`refuses ${title}`, () => {
      expect(parseProviderUrl(value)).toBeNull()
    })
  }
})

describe('asIssuer', () => {
  it('says what it expects', () => {
    expect(asIssuer().expected).toBe(
      'an issuer: an https URL, or http on a loopback host, without credentials, query or fragment, spelled as its tokens spell it'
    )
  })

  it('is not marked secret', () => {
    expect(asIssuer().secret).toBe(false)
  })

  it('is frozen', () => {
    expect(Object.isFrozen(asIssuer())).toBe(true)
  })

  it('returns a bare origin as written', () => {
    expect(asIssuer().read('https://accounts.google.com')).toBe('https://accounts.google.com')
  })

  it('returns an issuer with a trailing slash as written', () => {
    expect(asIssuer().read('https://tenant.example/')).toBe('https://tenant.example/')
  })

  it('returns undefined for a text outside the issuer rule', () => {
    expect(asIssuer().read('https://Accounts.Google.com')).toBeUndefined()
  })

  it('exists because the URL reader of the environment entry respells a bare origin', () => {
    expect(asUrl().read('https://accounts.google.com')).toBe('https://accounts.google.com/')
  })
})
