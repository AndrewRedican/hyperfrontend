import type { Principal } from './types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { actor, checkPrincipal, checkSessionSubject, credentialKey, identityKey, isToken, readRoles, readScopes } from './principal'

/**
 * Builds a principal as an authenticator would hand it over: plain, mutable, with every member in bounds.
 *
 * @param overrides - Members that replace the sound ones.
 * @returns The value to check.
 */
const given = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  issuer: 'https://issuer.example',
  subject: 'u-1',
  tenant: 'acme',
  roles: ['reader', 'admin'],
  credential: { kind: 'bearer', id: 'jti-1', scopes: ['reports:read'], via: null },
  ...overrides,
})

/**
 * Builds a principal whose credential differs from the sound one.
 *
 * @param overrides - Credential members that replace the sound ones.
 * @returns The value to check.
 */
const withCredential = (overrides: Record<string, unknown>): Record<string, unknown> =>
  given({ credential: { kind: 'bearer', id: 'jti-1', scopes: null, via: null, ...overrides } })

/**
 * Builds a principal without one of its members.
 *
 * @param member - The member left out.
 * @returns The value to check.
 */
const without = (member: string): Record<string, unknown> => Object.fromEntries(Object.entries(given()).filter(([name]) => name !== member))

const STRING_MEMBERS: readonly (readonly [string, number])[] = [
  ['issuer', 255],
  ['subject', 255],
  ['tenant', 128],
]

