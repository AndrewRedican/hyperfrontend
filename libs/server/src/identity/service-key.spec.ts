import type { Mock } from '@hyperfrontend/testing'
import type { Secret } from '../environment/readers'
import type { ServiceKeyOptions } from './service-key'
import type { IdentifiedReading } from './types'
import { createHash } from 'node:crypto'
import { beforeEach } from 'node:test'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { recordingContext, requestFor } from './__test-utils__/requests'
import { digestEquals } from './crypto'
import { serviceKey } from './service-key'

// why: `service-key` binds `digestEquals` at link time, so a replacement that calls through is the only way to count the comparisons it makes.
jest.mock('./crypto', () => {
  const actual = jest.requireActual<typeof import('./crypto')>('./crypto')
  return { ...actual, digestEquals: jest.fn(actual.digestEquals) }
})

const compared = digestEquals as unknown as Mock

const NO_NAME = '"realm" must be 1 to 32 characters of a-z, 0-9 and "-", the first a letter or a digit.'
const NO_KEYS = '"keys" must be an object of 1 to 32 named keys.'
const NO_KEY_NAMES = '"keys" must name each key with 1 to 32 characters of a-z, 0-9 and "-", the first a letter or a digit.'
const NO_SECRET = '"keys.ci.secret" must be a secret of 32 to 512 visible ASCII characters.'
const UNKNOWN = { outcome: 'refused', status: 401, code: 'key-unknown' }

/**
 * Derives the text of a key from a label, so that no key is written anywhere: 43 visible ASCII characters.
 *
 * @param label - Any text; two labels give two keys.
 * @returns The key's text.
 */
const textOf = (label: string): string => createHash('sha256').update(label).digest('base64url')

/**
 * Wraps a text as the environment entry's secret reader hands it over.
 *
 * @param text - What `reveal` returns.
 * @returns A value whose `reveal` gives the text back.
 */
const secretOf = (text: string): Secret => ({ reveal: () => text })

/**
 * Builds one sound entry of `keys`.
 *
 * @param label - The label the key's text is derived from.
 * @param overrides - Members that replace the sound ones; a member overridden with `undefined` reads as left out.
 * @returns One named key as an option holds it.
 */
const entry = (label: string, overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  secret: secretOf(textOf(label)),
  tenant: 'acme',
  roles: ['deployer'],
  scopes: null,
  ...overrides,
})

/**
 * Builds the authenticator from options no compiler has seen and gives back the lines of the error it threw.
 *
 * @param options - The options as a caller without types would write them.
 * @returns The problem lines, without their indent, or `null` when the authenticator was built.
 */
const problems = (options: unknown): string[] | null => {
  try {
    serviceKey(options as ServiceKeyOptions)
    return null
  } catch (error) {
    return (error as Error).message
      .split(/\r?\n/)
      .slice(1)
      .map((line) => line.slice(4))
  }
}

/**
 * Builds a request that presents a value as a key.
 *
 * @param value - The value of the `X-Api-Key` header.
 * @returns The request.
 */
const presenting = (value: string): ReturnType<typeof requestFor> => requestFor('POST', '/deploys', { 'x-api-key': value })

/**
 * Builds the authenticator of three keys named `ci`, `ops` and `bot`, in that order.
 *
 * @returns The authenticator.
 */
const threeKeys = (): ReturnType<typeof serviceKey> =>
  serviceKey({
    realm: 'reports',
    keys: {
      ci: entry('ci') as never,
      ops: entry('ops', { tenant: 'ops-tenant', roles: ['operator', 'reader'], scopes: ['deploys:write'] }) as never,
      bot: entry('bot', { roles: [] }) as never,
    },
  })

