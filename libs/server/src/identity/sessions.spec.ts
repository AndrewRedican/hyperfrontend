import type { HttpError } from '../service/http-error'
import type { SessionBenchOptions } from './__test-utils__/sessions'
import type { Session, SessionReading, SessionSubject, ValidSession } from './types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { recordingContext } from './__test-utils__/requests'
import { ringOf } from './__test-utils__/rings'
import { carrying, cookiePair, sessionBench, WHO } from './__test-utils__/sessions'
import { createSessions } from './sessions'

const START = 1700000000000
const ID = /^[A-Za-z0-9_-]{22}$/

/**
 * Settles a promise into what a spec asserts on.
 *
 * @param pending - A call that should reject.
 * @returns The status and code of an `HttpError`, the name of any other error, or `'resolved'`.
 */
const failure = (pending: Promise<unknown>): Promise<unknown> =>
  pending.then(
    () => 'resolved',
    (error: HttpError) => (error.name === 'HttpError' ? { status: error.status, code: error.code } : error.name)
  )

/**
 * Builds roles that make a session larger and larger.
 *
 * @param count - How many roles.
 * @returns Roles of 64 characters each.
 */
const manyRoles = (count: number): string[] => Array.from({ length: count }, (_, index) => `${index}`.padEnd(64, 'r'))

/**
 * Reads a cookie back on a bench and expects it to be accepted.
 *
 * @param bench - The sessions that read.
 * @param cookie - The `cookie` header.
 * @returns The reading, typed as a valid one.
 */
const readBack = async (bench: ReturnType<typeof sessionBench>, cookie: string): Promise<ValidSession> =>
  (await bench.sessions.read(carrying(cookie), recordingContext())) as ValidSession

describe('createSessions', () => {
  it('builds frozen sessions with the five methods', () => {
    const { sessions } = sessionBench()
    expect([
      Object.isFrozen(sessions),
      ...['read', 'issue', 'rotate', 'clear', 'revoke'].map((name) => typeof sessions[name as 'read']),
    ]).toEqual([true, 'function', 'function', 'function', 'function', 'function'])
  })

  it.each([
    [{}, '__Host-session'],
    [{ name: 'sid' }, '__Host-sid'],
    [{ insecure: true }, 'session'],
    [{ name: 'sid', insecure: true }, 'sid'],
  ] as [SessionBenchOptions, string][])('names the cookie of %j %s', (options, name) => {
    expect(sessionBench(options).sessions.cookieName).toBe(name)
  })

  it.each([
    [{}, 'lax'],
    [{ sameSite: 'lax' }, 'lax'],
    [{ sameSite: 'strict' }, 'strict'],
  ] as [SessionBenchOptions, string][])('tells the SameSite of %j as %s', (options, sameSite) => {
    expect(sessionBench(options).sessions.sameSite).toBe(sameSite)
  })

  it('is revocable with a store and not without one', () => {
    expect([sessionBench({ store: true }).sessions.revocable, sessionBench().sessions.revocable]).toEqual([true, false])
  })

  it('draws the id of a session from the injected source', async () => {
    const randomBytes = (length: number): Uint8Array => new Uint8Array(length).fill(7)
    const { session } = await createSessions({ keys: ringOf('k1') }, { clock: handClock(), randomBytes }).issue(WHO, recordingContext())
    expect(session.id).toBe(Buffer.alloc(16, 7).toString('base64url'))
  })

  it('refuses a clock below the floor of a wall clock when it is built', () => {
    const monotonic = { now: () => 5000, setTimeout: () => 0, clearTimeout: () => undefined }
    expect(() => createSessions({ keys: ringOf('k1') }, { clock: monotonic })).toThrow(
      new TypeError('Invalid createSessions options:\n  - "clock.now()" must be Unix time in milliseconds.')
    )
  })

  it('runs on the system clock and the generator of the platform when nothing is injected', async () => {
    const sessions = createSessions({ keys: ringOf('k1') })
    const { cookies } = await sessions.issue(WHO, recordingContext())
    expect((await sessions.read(carrying(cookiePair(cookies[0])), recordingContext())).state).toBe('valid')
  })
})

