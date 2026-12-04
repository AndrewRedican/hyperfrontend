import type { SessionBench, SessionBenchOptions } from './__test-utils__/sessions'
import type { KeyRing, SessionReading, ValidSession } from './types'
import { createHash } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { recordingContext } from './__test-utils__/requests'
import { ringOf } from './__test-utils__/rings'
import { carrying, cookiePair, sessionBench, WHO } from './__test-utils__/sessions'
import { asKeyRing } from './key-ring'

const CLEARED = ['__Host-session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax']
const HOUR = 3600000

/**
 * Reads a cookie header on a bench.
 *
 * @param bench - The sessions that read.
 * @param cookie - The text of the `cookie` header; no header when omitted.
 * @returns The reading.
 */
const read = (bench: SessionBench, cookie?: string): Promise<SessionReading> => bench.sessions.read(carrying(cookie), recordingContext())

/**
 * Signs a caller in on one instance and reads the cookie on another that shares its clock.
 *
 * @param issuer - Options of the instance that issues.
 * @param reader - Options of the instance that reads.
 * @param after - How long after sign-in the cookie is read, in milliseconds.
 * @returns The reading of the second instance.
 */
const across = async (issuer: SessionBenchOptions, reader: SessionBenchOptions, after = 0): Promise<SessionReading> => {
  const clock = handClock()
  const { cookie } = await sessionBench(issuer, clock).signIn()
  clock.shift(after)
  return read(sessionBench(reader, clock), cookie)
}

/**
 * Builds a ring whose one key has the id `k1` and another secret than the ring of the benches.
 *
 * @returns A ring that names the same key and opens nothing the benches sealed.
 */
const impostorRing = (): KeyRing => asKeyRing().read(`k1:${createHash('sha256').update('another secret').digest('base64url')}`) as KeyRing

describe('read, a request without the cookie', () => {
  it('reads no cookie header as none', async () => {
    expect(await read(sessionBench())).toEqual({ state: 'none' })
  })

  it('reads a header with other cookies only as none', async () => {
    expect(await read(sessionBench(), 'theme=dark; __Host-session-hint=1; session=AQEC')).toEqual({ state: 'none' })
  })

  it('does not ask the store for a request without the cookie', async () => {
    const bench = sessionBench({ store: true })
    bench.store.fail()
    expect(await read(bench)).toEqual({ state: 'none' })
  })
})

describe.each([['encrypted'], ['signed']] as const)('read, with %s cookies', (protection) => {
  it('accepts the cookie among others, with spaces and tabs around it', async () => {
    const bench = sessionBench({ protection })
    const { cookie, session } = await bench.signIn()
    expect(await read(bench, `theme=dark;\t ${cookie} ; lang=en`)).toEqual({ state: 'valid', session, due: false })
  })

  it('freezes the reading and the session', async () => {
    const bench = sessionBench({ protection })
    const reading = (await read(bench, (await bench.signIn()).cookie)) as ValidSession
    expect([Object.isFrozen(reading), Object.isFrozen(reading.session), Object.isFrozen(reading.session.roles)]).toEqual([true, true, true])
  })

  it('reads two cookies of the name as invalid, duplicate, with the clearing line', async () => {
    const bench = sessionBench({ protection })
    const { cookie } = await bench.signIn()
    expect(await read(bench, `${cookie}; ${cookie}`)).toEqual({ state: 'invalid', reason: 'duplicate', cookies: CLEARED })
  })

  it.each([
    ['an empty value', '__Host-session='],
    ['a value outside the alphabet', '__Host-session=AQE+'],
    ['a value that is no sealed value', '__Host-session=AQEC'],
    ['a value of 4097 characters', `__Host-session=${'A'.repeat(4097)}`],
  ])('reads %s as invalid, malformed, with the clearing line', async (_label, cookie) => {
    expect(await read(sessionBench({ protection }), cookie)).toEqual({ state: 'invalid', reason: 'malformed', cookies: CLEARED })
  })

  it('reads a cookie of the other protection as malformed and never downgrades', async () => {
    const other = protection === 'signed' ? 'encrypted' : 'signed'
    expect(await across({ protection: other }, { protection })).toEqual({ state: 'invalid', reason: 'malformed', cookies: CLEARED })
  })

  it('reads a cookie under a key the ring lacks as invalid, unknown-key, and never clears it', async () => {
    expect(await across({ protection, keys: ringOf('k2', 'k1') }, { protection, keys: ringOf('k1') })).toEqual({
      state: 'invalid',
      reason: 'unknown-key',
      cookies: [],
    })
  })

  it('reads a cookie under another secret of the same key id as unopenable, with the clearing line', async () => {
    expect(await across({ protection, keys: impostorRing() }, { protection })).toEqual({
      state: 'invalid',
      reason: 'unopenable',
      cookies: CLEARED,
    })
  })

  it('reads a cookie whose last character was changed as unopenable or malformed, never as valid', async () => {
    const bench = sessionBench({ protection })
    const { cookie } = await bench.signIn()
    const reading = await read(bench, `${cookie.slice(0, -1)}${cookie.endsWith('A') ? 'Q' : 'A'}`)
    expect([reading.state, (reading as { cookies?: unknown }).cookies]).toEqual(['invalid', CLEARED])
  })

  it('reads a value moved from a cookie of another name as unopenable', async () => {
    const clock = handClock()
    const { cookie } = await sessionBench({ protection, name: 'other' }, clock).signIn()
    const moved = cookie.replace('__Host-other=', '__Host-session=')
    expect(await read(sessionBench({ protection }, clock), moved)).toEqual({ state: 'invalid', reason: 'unopenable', cookies: CLEARED })
  })

  it('accepts a session of another service on the same ring and cookie name, which is why a ring belongs to one service', async () => {
    expect((await across({ protection }, { protection })).state).toBe('valid')
  })
})

