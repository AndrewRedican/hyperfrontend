import type { ClaimGrant, ClaimPin, PinnedClaimMapperOptions } from './pinned-claims'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { recordingContext } from './__test-utils__/requests'
import { ISSUER_A, KEY_A, settled, tokenOf, verifierBench } from './__test-utils__/verifier-bench'
import { claimText, pinnedClaimMapper } from './pinned-claims'

/** The pins of the job the specs admit. */
const PINS: readonly ClaimPin[] = [
  { claim: 'repository_id', value: '42' },
  { claim: 'ref', value: 'refs/heads/main' },
]

/** Who that job is. */
const CALLER = { subject: 'ci:42:main', tenant: 'acme', roles: ['publisher'], scopes: [] }

/** The grant of that job. */
const GRANT: ClaimGrant = { claims: PINS, ...CALLER }

/** The options of most specs: ten minutes, and that one grant. */
const OPTIONS: PinnedClaimMapperOptions = { maxLifetimeMs: 600000, grants: [GRANT] }

/** The claims of a token of that job. */
const CLAIMS = { iat: 1765000000, exp: 1765000300, repository_id: '42', ref: 'refs/heads/main' }

/**
 * Builds options with one grant that differs from the specs' own.
 *
 * @param change - The members laid over the grant, which no compiler need accept.
 * @returns The options.
 */
function granting(change: Readonly<Record<string, unknown>>): PinnedClaimMapperOptions {
  return { ...OPTIONS, grants: [{ ...GRANT, ...change }] }
}

describe('claimText', () => {
  it.each([
    ['a text', 'refs/heads/main', 'refs/heads/main'],
    ['a text with a space at its end', 'main ', 'main '],
    ['a whole number', 1137650466, '1137650466'],
    ['zero', 0, '0'],
    ['a text of 1024 characters', 'a'.repeat(1024), 'a'.repeat(1024)],
    ['a text over 1024 characters', 'a'.repeat(1025), null],
    ['an empty text', '', null],
    ['a fraction', 4.2, null],
    ['a number too large to be exact', 9007199254740992, null],
    ['a boolean', true, null],
    ['null', null, null],
    ['an object', { id: 7 }, null],
    ['a list of one text', ['main'], null],
    ['a missing claim', undefined, null],
  ])('reads %s', (_name, value, expected) => {
    expect(claimText(value)).toBe(expected)
  })
})

describe('pinnedClaimMapper', () => {
  it('answers the caller of a grant whose every pin holds', () => {
    expect(pinnedClaimMapper(OPTIONS)(CLAIMS)).toEqual(CALLER)
  })

  it('reads an id the issuer writes as a number', () => {
    expect(pinnedClaimMapper(OPTIONS)({ ...CLAIMS, repository_id: 42 })).toEqual(CALLER)
  })

  it('answers scopes that narrow nothing as the grant writes them', () => {
    expect(pinnedClaimMapper(granting({ scopes: null }))(CLAIMS)).toEqual({ ...CALLER, scopes: null })
  })

  it.each([
    ['another value', { ref: 'refs/heads/other' }],
    ['a value that only starts as the pin does', { ref: 'refs/heads/main-2' }],
    ['a value in another case', { ref: 'Refs/heads/main' }],
    ['a space after the value', { ref: 'refs/heads/main ' }],
    ['a list that holds the value', { ref: ['refs/heads/main'] }],
    ['an empty value', { ref: '' }],
    ['no such claim', { ref: undefined }],
    ['one pin held and the other not', { repository_id: '43' }],
  ])('maps a token with %s to nobody', (_name, change) => {
    expect(pinnedClaimMapper(OPTIONS)({ ...CLAIMS, ...change })).toBeNull()
  })

  it('tells two ids apart that a number cannot', () => {
    const mapClaims = pinnedClaimMapper(granting({ claims: [{ claim: 'repository_id', value: '9007199254740992' }] }))
    expect(mapClaims({ ...CLAIMS, ...(parse('{"repository_id":9007199254740993}') as object) })).toBeNull()
  })

  it.each(['constructor', 'toString', '__proto__'])('finds no claim where a token has only the inherited member %s', (claim) => {
    const inherited = `${({} as Record<string, unknown>)[claim]}`
    expect(pinnedClaimMapper(granting({ claims: [{ claim, value: inherited }] }))(CLAIMS)).toBeNull()
  })

  it('holds a token to both texts of a claim pinned twice', () => {
    const claims = [...PINS, { claim: 'ref', value: 'refs/heads/next' }]
    const mapClaims = pinnedClaimMapper(granting({ claims }))
    expect([mapClaims(CLAIMS), mapClaims({ ...CLAIMS, ref: 'refs/heads/next' })]).toEqual([null, null])
  })

  it('admits nobody without a grant', () => {
    expect(pinnedClaimMapper({ ...OPTIONS, grants: [] })(CLAIMS)).toBeNull()
  })
})