describe.each([['encrypted'], ['signed']] as const)('issue, with %s cookies', (protection) => {
  it('makes a session of the subject, with both times at now, the idle expiry and an empty epoch', async () => {
    const { session } = await sessionBench({ protection }).signIn()
    expect(session).toEqual({
      id: expect.stringMatching(ID),
      ...WHO,
      createdAt: START,
      rotatedAt: START,
      expiresAt: START + 3600000,
      epoch: '',
    })
  })

  it('gives every session an id of its own', async () => {
    const bench = sessionBench({ protection })
    expect((await bench.signIn()).session.id).not.toBe((await bench.signIn()).session.id)
  })

  it('writes one cookie line with the attributes in their fixed order', async () => {
    expect((await sessionBench({ protection }).signIn()).cookies).toEqual([
      expect.stringMatching(/^__Host-session=[A-Za-z0-9_-]+; Path=\/; Max-Age=3600; HttpOnly; Secure; SameSite=Lax$/),
    ])
  })

  it('reads the session it issued back as it was', async () => {
    const bench = sessionBench({ protection })
    const signedIn = await bench.signIn()
    expect(await bench.sessions.read(carrying(signedIn.cookie), recordingContext())).toEqual({
      state: 'valid',
      session: signedIn.session,
      due: false,
    })
  })

  it('seals two sessions of one subject into two different values', async () => {
    const bench = sessionBench({ protection })
    expect((await bench.signIn()).cookie).not.toBe((await bench.signIn()).cookie)
  })

  it('shows what the session holds only when the cookie is signed and not encrypted', async () => {
    const { cookie } = await sessionBench({ protection }).signIn({ ...WHO, subject: 'visible-subject' })
    expect(Buffer.from(cookie.slice('__Host-session='.length), 'base64url').includes('visible-subject')).toBe(protection === 'signed')
  })
})

describe('issue', () => {
  it('writes SameSite=Strict for a strict cookie', async () => {
    expect((await sessionBench({ sameSite: 'strict' }).signIn()).cookies[0]).toMatch(
      /; Path=\/; Max-Age=3600; HttpOnly; Secure; SameSite=Strict$/
    )
  })

  it('writes neither the prefix nor Secure with the insecure switch', async () => {
    expect((await sessionBench({ insecure: true }).signIn()).cookies[0]).toMatch(
      /^session=[A-Za-z0-9_-]+; Path=\/; Max-Age=3600; HttpOnly; SameSite=Lax$/
    )
  })

  it('never writes Domain or Expires', async () => {
    expect((await sessionBench().signIn()).cookies[0]).not.toMatch(/Domain|Expires/i)
  })

  it('rounds Max-Age up to whole seconds of the idle lifetime', async () => {
    expect((await sessionBench({ idleMs: 90500, rotateAfterMs: 1000 }).signIn()).cookies[0]).toContain('; Max-Age=91;')
  })

  it('floors a clock that reads a fraction of a millisecond, since a sealed time is an integer', async () => {
    const clock = handClock()
    clock.shift(0.75)
    expect((await sessionBench({}, clock).signIn()).session).toMatchObject({
      createdAt: START,
      rotatedAt: START,
      expiresAt: START + 3600000,
    })
  })

  it('freezes the session, its roles and the cookie lines', async () => {
    const { session, cookies } = await sessionBench().signIn()
    expect([Object.isFrozen(session), Object.isFrozen(session.roles), Object.isFrozen(cookies)]).toEqual([true, true, true])
  })

  it('drops members of the subject it does not know', async () => {
    const { session } = await sessionBench().signIn({ ...WHO, admin: true } as SessionSubject)
    expect(Object.keys(session)).toEqual(['id', 'issuer', 'subject', 'tenant', 'roles', 'createdAt', 'rotatedAt', 'epoch', 'expiresAt'])
  })

  it.each([
    ['a subject with a space', { ...WHO, subject: 'u 1' }],
    ['a tenant left out', { ...WHO, tenant: undefined }],
    ['a role with a space', { ...WHO, roles: ['Domain Users'] }],
    ['sixty-five roles', { ...WHO, roles: manyRoles(65) }],
    ['nothing', undefined],
  ])('rejects with 500 principal-invalid for %s', async (_label, who) => {
    expect(await failure(sessionBench().sessions.issue(who as SessionSubject, recordingContext()))).toEqual({
      status: 500,
      code: 'principal-invalid',
    })
  })

  it('reports a subject that fails its check, with an error that holds nothing of it', async () => {
    const context = recordingContext()
    await failure(sessionBench().sessions.issue({ ...WHO, subject: 'MARKER VALUE' }, context))
    expect(context.reports.map(([code, error]) => [code, (error as Error).name, String(error).includes('MARKER')])).toEqual([
      ['principal-invalid', 'TypeError', false],
    ])
  })

  it('issues a session whose line is as long as a cookie may be and refuses the next size up with 500 session-too-large', async () => {
    const { sessions } = sessionBench()
    const sizes: number[] = []
    let refused: unknown = null
    for (let length = 1; length <= 128 && refused === null; length += 1) {
      const pending = sessions.issue({ ...WHO, tenant: 't'.repeat(length), roles: manyRoles(41) }, recordingContext())
      refused = await pending.then(
        ({ cookies }) => (sizes.push((cookies[0] as string).length), null),
        (error: HttpError) => ({ status: error.status, code: error.code })
      )
    }
    expect([Math.max(...sizes) > 4090, Math.max(...sizes) <= 4096, refused]).toEqual([
      true,
      true,
      { status: 500, code: 'session-too-large' },
    ])
  })
})

