import type { Authenticator, IdentityOptions } from './types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { scripted } from './__test-utils__/authenticators'
import { requestFor } from './__test-utils__/requests'
import { drive } from './__test-utils__/steps'
import { optionalIdentity, requireIdentity } from './identity-step'

const BUILDERS = [
  ['requireIdentity', requireIdentity],
  ['optionalIdentity', optionalIdentity],
] as const

const SOUND = { challenge: null }
const NO_LIST = '"authenticators" must be an array of 1 to 8 authenticators.'
const NO_NAME = '.name" must be a lower-case letter, then at most 31 lower-case letters, digits or hyphens.'
const NO_TWINS = '"authenticators" must not hold two authenticators of one name.'
const NO_CHALLENGE = '"challenge" must be null or 1 to 256 characters that make a valid header value.'
const NO_SCHEMES = '"ignoreSchemes" must be an array of at most 8 schemes, each a letter, then at most 31 letters, digits or hyphens.'
const NO_MEMBERS = [
  `"authenticators[0]${NO_NAME}`,
  '"authenticators[0].ambient" must be a boolean.',
  '"authenticators[0].authorization" must be a boolean.',
  '"authenticators[0].claims" must be a function.',
  '"authenticators[0].read" must be a function.',
]

/**
 * Builds a step from arguments no compiler has seen and gives back the lines of the error it threw.
 *
 * @param authenticators - What a caller without types hands in as the list.
 * @param options - What it hands in as the options; a null challenge when the argument is left out.
 * @param build - The function under test; `requireIdentity` when omitted.
 * @returns The problem lines, without their indent, or `null` when the step was built.
 */
const problems = (authenticators: unknown, options: unknown = SOUND, build: unknown = requireIdentity): string[] | null => {
  try {
    ;(build as typeof requireIdentity)(authenticators as Authenticator[], options as IdentityOptions)
    return null
  } catch (error) {
    return (error as Error).message
      .split(/\r?\n/)
      .slice(1)
      .map((line) => line.slice(4))
  }
}

/**
 * Builds one entry of the list with a member replaced.
 *
 * @param overrides - Members that replace the sound ones; one overridden with `undefined` reads as left out.
 * @returns One element of the list handed to a step.
 */
const entry = (overrides: Record<string, unknown>): Record<string, unknown> => ({ ...scripted('key'), ...overrides })

describe.each(BUILDERS)('%s, its options', (name, build) => {
  it('throws a TypeError whose first line names the function', () => {
    expect(() => build([], { challenge: null })).toThrow(new TypeError(`Invalid ${name} options:\n  - ${NO_LIST}`))
  })

  it('builds a frozen step and refusal from one authenticator and a challenge', () => {
    const built = build([scripted('key')], { challenge: 'Bearer' })
    expect([Object.isFrozen(built), typeof built.step, typeof built.refuse]).toEqual([true, 'function', 'function'])
  })

  it('lists every problem at once, the authenticators first, then the challenge, then the schemes', () => {
    expect(problems([entry({ name: 'Key' }), scripted('key'), scripted('key')], { ignoreSchemes: 'basic' }, build)).toEqual([
      `"authenticators[0]${NO_NAME}`,
      NO_TWINS,
      NO_CHALLENGE,
      NO_SCHEMES,
    ])
  })

  it('refuses an option it does not know, such as the ignored schemes under a mistyped name', () => {
    expect(problems([scripted('key')], { challenge: null, ignoreScheme: ['basic'] }, build)).toEqual(['"ignoreScheme" is not an option.'])
  })

  it('lists an option it does not know after the problems of the known ones', () => {
    expect(problems([scripted('key')], { Challenge: 'Bearer', ignoreSchemes: 'basic' }, build)).toEqual([
      NO_CHALLENGE,
      NO_SCHEMES,
      '"Challenge" is not an option.',
    ])
  })

  it.each([[undefined], [null], ['challenge'], [[]], [7]])('refuses options that are %s with the one line about them', (options) => {
    expect(() => build([scripted('key')], options as never)).toThrow(
      new TypeError(`Invalid ${name} options:\n  - "options" must be an object.`)
    )
  })
})