describe('pinnedClaimMapper, the order of grants', () => {
  /** A grant that holds for every ref of the repository. */
  const wide: ClaimGrant = { ...GRANT, claims: PINS.slice(0, 1), subject: 'ci:42:any', tenant: 'other', roles: ['reader'] }

  it('takes the first grant that holds, and adds nothing of a later one', () => {
    expect(pinnedClaimMapper({ ...OPTIONS, grants: [wide, GRANT] })(CLAIMS)).toEqual({
      ...CALLER,
      subject: 'ci:42:any',
      tenant: 'other',
      roles: ['reader'],
    })
  })

  it('tries the next grant where one does not hold', () => {
    expect(pinnedClaimMapper({ ...OPTIONS, grants: [GRANT, wide] })({ ...CLAIMS, ref: 'refs/heads/next' })?.subject).toBe('ci:42:any')
  })
})

describe('pinnedClaimMapper, the lifetime of a token', () => {
  it('takes a token that lives exactly as long as it may', () => {
    expect(pinnedClaimMapper(OPTIONS)({ ...CLAIMS, exp: CLAIMS.iat + 600 })).toEqual(CALLER)
  })

  it('holds a token to a shorter lifetime', () => {
    expect(pinnedClaimMapper({ ...OPTIONS, maxLifetimeMs: 60000 })({ ...CLAIMS, exp: CLAIMS.iat + 61 })).toBeNull()
  })

  it.each([
    ['lives a second longer than it may', { exp: CLAIMS.iat + 601 }],
    ['has no iat', { iat: undefined }],
    ['has an iat written as text', { iat: '1765000000' }],
    ['has an infinite iat', parse('{"iat":1e999}') as Record<string, unknown>],
    ['has no exp', { exp: undefined }],
    ['has an exp written as text', { exp: '1765000300' }],
  ])('maps a token that %s to nobody', (_name, change) => {
    expect(pinnedClaimMapper(OPTIONS)({ ...CLAIMS, ...change })).toBeNull()
  })
})

describe('pinnedClaimMapper, what it holds', () => {
  it('answers a frozen caller', () => {
    const caller = pinnedClaimMapper(OPTIONS)(CLAIMS)
    expect([caller, caller?.roles, caller?.scopes].map((held) => Object.isFrozen(held))).toEqual([true, true, true])
  })

  it('is not changed by what happens to its options later', () => {
    const claims = PINS.map((pin) => ({ ...pin }))
    const roles = ['publisher']
    const scopes = ['one']
    const grants = [{ ...GRANT, claims, roles, scopes }]
    const mapClaims = pinnedClaimMapper({ ...OPTIONS, grants })
    claims.splice(0, 1)
    ;(claims[0] as { value: string }).value = 'refs/heads/next'
    roles.push('admin')
    scopes.push('two')
    grants.pop()
    expect(mapClaims(CLAIMS)).toEqual({ ...CALLER, scopes: ['one'] })
  })

  it('maps the claims of a token verifier', async () => {
    const { verifier, clock } = verifierBench({ mapClaims: pinnedClaimMapper(OPTIONS) })
    const token = tokenOf(clock, { alg: 'ES256', kid: 'a1' }, { repository_id: 42, ref: 'refs/heads/main' }, KEY_A)
    expect(await verifier.verify(token, recordingContext())).toEqual({
      ok: true,
      principal: expect.objectContaining({ issuer: ISSUER_A, subject: 'ci:42:main', tenant: 'acme', roles: ['publisher'] }),
    })
  })

  it('leaves a token no grant matches unmapped at the verifier', async () => {
    const { verifier, clock } = verifierBench({ mapClaims: pinnedClaimMapper(OPTIONS) })
    expect(await settled(verifier.verify(tokenOf(clock, { alg: 'ES256', kid: 'a1' }, {}, KEY_A), recordingContext()))).toBe(
      'token-unmapped'
    )
  })
})