describe('rotate', () => {
  /**
   * Issues a session, lets time pass and rotates it with new roles.
   *
   * @param after - How long after sign-in the rotation happens, in milliseconds.
   * @param options - Options of the sessions.
   * @returns The session as issued and as rotated, with the rotation's cookie header.
   */
  const rotatedAfter = async (
    after: number,
    options: SessionBenchOptions = {}
  ): Promise<{ before: Session; after: Session; line: string; reading: SessionReading }> => {
    const bench = sessionBench(options)
    const { session } = await bench.signIn()
    bench.clock.shift(after)
    const rotated = await bench.sessions.rotate(session, ['admin'], recordingContext())
    return {
      before: session,
      after: rotated.session,
      line: rotated.cookies[0] as string,
      reading: await bench.sessions.read(carrying(cookiePair(rotated.cookies[0])), recordingContext()),
    }
  }

  it('keeps the id, the caller, the sign-in time and the epoch', async () => {
    const { before, after } = await rotatedAfter(300000, { store: true })
    const kept = ({ id, issuer, subject, tenant, createdAt, epoch }: Session): unknown[] => [id, issuer, subject, tenant, createdAt, epoch]
    expect(kept(after)).toEqual(kept(before))
  })

  it('sets the roles, the rotation time and a new idle expiry', async () => {
    const { after } = await rotatedAfter(300000)
    expect(after).toMatchObject({ roles: ['admin'], rotatedAt: START + 300000, expiresAt: START + 300000 + 3600000 })
  })

  it('writes a cookie that reads back as the rotated session, no longer due', async () => {
    const { after, reading } = await rotatedAfter(300000)
    expect(reading).toEqual({ state: 'valid', session: after, due: false })
  })

  it('caps the expiry at the absolute lifetime', async () => {
    const { after, line } = await rotatedAfter(11.5 * 3600000)
    expect([after.expiresAt, line.includes('; Max-Age=1800;')]).toEqual([START + 43200000, true])
  })

  it('still rotates one millisecond before the absolute lifetime ends, into a cookie of one second', async () => {
    const { line } = await rotatedAfter(43200000 - 1)
    expect(line).toContain('; Max-Age=1;')
  })

  it.each([[43200000], [43200001], [86400000]])(
    'rejects with 401 session-expired %d ms after sign-in, the absolute lifetime being twelve hours',
    async (after) => {
      const bench = sessionBench()
      const { session } = await bench.signIn()
      bench.clock.shift(after)
      expect(await failure(bench.sessions.rotate(session, ['admin'], recordingContext()))).toEqual({ status: 401, code: 'session-expired' })
    }
  )

  it('does not retire the cookie it replaces, which stays good until its own idle expiry', async () => {
    const bench = sessionBench()
    const signedIn = await bench.signIn()
    bench.clock.shift(300000)
    await bench.sessions.rotate(signedIn.session, ['admin'], recordingContext())
    expect((await readBack(bench, signedIn.cookie)).session.roles).toEqual(['reader'])
  })

  it('seals under the first key of the ring after the ring changed', async () => {
    const clock = handClock()
    const old = sessionBench({ keys: ringOf('k1') }, clock)
    const renewed = sessionBench({ keys: ringOf('k2', 'k1') }, clock)
    const { session } = await old.signIn()
    const rotated = await renewed.sessions.rotate(session, session.roles, recordingContext())
    const onlyNew = sessionBench({ keys: ringOf('k2') }, clock)
    expect((await onlyNew.sessions.read(carrying(cookiePair(rotated.cookies[0])), recordingContext())).state).toBe('valid')
  })

  it.each([
    ['a role with a space', ['Domain Users']],
    ['sixty-five roles', manyRoles(65)],
    ['roles that are no array', 'admin'],
  ])('rejects with 500 principal-invalid for %s, and reports it', async (_label, roles) => {
    const bench = sessionBench()
    const context = recordingContext()
    const { session } = await bench.signIn()
    const outcome = await failure(bench.sessions.rotate(session, roles as string[], context))
    expect([outcome, context.reports.map(([code]) => code)]).toEqual([{ status: 500, code: 'principal-invalid' }, ['principal-invalid']])
  })

  it('rejects with 500 session-too-large for roles that do not fit a cookie', async () => {
    const bench = sessionBench()
    const { session } = await bench.signIn()
    expect(await failure(bench.sessions.rotate(session, manyRoles(60), recordingContext()))).toEqual({
      status: 500,
      code: 'session-too-large',
    })
  })
})

describe('clear', () => {
  it.each([
    [{}, '__Host-session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax'],
    [{ sameSite: 'strict' }, '__Host-session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict'],
    [{ insecure: true, name: 'sid' }, 'sid=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax'],
  ] as [SessionBenchOptions, string][])('gives the line that clears the cookie of %j', (options, line) => {
    expect(sessionBench(options).sessions.clear()).toEqual([line])
  })

  it('gives a frozen list', () => {
    expect(Object.isFrozen(sessionBench().sessions.clear())).toBe(true)
  })
})