describe('an identity step, its list of authenticators', () => {
  it.each([
    ['nothing', undefined],
    ['null', null],
    ['an object that only looks like an array', { 0: scripted('key'), length: 1 }],
    ['an empty array', []],
    ['nine authenticators', Array.from({ length: 9 }, (_, index) => scripted(`key-${index}`))],
  ])('refuses %s as the list', (_label, authenticators) => {
    expect(problems(authenticators)).toEqual([NO_LIST])
  })

  it('accepts eight authenticators', () => {
    expect(problems(Array.from({ length: 8 }, (_, index) => scripted(`key-${index}`)))).toBeNull()
  })

  it.each([['Key'], ['1key'], ['k'.repeat(33)], [''], [7], [undefined]])('refuses the name %s', (name) => {
    expect(problems([entry({ name })])).toEqual([`"authenticators[0]${NO_NAME}`])
  })

  it('accepts a name of 32 characters', () => {
    expect(problems([entry({ name: `k${'-'.repeat(31)}` })])).toBeNull()
  })

  it.each([['ambient'], ['authorization']])('refuses an authenticator whose %s is no boolean', (member) => {
    expect(problems([scripted('session'), entry({ [member]: 'yes' })])).toEqual([`"authenticators[1].${member}" must be a boolean.`])
  })

  it.each([['ambient'], ['authorization']])('refuses an authenticator that leaves %s out', (member) => {
    expect(problems([entry({ [member]: undefined })])).toEqual([`"authenticators[0].${member}" must be a boolean.`])
  })

  it.each([['claims'], ['read']])('refuses an authenticator whose %s is no function', (member) => {
    expect(problems([entry({ [member]: true })])).toEqual([`"authenticators[0].${member}" must be a function.`])
  })

  it.each([[null], [undefined], ['key'], [7]])('lists every member of an entry that is %s', (given) => {
    expect(problems([given])).toEqual(NO_MEMBERS)
  })

  it('reads a hole in the list as an entry with no member', () => {
    expect(problems(Object.assign(new Array(2), { 1: scripted('key') }))).toEqual(NO_MEMBERS)
  })

  it('refuses two authenticators of one name', () => {
    expect(problems([scripted('key'), scripted('session', { ambient: true }), scripted('key')])).toEqual([NO_TWINS])
  })

  it('never quotes a name that was given', () => {
    expect(() => requireIdentity([entry({ name: 'MARKER-VALUE' }) as never], { challenge: null })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('MARKER-VALUE') })
    )
  })

  it('reads what an authenticator declares once, when the step is built', async () => {
    const mutable = { ...scripted('late', { reading: { outcome: 'absent' } }) }
    const step = optionalIdentity([mutable], { challenge: null })
    // why: an explicit authenticator may not answer absent, and turning ambient after the step was built must not make it one
    mutable.ambient = true
    expect((await drive([step.step], requestFor('GET', '/'))).response.status).toBe(500)
  })

  it('keeps its own copy of the list', async () => {
    const list = [scripted('key', { claims: false })]
    const step = optionalIdentity(list, { challenge: null })
    list.push(scripted('other'))
    expect((await drive([step.step], requestFor('GET', '/'))).callers).toEqual([null])
  })
})

describe('an identity step, its challenge and its ignored schemes', () => {
  it.each([[undefined], [''], ['c'.repeat(257)], ['Bearer\r\nSet-Cookie: a=b'], ['Bearer \u0000'], [7], [false]])(
    'refuses the challenge %s',
    (challenge) => {
      expect(problems([scripted('key')], { challenge })).toEqual([NO_CHALLENGE])
    }
  )

  it.each([[null], ['Bearer'], ['Bearer realm="reports", error="invalid_token"'], ['c'.repeat(256)]])(
    'accepts the challenge %s',
    (challenge) => {
      expect(problems([scripted('key')], { challenge })).toBeNull()
    }
  )

  it.each([
    ['a text', 'basic'],
    ['null', null],
    ['nine schemes', Array.from({ length: 9 }, () => 'Basic')],
    ['an empty scheme', ['']],
    ['a scheme with a space', ['Basic realm']],
    ['a scheme that starts with a digit', ['1basic']],
    ['a scheme of 33 characters', [`b${'a'.repeat(32)}`]],
    ['a number', [7]],
  ])('refuses %s as the ignored schemes', (_label, ignoreSchemes) => {
    expect(problems([scripted('key')], { challenge: null, ignoreSchemes })).toEqual([NO_SCHEMES])
  })

  it('reads a hole among the ignored schemes as an entry that is no scheme', () => {
    expect(problems([scripted('key')], { challenge: null, ignoreSchemes: Object.assign(new Array(2), { 1: 'Digest' }) })).toEqual([
      NO_SCHEMES,
    ])
  })

  it.each([
    ['none', []],
    ['one scheme', ['Basic']],
    ['schemes with digits and hyphens', ['AWS4-HMAC-SHA256', 'Negotiate']],
    ['eight schemes', Array.from({ length: 8 }, (_, index) => `Scheme${index}`)],
    ['a scheme of 32 characters', [`b${'a'.repeat(31)}`]],
  ])('accepts %s as the ignored schemes', (_label, ignoreSchemes) => {
    expect(problems([scripted('key')], { challenge: null, ignoreSchemes })).toBeNull()
  })
})