describe('serviceKey, its options', () => {
  it('builds an explicit authenticator named key that does not read Authorization', () => {
    const { name, ambient, authorization } = threeKeys()
    expect({ name, ambient, authorization }).toEqual({ name: 'key', ambient: false, authorization: false })
  })

  it('freezes the authenticator', () => {
    expect(Object.isFrozen(threeKeys())).toBe(true)
  })

  it('throws a TypeError whose first line names the function', () => {
    let thrown: unknown
    try {
      serviceKey(undefined as unknown as ServiceKeyOptions)
    } catch (error) {
      thrown = error
    }
    expect({ type: thrown instanceof TypeError, message: (thrown as Error).message }).toEqual({
      type: true,
      message: 'Invalid serviceKey options:\n  - "options" must be an object.',
    })
  })

  it('refuses an option it does not know, such as the realm under a mistyped name', () => {
    expect(problems({ keys: { ci: entry('ci') }, realm: 'reports', Realm: 'reports' })).toEqual(['"Realm" is not an option.'])
  })

  it('refuses a member of a key it does not know, such as the scopes under a mistyped name', () => {
    expect(problems({ keys: { ci: entry('ci'), cd: entry('cd', { scope: ['read'] }) }, realm: 'reports' })).toEqual([
      '"keys.cd.scope" is not an option.',
    ])
  })

  it('lists a member of a key that is no option after the problems of that key, and before the next key', () => {
    expect(
      problems({ keys: { ci: entry('ci', { tenant: '', Tenant: 'acme' }), cd: entry('cd', { roles: 'deployer' }) }, realm: 'reports' })
    ).toEqual([
      '"keys.ci.tenant" must be 1 to 128 visible ASCII characters.',
      '"keys.ci.Tenant" is not an option.',
      '"keys.cd.roles" must be an array of at most 64 roles, each 1 to 64 visible ASCII characters.',
    ])
  })

  for (const [label, keys] of [
    ['left out', undefined],
    ['an array', [entry('ci')]],
    ['a Map', new Map([['ci', entry('ci')]])],
    ['empty', {}],
    ['33 entries', Object.fromEntries(Array.from({ length: 33 }, (_, index) => [`key-${index}`, entry(`key-${index}`)]))],
  ] as const) {
    it(`refuses keys that are ${label}`, () => {
      expect(problems({ realm: 'reports', keys })).toEqual([NO_KEYS])
    })
  }

  it('accepts 32 keys', () => {
    expect(
      problems({
        realm: 'reports',
        keys: Object.fromEntries(Array.from({ length: 32 }, (_, index) => [`key-${index}`, entry(`key-${index}`)])),
      })
    ).toBeNull()
  })

  for (const name of ['CI', '-ci', 'ci key', 'c'.repeat(33), 'ci_key', '']) {
    it(`refuses the key name ${JSON.stringify(name)} without quoting it`, () => {
      expect(problems({ realm: 'reports', keys: { ci: entry('ci'), [name]: entry('other') } })).toEqual([NO_KEY_NAMES])
    })
  }

  it('says once that names are refused, however many are', () => {
    expect(problems({ realm: 'reports', keys: { CI: entry('a'), OPS: entry('b') } })).toEqual([NO_KEY_NAMES])
  })

  for (const name of ['c', '0', 'ci-2', 'c'.repeat(32)]) {
    it(`accepts the key name ${name}`, () => {
      expect(problems({ realm: 'reports', keys: { [name]: entry('ci') } })).toBeNull()
    })
  }

  for (const [label, value] of [
    ['null', null],
    ['a string', 'key'],
    ['an array', []],
  ] as const) {
    it(`refuses every member of an entry that is ${label}`, () => {
      expect(problems({ realm: 'reports', keys: { ci: value } })).toEqual([
        NO_SECRET,
        '"keys.ci.tenant" must be 1 to 128 visible ASCII characters.',
        '"keys.ci.roles" must be an array of at most 64 roles, each 1 to 64 visible ASCII characters.',
        '"keys.ci.scopes" must be null or an array of at most 64 scopes, each 1 to 128 visible ASCII characters.',
      ])
    })
  }

  for (const [label, secret] of [
    ['of 31 characters', secretOf('k'.repeat(31))],
    ['of 513 characters', secretOf('k'.repeat(513))],
    ['with a space', secretOf(`${'k'.repeat(20)} ${'k'.repeat(20)}`)],
    ['with a character outside ASCII', secretOf(`${'k'.repeat(40)}é`)],
    ['with a line break', secretOf(`${'k'.repeat(40)}\n`)],
    ['that reveals no string', { reveal: () => 7 }],
    ['that is a bare string', 'k'.repeat(40)],
    ['that is left out', undefined],
    [
      'whose reveal throws',
      {
        reveal: () => {
          throw new Error('marker-value-given')
        },
      },
    ],
  ] as const) {
    it(`refuses a secret ${label}`, () => {
      expect(problems({ realm: 'reports', keys: { ci: entry('ci', { secret }) } })).toEqual([NO_SECRET])
    })
  }

  for (const length of [32, 512]) {
    it(`accepts a secret of ${length} characters`, () => {
      expect(problems({ realm: 'reports', keys: { ci: entry('ci', { secret: secretOf('k'.repeat(length)) }) } })).toBeNull()
    })
  }

  for (const [label, overrides, line] of [
    ['a tenant with a space', { tenant: 'the tenant' }, '"keys.ci.tenant" must be 1 to 128 visible ASCII characters.'],
    ['a tenant left out', { tenant: undefined }, '"keys.ci.tenant" must be 1 to 128 visible ASCII characters.'],
    [
      'roles that are no array',
      { roles: 'deployer' },
      '"keys.ci.roles" must be an array of at most 64 roles, each 1 to 64 visible ASCII characters.',
    ],
    [
      'a role with a space',
      { roles: ['Domain Users'] },
      '"keys.ci.roles" must be an array of at most 64 roles, each 1 to 64 visible ASCII characters.',
    ],
    [
      'scopes left out',
      { scopes: undefined },
      '"keys.ci.scopes" must be null or an array of at most 64 scopes, each 1 to 128 visible ASCII characters.',
    ],
    [
      'a scope that is no string',
      { scopes: [7] },
      '"keys.ci.scopes" must be null or an array of at most 64 scopes, each 1 to 128 visible ASCII characters.',
    ],
  ] as const) {
    it(`refuses ${label}`, () => {
      expect(problems({ realm: 'reports', keys: { ci: entry('ci', overrides) } })).toEqual([line])
    })
  }

  it('refuses the second of two names that share a secret', () => {
    expect(problems({ realm: 'reports', keys: { ci: entry('shared'), ops: entry('shared'), bot: entry('bot') } })).toEqual([
      '"keys.ops.secret" must not be the secret of another key.',
    ])
  })

  it('does not call two refused secrets the same secret', () => {
    expect(problems({ realm: 'reports', keys: { ci: entry('ci', { secret: null }), ops: entry('ops', { secret: null }) } })).toEqual([
      NO_SECRET,
      NO_SECRET.replace('ci', 'ops'),
    ])
  })

  for (const [label, realm] of [
    ['left out', undefined],
    ['in upper case', 'Reports'],
    ['of 33 characters', 'r'.repeat(33)],
    ['with a colon', 'reports:eu'],
    ['no string', 7],
  ] as const) {
    it(`refuses a realm that is ${label}`, () => {
      expect(problems({ realm, keys: { ci: entry('ci') } })).toEqual([NO_NAME])
    })
  }

  it('lists every problem in the stated order', () => {
    expect(
      problems({
        keys: { BAD: entry('bad'), ci: entry('ci', { secret: secretOf('short'), tenant: '' }), ops: entry('ops', { scopes: undefined }) },
      })
    ).toEqual([
      NO_KEY_NAMES,
      NO_SECRET,
      '"keys.ci.tenant" must be 1 to 128 visible ASCII characters.',
      '"keys.ops.scopes" must be null or an array of at most 64 scopes, each 1 to 128 visible ASCII characters.',
      NO_NAME,
    ])
  })

  it('holds nothing of a secret, a refused name or another value that was given', () => {
    const marker = 'marker-value-given'
    const lines = problems({
      realm: `${marker} realm`,
      keys: {
        [`${marker} name`]: entry('a'),
        ci: entry('ci', { secret: secretOf(`${marker} ${'k'.repeat(40)}`), tenant: `${marker} tenant`, roles: [`${marker} role`] }),
        ops: entry('ops', { secret: secretOf(marker.repeat(3)) }),
        bot: entry('bot', { secret: secretOf(marker.repeat(3)) }),
      },
    }) as string[]
    expect(lines.filter((line) => line.includes(marker))).toEqual([])
  })

  it('reveals each secret exactly once, when it is built', () => {
    const reveals: string[] = []
    const counted = (name: string): Secret => ({
      reveal: () => {
        reveals.push(name)
        return textOf(name)
      },
    })
    const authenticator = serviceKey({
      realm: 'reports',
      keys: { ci: entry('ci', { secret: counted('ci') }) as never, ops: entry('ops', { secret: counted('ops') }) as never },
    })
    authenticator.read(presenting(textOf('ops')), recordingContext())
    authenticator.read(presenting(textOf('nobody')), recordingContext())
    expect(reveals).toEqual(['ci', 'ops'])
  })
})