describe('checkPrincipal', () => {
  it('returns the members of a valid principal', () => {
    expect(checkPrincipal(given())).toEqual(given())
  })

  it('returns a new object and not the one it was given', () => {
    const original = given()
    expect(checkPrincipal(original)).not.toBe(original)
  })

  it('freezes the result, its roles, its credential and its scopes', () => {
    const checked = checkPrincipal(given()) as Principal
    expect([checked, checked.roles, checked.credential, checked.credential.scopes].map((part) => Object.isFrozen(part))).toEqual([
      true,
      true,
      true,
      true,
    ])
  })

  it('leaves the object it was given, its roles and its credential unfrozen', () => {
    const original = given()
    checkPrincipal(original)
    expect([original, original['roles'], original['credential']].map((part) => Object.isFrozen(part))).toEqual([false, false, false])
  })

  it('copies the roles, so a later change to the original does not reach the result', () => {
    const roles = ['reader']
    const checked = checkPrincipal(given({ roles })) as Principal
    roles.push('admin')
    expect(checked.roles).toEqual(['reader'])
  })

  it('drops members it does not know, of the principal and of the credential', () => {
    const checked = checkPrincipal({
      ...given(),
      email: 'u@issuer.example',
      credential: { kind: 'key', id: 'ci', scopes: null, via: null, secret: 's' },
    })
    expect(checked).toStrictEqual({
      issuer: 'https://issuer.example',
      subject: 'u-1',
      tenant: 'acme',
      roles: ['reader', 'admin'],
      credential: { kind: 'key', id: 'ci', scopes: null, via: null },
    })
  })

  for (const [member, longest] of STRING_MEMBERS) {
    it(`refuses a principal without "${member}"`, () => {
      expect(checkPrincipal(without(member))).toBeNull()
    })

    it(`refuses "${member}" of another type`, () => {
      expect(checkPrincipal(given({ [member]: 7 }))).toBeNull()
    })

    it(`refuses an empty "${member}"`, () => {
      expect(checkPrincipal(given({ [member]: '' }))).toBeNull()
    })

    it(`accepts "${member}" of ${longest} characters`, () => {
      expect(checkPrincipal(given({ [member]: 'a'.repeat(longest) }))).not.toBeNull()
    })

    it(`refuses "${member}" of ${longest + 1} characters`, () => {
      expect(checkPrincipal(given({ [member]: 'a'.repeat(longest + 1) }))).toBeNull()
    })

    it(`refuses "${member}" with a space`, () => {
      expect(checkPrincipal(given({ [member]: 'a b' }))).toBeNull()
    })

    it(`refuses "${member}" with a control character`, () => {
      expect(checkPrincipal(given({ [member]: 'a\u0007b' }))).toBeNull()
    })

    it(`refuses "${member}" with a character above "~"`, () => {
      expect(checkPrincipal(given({ [member]: 'a\u007fb' }))).toBeNull()
    })
  }

  for (const mark of ['|', '#', ',', '%', '!']) {
    it(`accepts a tenant that holds "${mark}"`, () => {
      expect(checkPrincipal(given({ tenant: `acme${mark}eu` }))?.tenant).toBe(`acme${mark}eu`)
    })
  }

  for (const kind of ['session', 'bearer', 'key', 'token', 'passkey-2', 'a'.repeat(32)]) {
    it(`accepts the kind "${kind}"`, () => {
      expect(checkPrincipal(withCredential({ kind }))?.credential.kind).toBe(kind)
    })
  }

  for (const [title, kind] of [
    ['an upper-case word', 'Bearer'],
    ['a word of 33 characters', 'a'.repeat(33)],
    ['a word that starts with a digit', '2fa'],
    ['an empty word', ''],
    ['a number', 7],
  ] as const) {
    it(`refuses a kind that is ${title}`, () => {
      expect(checkPrincipal(withCredential({ kind }))).toBeNull()
    })
  }

  for (const [title, roles] of [
    ['no array', 'reader'],
    ['an array with a hole', Object.assign(new Array(2), { 1: 'reader' })],
    ['65 entries', new Array(65).fill('reader')],
    ['an entry with a space', ['Domain Users']],
    ['an entry of 65 characters', ['a'.repeat(65)]],
    ['an entry that is no string', [7]],
    ['missing', undefined],
  ] as const) {
    it(`refuses roles that are ${title}`, () => {
      expect(checkPrincipal(given({ roles }))).toBeNull()
    })
  }

  it('accepts no role at all', () => {
    expect(checkPrincipal(given({ roles: [] }))?.roles).toEqual([])
  })

  it('accepts 64 roles of 64 characters', () => {
    expect(checkPrincipal(given({ roles: new Array(64).fill('a'.repeat(64)) }))?.roles).toHaveLength(64)
  })

  it('accepts a repeated role and keeps both', () => {
    expect(checkPrincipal(given({ roles: ['reader', 'reader'] }))?.roles).toEqual(['reader', 'reader'])
  })

  it('keeps scopes that are null', () => {
    expect(checkPrincipal(withCredential({ scopes: null }))?.credential.scopes).toBeNull()
  })

  it('accepts a scope of 128 characters', () => {
    expect(checkPrincipal(withCredential({ scopes: ['a'.repeat(128)] }))?.credential.scopes).toEqual(['a'.repeat(128)])
  })

  for (const [title, scopes] of [
    ['left out', undefined],
    ['a string', 'reports:read'],
    ['an entry with a space', ['reports read']],
    ['an entry of 129 characters', ['a'.repeat(129)]],
    ['65 entries', new Array(65).fill('s')],
  ] as const) {
    it(`refuses scopes that are ${title}`, () => {
      expect(checkPrincipal(withCredential({ scopes }))).toBeNull()
    })
  }

  it('accepts a key id under "via"', () => {
    expect(checkPrincipal(withCredential({ via: 'k1' }))?.credential.via).toBe('k1')
  })

  for (const [title, via] of [
    ['an upper-case id', 'K1'],
    ['an id of 17 characters', 'k'.repeat(17)],
    ['left out', undefined],
    ['a number', 1],
  ] as const) {
    it(`refuses "via" that is ${title}`, () => {
      expect(checkPrincipal(withCredential({ via }))).toBeNull()
    })
  }

  for (const [title, id] of [
    ['empty', ''],
    ['of 129 characters', 'a'.repeat(129)],
    ['with a space', 'a b'],
    ['a number', 7],
  ] as const) {
    it(`refuses a credential id that is ${title}`, () => {
      expect(checkPrincipal(withCredential({ id }))).toBeNull()
    })
  }

  for (const [title, value] of [
    ['null', null],
    ['undefined', undefined],
    ['a string', 'u-1'],
    ['a principal without a credential', without('credential')],
    ['a principal whose credential is null', given({ credential: null })],
  ] as const) {
    it(`refuses ${title}`, () => {
      expect(checkPrincipal(value)).toBeNull()
    })
  }

  it('refuses a principal whose getter throws', () => {
    const hostile = Object.defineProperty(given(), 'subject', {
      get: () => {
        throw new Error('subject u-1')
      },
    })
    expect(checkPrincipal(hostile)).toBeNull()
  })

  it('refuses a principal that is a proxy which throws', () => {
    const hostile = new Proxy(given(), {
      get: () => {
        throw new Error('trap')
      },
    })
    expect(checkPrincipal(hostile)).toBeNull()
  })

  it('refuses roles that are a proxy which throws while it is copied', () => {
    const roles = new Proxy(['reader'], {
      get: (target, key) => {
        if (key === '0') throw new Error('trap')
        return Reflect.get(target, key)
      },
    })
    expect(checkPrincipal(given({ roles }))).toBeNull()
  })

  it('reads each member of the principal once', () => {
    const reads: string[] = []
    const counted = new Proxy(given(), { get: (target, key) => (reads.push(String(key)), Reflect.get(target, key)) })
    checkPrincipal(counted)
    expect(reads.sort()).toEqual(['credential', 'issuer', 'roles', 'subject', 'tenant'])
  })
})

