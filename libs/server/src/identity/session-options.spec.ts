import type { ServiceClock } from '../service/clock'
import type { SessionsOptions } from './session-options'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { memoryStore } from './__test-utils__/memory-store'
import { ringOf } from './__test-utils__/rings'
import { resolveSessionsOptions } from './session-options'

const KEYS = ringOf('k1')
const NO_RING = '"keys" must be a key ring, as asKeyRing() reads one: one to four ids, each with a secret of its own of 32 to 64 bytes.'
const NO_NAME = '"name" must be a lower-case letter, then at most 31 lower-case letters, digits or hyphens.'
const NO_PROTECTION = '"protection" must be "encrypted" or "signed".'
const NO_SAME_SITE = '"sameSite" must be "lax" or "strict".'
const NO_IDLE = '"idleMs" (one hour when omitted) must be an integer between 60000 and "absoluteMs".'
const NO_ABSOLUTE = '"absoluteMs" must be an integer between 60000 and 2592000000.'
const NO_ROTATE = '"rotateAfterMs" must be an integer between 1000 and one below "idleMs".'
const NO_INSECURE = '"insecure" must be a boolean.'
const NO_PREFIX = '"storePrefix" must be a lower-case letter, then at most 31 lower-case letters, digits or hyphens.'
const NO_CLOCK = '"clock.now()" must be Unix time in milliseconds.'

/**
 * Resolves options no compiler has seen and gives back the lines of the error that was thrown.
 *
 * @param options - Options that replace or join the one sound ring; a member overridden with `undefined` reads as left out.
 * @param clock - The clock to check; a hand clock when omitted.
 * @returns The problem lines, without their indent, or `null` when the options were accepted.
 */
const problems = (options: Record<string, unknown>, clock: unknown = handClock()): string[] | null => {
  try {
    resolveSessionsOptions({ keys: KEYS, ...options } as SessionsOptions, clock as ServiceClock)
    return null
  } catch (error) {
    return (error as Error).message
      .split(/\r?\n/)
      .slice(1)
      .map((line) => line.slice(4))
  }
}

describe('resolveSessionsOptions, the defaults', () => {
  it('fills in every default', () => {
    expect(resolveSessionsOptions({ keys: KEYS }, handClock())).toEqual({
      keys: KEYS,
      shape: { name: '__Host-session', sameSite: 'lax', insecure: false },
      protection: 'encrypted',
      idleMs: 3600000,
      absoluteMs: 43200000,
      rotateAfterMs: 300000,
      store: null,
      storePrefix: 'identity',
    })
  })

  it('keeps every option that was given', () => {
    const store = memoryStore(handClock())
    const given: SessionsOptions = {
      keys: KEYS,
      name: 'sid',
      protection: 'signed',
      sameSite: 'strict',
      idleMs: 120000,
      absoluteMs: 240000,
      rotateAfterMs: 60000,
      insecure: false,
      store,
      storePrefix: 'reports',
    }
    expect(resolveSessionsOptions(given, handClock())).toEqual({
      keys: KEYS,
      shape: { name: '__Host-sid', sameSite: 'strict', insecure: false },
      protection: 'signed',
      idleMs: 120000,
      absoluteMs: 240000,
      rotateAfterMs: 60000,
      store,
      storePrefix: 'reports',
    })
  })

  it('drops the prefix of the cookie name for plain http in development', () => {
    expect(resolveSessionsOptions({ keys: KEYS, insecure: true }, handClock()).shape).toEqual({
      name: 'session',
      sameSite: 'lax',
      insecure: true,
    })
  })

  it('freezes the settings and the shape of the cookie', () => {
    const settings = resolveSessionsOptions({ keys: KEYS }, handClock())
    expect([Object.isFrozen(settings), Object.isFrozen(settings.shape)]).toEqual([true, true])
  })
})