describe('read, the lifetimes on the clock', () => {
  it.each([
    [HOUR - 1, 'valid'],
    [HOUR, 'invalid'],
    [HOUR + 1, 'invalid'],
  ])('reads an unrotated session %d ms after sign-in, the idle lifetime being an hour, as %s', async (after, state) => {
    expect((await across({}, {}, after)).state).toBe(state)
  })

  it('reads a session past its idle lifetime as expired, with the clearing line', async () => {
    expect(await across({}, {}, HOUR)).toEqual({ state: 'invalid', reason: 'expired', cookies: CLEARED })
  })

  it.each([
    [2 * HOUR - 1, 'valid'],
    [2 * HOUR, 'invalid'],
  ])('reads a session kept alive by rotation %d ms after sign-in, the absolute lifetime being two hours, as %s', async (after, state) => {
    const bench = sessionBench({ absoluteMs: 2 * HOUR })
    const { session } = await bench.signIn()
    bench.clock.shift(1.5 * HOUR - 1)
    const rotated = await bench.sessions.rotate(session, session.roles, recordingContext())
    bench.clock.shift(after - (1.5 * HOUR - 1))
    expect((await read(bench, cookiePair(rotated.cookies[0]))).state).toBe(state)
  })

  it('applies an idle lifetime that was lowered to a cookie already out', async () => {
    expect(await across({}, { idleMs: 600000 }, 600000)).toEqual({ state: 'invalid', reason: 'expired', cookies: CLEARED })
  })

  it('still accepts that cookie one millisecond before the lowered idle lifetime', async () => {
    expect((await across({}, { idleMs: 600000 }, 599999)).state).toBe('valid')
  })

  it.each([
    [2 * HOUR - 1, 'valid'],
    [2 * HOUR, 'invalid'],
  ])(
    'applies an absolute lifetime lowered to two hours to a cookie already out: %d ms after sign-in it reads as %s',
    async (after, state) => {
      const clock = handClock()
      const issuer = sessionBench({}, clock)
      const { session } = await issuer.signIn()
      clock.shift(1.5 * HOUR)
      const rotated = await issuer.sessions.rotate(session, session.roles, recordingContext())
      clock.shift(after - 1.5 * HOUR)
      // note: the cookie's own expiry and its idle lifetime both end half an hour later, so only the lowered absolute lifetime can refuse it
      expect((await read(sessionBench({ absoluteMs: 2 * HOUR }, clock), cookiePair(rotated.cookies[0]))).state).toBe(state)
    }
  )

  it('holds a cookie to its own expiry when the lifetimes were raised since it was sealed', async () => {
    expect(await across({ idleMs: 600000 }, { idleMs: 2 * HOUR }, 600000)).toEqual({
      state: 'invalid',
      reason: 'expired',
      cookies: CLEARED,
    })
  })

  it('accepts a session when the clock was set back below its sign-in', async () => {
    expect(await across({}, {}, -HOUR)).toMatchObject({ state: 'valid', due: false })
  })

  it('does not ask the store about a session that has expired', async () => {
    const bench = sessionBench({ store: true })
    const { cookie } = await bench.signIn()
    bench.clock.shift(HOUR)
    bench.store.fail()
    expect((await read(bench, cookie)).state).toBe('invalid')
  })
})

describe('read, whether a rotation is due', () => {
  it.each([
    [299999, false],
    [300000, true],
    [3599999, true],
  ])('says %d ms after the last rotation, the rotation age being five minutes, that due is %s', async (after, due) => {
    expect(await across({}, {}, after)).toMatchObject({ state: 'valid', due })
  })

  it('says a fresh cookie is due when it was sealed under a key that is no longer the first of the ring', async () => {
    expect(await across({ keys: ringOf('k1') }, { keys: ringOf('k2', 'k1') })).toMatchObject({ state: 'valid', due: true })
  })

  it('says a fresh cookie under the first key of a ring of two is not due', async () => {
    expect(await across({ keys: ringOf('k2', 'k1') }, { keys: ringOf('k2', 'k1') })).toMatchObject({ state: 'valid', due: false })
  })

  it('applies a rotation age that was lowered to a cookie already out', async () => {
    expect(await across({}, { rotateAfterMs: 60000 }, 60000)).toMatchObject({ state: 'valid', due: true })
  })
})

describe('read, with a store', () => {
  it('reads a session nobody revoked as valid', async () => {
    const bench = sessionBench({ store: true })
    expect((await read(bench, (await bench.signIn()).cookie)).state).toBe('valid')
  })

  it('reads a revoked session as revoked, with the clearing line', async () => {
    const bench = sessionBench({ store: true })
    const { cookie, session } = await bench.signIn()
    await bench.sessions.revoke({ id: session.id }, recordingContext())
    expect(await read(bench, cookie)).toEqual({ state: 'revoked', cookies: CLEARED })
  })

  it('reads the session of the insecure cookie with the line that clears that cookie', async () => {
    const bench = sessionBench({ store: true, insecure: true, sameSite: 'strict' })
    const { cookie } = await bench.signIn()
    await bench.sessions.revoke({ issuer: WHO.issuer, subject: WHO.subject }, recordingContext())
    expect(await read(bench, cookie)).toEqual({ state: 'revoked', cookies: ['session=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict'] })
  })
})