describe('checkSessionSubject', () => {
  const subject = { issuer: 'https://issuer.example', subject: 'u-1', tenant: 'acme', roles: ['reader'] }

  it('returns the four members in a new frozen object with frozen roles', () => {
    const checked = checkSessionSubject({ ...subject, credential: 'dropped' })
    expect({ checked, frozen: Object.isFrozen(checked), roles: Object.isFrozen(checked?.roles) }).toStrictEqual({
      checked: subject,
      frozen: true,
      roles: true,
    })
  })

  for (const [title, value] of [
    ['a subject with a space', { ...subject, subject: 'u 1' }],
    ['an issuer left out', { ...subject, issuer: undefined }],
    ['a tenant of 129 characters', { ...subject, tenant: 'a'.repeat(129) }],
    ['roles that are no array', { ...subject, roles: 'reader' }],
    ['null', null],
  ] as const) {
    it(`refuses ${title}`, () => {
      expect(checkSessionSubject(value)).toBeNull()
    })
  }
})

describe('isToken', () => {
  it('accepts every visible ASCII character', () => {
    expect(isToken('!~az09/:', 8)).toBe(true)
  })

  it('refuses a string longer than the bound', () => {
    expect(isToken('abc', 2)).toBe(false)
  })

  it('refuses a line feed at the end', () => {
    expect(isToken('abc\n', 8)).toBe(false)
  })
})

describe('readRoles', () => {
  it('returns a frozen copy of a valid list', () => {
    const roles = ['reader']
    const read = readRoles(roles)
    expect({ read, same: read === roles, frozen: Object.isFrozen(read) }).toEqual({ read: ['reader'], same: false, frozen: true })
  })

  it('returns undefined for null, which is no list of roles', () => {
    expect(readRoles(null)).toBeUndefined()
  })
})

describe('readScopes', () => {
  it('returns null for null', () => {
    expect(readScopes(null)).toBeNull()
  })

  it('returns undefined for a value that was left out', () => {
    expect(readScopes(undefined)).toBeUndefined()
  })

  it('returns a frozen copy of a valid list', () => {
    const read = readScopes(['reports:read'])
    expect({ read, frozen: Object.isFrozen(read) }).toEqual({ read: ['reports:read'], frozen: true })
  })
})

describe('the keys and the actor of a principal', () => {
  const principal = checkPrincipal(withCredential({ kind: 'bearer', id: 'jti-1', via: 'k1' })) as Principal

  it('joins the issuer and the subject with one space', () => {
    expect(identityKey(principal)).toBe('https://issuer.example u-1')
  })

  it('joins the kind, the issuer and the credential id with spaces, without the forwarding key', () => {
    expect(credentialKey(principal)).toBe('bearer https://issuer.example jti-1')
  })

  it('gives an actor without roles', () => {
    expect(actor(principal)).toStrictEqual({
      issuer: 'https://issuer.example',
      subject: 'u-1',
      tenant: 'acme',
      credential: { kind: 'bearer', id: 'jti-1', scopes: null, via: 'k1' },
    })
  })

  it('freezes the actor', () => {
    expect(Object.isFrozen(actor(principal))).toBe(true)
  })

  it("hands the actor the principal's own frozen credential", () => {
    expect(actor(principal).credential).toBe(principal.credential)
  })
})