describe('serviceKey, a request', () => {
  beforeEach(() => {
    compared.mockClear()
  })

  it('claims a request with the header', () => {
    expect(threeKeys().claims(presenting(textOf('nobody')))).toBe(true)
  })

  it('claims a request whose header is empty, whatever it holds', () => {
    expect(threeKeys().claims(presenting(''))).toBe(true)
  })

  it('does not claim a request without the header', () => {
    expect(threeKeys().claims(requestFor('POST', '/deploys'))).toBe(false)
  })

  it('does not claim a key in Authorization or in a query parameter', () => {
    const key = textOf('ci')
    expect(threeKeys().claims(requestFor('POST', `/deploys?api_key=${key}`, { authorization: `Bearer ${key}` }))).toBe(false)
  })

  it('identifies the caller of a key, with the realm in the issuer and the name as subject and credential id', () => {
    expect(threeKeys().read(presenting(textOf('ci')), recordingContext())).toStrictEqual({
      outcome: 'identified',
      principal: {
        issuer: 'urn:service-keys:reports',
        subject: 'ci',
        tenant: 'acme',
        roles: ['deployer'],
        credential: { kind: 'key', id: 'ci', scopes: null, via: null },
      },
    })
  })

  it('identifies the caller of the second of several keys, with that key own tenant, roles and scopes', () => {
    expect((threeKeys().read(presenting(textOf('ops')), recordingContext()) as IdentifiedReading).principal).toEqual({
      issuer: 'urn:service-keys:reports',
      subject: 'ops',
      tenant: 'ops-tenant',
      roles: ['operator', 'reader'],
      credential: { kind: 'key', id: 'ops', scopes: ['deploys:write'], via: null },
    })
  })

  it('freezes the reading, the principal, its roles and its credential', () => {
    const reading = threeKeys().read(presenting(textOf('ops')), recordingContext()) as IdentifiedReading
    const { principal } = reading
    expect(
      [reading, principal, principal.roles, principal.credential, principal.credential.scopes].map((part) => Object.isFrozen(part))
    ).toEqual([true, true, true, true, true])
  })

  it('refuses a key nobody configured', () => {
    expect(threeKeys().read(presenting(textOf('nobody')), recordingContext())).toEqual(UNKNOWN)
  })

  for (const [label, value] of [
    ['an empty value', ''],
    ['a value of 513 characters', 'k'.repeat(513)],
    ['a value with a space', `${'k'.repeat(20)} ${'k'.repeat(20)}`],
    ['a value with a character outside ASCII', `${'k'.repeat(40)}é`],
    ['a key with one character more', `${textOf('ci')}x`],
    ['a key with one character fewer', textOf('ci').slice(1)],
    ['a key in another case', textOf('ci').toUpperCase()],
    ['two keys joined as Node joins a repeated header', `${textOf('ci')}, ${textOf('ops')}`],
  ] as const) {
    it(`refuses ${label}`, () => {
      expect(threeKeys().read(presenting(value), recordingContext())).toEqual(UNKNOWN)
    })
  }

  it('refuses a request without the header, when it is read without having claimed', () => {
    expect(threeKeys().read(requestFor('POST', '/deploys'), recordingContext())).toEqual(UNKNOWN)
  })

  it('compares the digest of every configured key on a miss', () => {
    threeKeys().read(presenting(textOf('nobody')), recordingContext())
    expect(compared.mock.calls).toHaveLength(3)
  })

  it('compares the digest of every configured key on a match with the first, with no early exit', () => {
    threeKeys().read(presenting(textOf('ci')), recordingContext())
    expect(compared.mock.results.map((result) => result.value)).toEqual([true, false, false])
  })

  it('compares the digest of every configured key on a match with the last', () => {
    threeKeys().read(presenting(textOf('bot')), recordingContext())
    expect(compared.mock.results.map((result) => result.value)).toEqual([false, false, true])
  })

  it('compares digests and never the presented text or a secret', () => {
    threeKeys().read(presenting(textOf('ci')), recordingContext())
    expect(compared.mock.calls.flat().map((argument) => [Buffer.isBuffer(argument), (argument as Buffer).length])).toEqual(
      Array.from({ length: 6 }, () => [true, 32])
    )
  })

  it('compares the presented digest with the digest of each secret', () => {
    threeKeys().read(presenting(textOf('nobody')), recordingContext())
    const hex = (text: string): string => createHash('sha256').update(text).digest('hex')
    expect(compared.mock.calls.map((call) => (call as Buffer[]).map((argument) => argument.toString('hex')))).toEqual(
      ['ci', 'ops', 'bot'].map((name) => [hex(textOf('nobody')), hex(textOf(name))])
    )
  })

  it('annotates and reports nothing', () => {
    const context = recordingContext()
    threeKeys().read(presenting(textOf('ci')), context)
    threeKeys().read(presenting(textOf('nobody')), context)
    expect({ annotations: context.annotations, reports: context.reports }).toEqual({ annotations: [], reports: [] })
  })
})