describe('resolveSessionsOptions, each line of the check', () => {
  it('throws a TypeError whose first line names createSessions', () => {
    expect(() => resolveSessionsOptions({ keys: 'k1:secret' } as never, handClock())).toThrow(
      new TypeError(`Invalid createSessions options:\n  - ${NO_RING}`)
    )
  })

  it.each([[undefined], [null], ['keys'], [[]]])('refuses options that are %s with the one line about them', (options) => {
    expect(() => resolveSessionsOptions(options as never, handClock())).toThrow(
      new TypeError('Invalid createSessions options:\n  - "options" must be an object.')
    )
  })

  it.each([
    ['the store', 'Store', {}],
    ['sameSite', 'samesite', 'strict'],
    ['the absolute lifetime', 'absoluteMS', 3600000],
    ['an option set to undefined', 'Store', undefined],
  ])('refuses an option it does not know, such as %s under a mistyped name', (_label, name, value) => {
    expect(problems({ [name]: value })).toEqual([`"${name}" is not an option.`])
  })

  it.each([[undefined], [{}], [{ ids: [], reveal: () => undefined }], ['k1:c2VjcmV0']])('refuses %s as the ring', (keys) => {
    expect(problems({ keys })).toEqual([NO_RING])
  })

  it.each([['Session'], [''], ['__Host-session'], ['s'.repeat(33)], [7]])('refuses the name %s', (name) => {
    expect(problems({ name })).toEqual([NO_NAME])
  })

  it.each([['plain'], ['ENCRYPTED'], [true]])('refuses the protection %s', (protection) => {
    expect(problems({ protection })).toEqual([NO_PROTECTION])
  })

  it.each([['none'], ['None'], ['Lax'], [false]])('refuses a sameSite of %s', (sameSite) => {
    expect(problems({ sameSite })).toEqual([NO_SAME_SITE])
  })

  it.each([[59999], [60000.5], ['60000'], [null], [43200001]])('refuses an idle lifetime of %s', (idleMs) => {
    expect(problems({ idleMs })).toEqual([NO_IDLE])
  })

  it.each([[2592000001], [43200000.5], ['43200000'], [null]])('refuses an absolute lifetime of %s, in one line', (absoluteMs) => {
    expect(problems({ absoluteMs })).toEqual([NO_ABSOLUTE])
  })

  it('refuses an absolute lifetime below a minute, in one line, when the other two are written out to fit', () => {
    expect(problems({ absoluteMs: 59999, idleMs: 60000, rotateAfterMs: 1000 })).toEqual([NO_ABSOLUTE])
  })

  it.each([[999], [3600000], [1000.5], ['1000'], [null]])('refuses a rotation age of %s', (rotateAfterMs) => {
    expect(problems({ rotateAfterMs })).toEqual([NO_ROTATE])
  })

  it.each([['yes'], [0], [null]])('refuses an insecure of %s', (insecure) => {
    expect(problems({ insecure })).toEqual([NO_INSECURE])
  })

  it.each([['get'], ['set'], ['compareAndSet']])('refuses a store without %s', (name) => {
    expect(problems({ store: { ...memoryStore(handClock()), [name]: undefined } })).toEqual([`"store.${name}" must be a function.`])
  })

  it.each([[null], ['redis://store'], [7]])('lists every function of a store that is %s', (store) => {
    expect(problems({ store })).toEqual([
      '"store.get" must be a function.',
      '"store.set" must be a function.',
      '"store.compareAndSet" must be a function.',
    ])
  })

  it.each([['Identity'], [''], ['a:b'], ['p'.repeat(33)], [7]])('refuses the store prefix %s', (storePrefix) => {
    expect(problems({ storePrefix })).toEqual([NO_PREFIX])
  })

  it.each([
    ['is below the floor of a wall clock', { now: () => 999999999999 }],
    ['starts at zero', { now: () => 0 }],
    ['gives no number', { now: () => Number.NaN }],
    ['throws', { now: () => JSON.parse('{') }],
    ['is no clock', null],
  ])('refuses a clock that %s', (_label, clock) => {
    expect(problems({}, clock)).toEqual([NO_CLOCK])
  })

  it('accepts a clock exactly at the floor', () => {
    expect(problems({}, { now: () => 1000000000000 })).toBeNull()
  })

  it('lists every problem at once, in the order the options are documented', () => {
    const options = {
      keys: null,
      name: 'S',
      protection: 'none',
      sameSite: 'none',
      idleMs: 1,
      absoluteMs: 1,
      rotateAfterMs: 1,
      insecure: 1,
      store: {},
      storePrefix: 'P',
    }
    expect(problems(options, { now: () => 0 })).toEqual([
      NO_RING,
      NO_NAME,
      NO_PROTECTION,
      NO_SAME_SITE,
      NO_IDLE,
      NO_ABSOLUTE,
      NO_ROTATE,
      NO_INSECURE,
      '"store.get" must be a function.',
      '"store.set" must be a function.',
      '"store.compareAndSet" must be a function.',
      NO_PREFIX,
      NO_CLOCK,
    ])
  })

  it('never quotes a value that was given', () => {
    expect(() => resolveSessionsOptions({ keys: KEYS, name: 'MARKER-VALUE', storePrefix: 'MARKER-VALUE' }, handClock())).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('MARKER-VALUE') })
    )
  })
})

describe('resolveSessionsOptions, the lifetimes against each other', () => {
  it('accepts the shortest lifetimes there are', () => {
    expect(problems({ idleMs: 60000, absoluteMs: 60000, rotateAfterMs: 1000 })).toBeNull()
  })

  it('accepts the longest lifetimes there are', () => {
    expect(problems({ idleMs: 2592000000, absoluteMs: 2592000000, rotateAfterMs: 2591999999 })).toBeNull()
  })

  it('refuses an idle lifetime above the absolute one', () => {
    expect(problems({ idleMs: 240001, absoluteMs: 240000, rotateAfterMs: 60000 })).toEqual([NO_IDLE])
  })

  it('accepts an idle lifetime equal to the absolute one', () => {
    expect(problems({ idleMs: 600000, absoluteMs: 600000 })).toBeNull()
  })

  it('refuses a rotation age equal to the idle lifetime', () => {
    expect(problems({ idleMs: 600000, rotateAfterMs: 600000 })).toEqual([NO_ROTATE])
  })

  it('accepts a rotation age one below the idle lifetime', () => {
    expect(problems({ idleMs: 600000, rotateAfterMs: 599999 })).toBeNull()
  })

  it('judges the default idle lifetime against an absolute one that was given', () => {
    expect(problems({ absoluteMs: 1800000 })).toEqual([NO_IDLE])
  })

  it('judges the default rotation age against an idle lifetime that was given', () => {
    expect(problems({ idleMs: 300000 })).toEqual([NO_ROTATE])
  })

  it('does not blame the rotation age for an idle lifetime that was refused', () => {
    expect(problems({ idleMs: 1, rotateAfterMs: 120000 })).toEqual([NO_IDLE])
  })

  it('does not blame the idle lifetime for an absolute one that was refused', () => {
    expect(problems({ idleMs: 86400000, absoluteMs: 2592000001 })).toEqual([NO_ABSOLUTE])
  })
})