describe('pinnedClaimMapper, its options', () => {
  it.each([
    ['no options', undefined, '"options" must be an object.'],
    ['no lifetime', { grants: [GRANT] }, '"maxLifetimeMs" must be an integer between 1000 and 9007199254740991.'],
    ['a lifetime in seconds', { ...OPTIONS, maxLifetimeMs: 600 }, '"maxLifetimeMs" must be an integer between 1000 and 9007199254740991.'],
    ['an option it does not have', { ...OPTIONS, maxLifetimeMS: 1000 }, '"maxLifetimeMS" is not an option.'],
    ['no grants', { maxLifetimeMs: 1000 }, '"grants" must be an array of grants.'],
    ['a hole for a grant', { ...OPTIONS, grants: new Array(1) }, '"grants[0]" must be an object.'],
    ['a grant without pins', granting({ claims: [] }), '"grants[0].claims" must be an array of 1 to 64 pins.'],
    [
      'a grant with too many pins',
      granting({ claims: new Array(65).fill(PINS[0]) }),
      '"grants[0].claims" must be an array of 1 to 64 pins.',
    ],
    ['pins written as a record', granting({ claims: { ref: 'main' } }), '"grants[0].claims" must be an array of 1 to 64 pins.'],
    ['a hole for a pin', granting({ claims: new Array(1) }), '"grants[0].claims[0]" must be an object.'],
    [
      'a pin without a name',
      granting({ claims: [{ claim: '', value: 'main' }] }),
      '"grants[0].claims[0].claim" must be 1 to 255 visible ASCII characters.',
    ],
    [
      'a pin with an empty value',
      granting({ claims: [{ claim: 'ref', value: '' }] }),
      '"grants[0].claims[0].value" must be a string of 1 to 1024 characters.',
    ],
    [
      'a pin with a number for its value',
      granting({ claims: [{ claim: 'repository_id', value: 42 }] }),
      '"grants[0].claims[0].value" must be a string of 1 to 1024 characters.',
    ],
    [
      'a pin with a member it does not have',
      granting({ claims: [{ claim: 'ref', value: 'main', pattern: '*' }] }),
      '"grants[0].claims[0].pattern" is not an option.',
    ],
    ['a subject with a space', granting({ subject: 'ci 42' }), '"grants[0].subject" must be 1 to 255 visible ASCII characters.'],
    ['a grant without a tenant', granting({ tenant: undefined }), '"grants[0].tenant" must be 1 to 128 visible ASCII characters.'],
    [
      'roles that are no list',
      granting({ roles: 'publisher' }),
      '"grants[0].roles" must be an array of at most 64 roles, each 1 to 64 visible ASCII characters.',
    ],
    [
      'scopes left out',
      granting({ scopes: undefined }),
      '"grants[0].scopes" must be null or an array of at most 64 scopes, each 1 to 128 visible ASCII characters.',
    ],
    ['a grant with a member it does not have', granting({ role: 'publisher' }), '"grants[0].role" is not an option.'],
  ])('refuses %s', (_name, options, problem) => {
    expect(() => pinnedClaimMapper(options as PinnedClaimMapperOptions)).toThrow(`Invalid pinnedClaimMapper options:\n  - ${problem}`)
  })
})
