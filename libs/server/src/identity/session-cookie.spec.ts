import type { RecordingContext } from './__test-utils__/requests'
import type { SessionBench, SessionBenchOptions } from './__test-utils__/sessions'
import type { AnyStep } from './__test-utils__/steps'
import type { RolesRefresh, SessionCookieOptions } from './session-cookie'
import type { Authenticator, IdentifiedReading, Session, Sessions } from './types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { httpError } from '../service/http-error'
import { recordingContext } from './__test-utils__/requests'
import { ringOf } from './__test-utils__/rings'
import { carrying, cookiePair, sessionBench, WHO } from './__test-utils__/sessions'
import { drive } from './__test-utils__/steps'
import { requireIdentity } from './identity-step'
import { sessionCookie } from './session-cookie'

/** What one read of the authenticator left behind. */
interface Seen {
  /** The reading, or the status and code the read rejected with. */
  readonly reading: unknown
  /** What the read annotated. */
  readonly annotations: RecordingContext['annotations']
  /** The codes the read reported. */
  readonly reported: string[]
}

const CLEARED = ['__Host-session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax']
const HOUR = 3600000
const DUE = 300000

/**
 * Reads a cookie header with the authenticator of a bench and gathers what a spec asserts on.
 *
 * @param authenticator - The authenticator under test.
 * @param cookie - The text of the `cookie` header; no header when omitted.
 * @param context - The context to read with; a fresh one when omitted.
 * @returns The reading or the rejection, the annotations and the codes reported.
 */
const seen = async (authenticator: Authenticator, cookie?: string, context: RecordingContext = recordingContext()): Promise<Seen> => {
  const reading = await Promise.resolve(authenticator.read(carrying(cookie), context)).catch((error: { status: number; code: string }) => ({
    status: error.status,
    code: error.code,
  }))
  return { reading, annotations: context.annotations, reported: context.reports.map(([code]) => code) }
}

/**
 * Builds sessions, signs a caller in, lets time pass and builds the authenticator.
 *
 * @param refresh - What a due rotation does.
 * @param after - How long after sign-in the cookie is presented, in milliseconds; none when omitted.
 * @param options - Options of the sessions.
 * @returns The bench, the authenticator, and the session with the header that carries it.
 */
const signedIn = async (
  refresh: SessionCookieOptions['refresh'] = 'keep',
  after = 0,
  options: SessionBenchOptions = {}
): Promise<{ bench: SessionBench; authenticator: Authenticator; session: Session; cookie: string }> => {
  const bench = sessionBench(options)
  const { session, cookie } = await bench.signIn()
  bench.clock.shift(after)
  return { bench, authenticator: sessionCookie(bench.sessions, { refresh }), session, cookie }
}

/**
 * Builds a list of roles too long for a cookie, each within the bounds of a role.
 *
 * @returns Sixty roles of 64 characters.
 */
const tooManyRoles = (): string[] => Array.from({ length: 60 }, (_, index) => `${index}`.padEnd(64, 'r'))

describe('sessionCookie, its options', () => {
  /**
   * Builds the authenticator from arguments no compiler has seen and gives back the lines of the error it threw.
   *
   * @param sessions - What a caller without types hands in as the sessions.
   * @param options - What it hands in as the options.
   * @returns The problem lines, without their indent, or `null` when the authenticator was built.
   */
  const problems = (sessions: unknown, options: unknown): string[] | null => {
    try {
      sessionCookie(sessions as Sessions, options as SessionCookieOptions)
      return null
    } catch (error) {
      return (error as Error).message
        .split(/\r?\n/)
        .slice(1)
        .map((line) => line.slice(4))
    }
  }
  const { sessions } = sessionBench()

  it('builds a frozen ambient authenticator named session that does not read Authorization', () => {
    const built = sessionCookie(sessions, { refresh: 'keep' })
    expect([Object.isFrozen(built), built.name, built.ambient, built.authorization]).toEqual([true, 'session', true, false])
  })

  it('throws a TypeError whose first line names the function', () => {
    expect(() => sessionCookie(sessions, {} as SessionCookieOptions)).toThrow(
      new TypeError('Invalid sessionCookie options:\n  - "refresh" must be "keep" or a function.')
    )
  })

  it.each([[undefined], ['drop'], [true], [null]])('refuses a refresh of %s', (refresh) => {
    expect(problems(sessions, { refresh })).toEqual(['"refresh" must be "keep" or a function.'])
  })

  it('accepts a function as the refresh', () => {
    expect(problems(sessions, { refresh: () => null })).toBeNull()
  })

  it('refuses an option it does not know, such as the refresh under a mistyped name', () => {
    expect(problems(sessions, { refresh: 'keep', Refresh: () => null })).toEqual(['"Refresh" is not an option.'])
  })

  it.each([[undefined], [null], ['keep']])('refuses options that are %s', (options) => {
    expect(problems(sessions, options)).toEqual(['"options" must be an object.'])
  })

  it.each([['read'], ['issue'], ['rotate'], ['clear'], ['revoke']])('refuses sessions without %s', (name) => {
    expect(problems({ ...sessions, [name]: undefined }, { refresh: 'keep' })).toEqual([`"sessions.${name}" must be a function.`])
  })

  it.each([[undefined], [''], [7]])('refuses sessions whose cookie name is %s', (cookieName) => {
    expect(problems({ ...sessions, cookieName }, { refresh: 'keep' })).toEqual(['"sessions.cookieName" must be a cookie name.'])
  })

  it.each([[undefined], [null], ['sessions']])('lists every member of sessions that are %s, then the options', (given) => {
    expect(problems(given, undefined)).toEqual([
      '"sessions.cookieName" must be a cookie name.',
      '"sessions.read" must be a function.',
      '"sessions.issue" must be a function.',
      '"sessions.rotate" must be a function.',
      '"sessions.clear" must be a function.',
      '"sessions.revoke" must be a function.',
      '"options" must be an object.',
    ])
  })
})

describe('sessionCookie, what it claims', () => {
  it.each([
    ['the cookie alone', '__Host-session=AQEC', true],
    ['the cookie among others', 'theme=dark; __Host-session=AQEC', true],
    ['the cookie twice', '__Host-session=AQEC; __Host-session=AQED', true],
    ['the cookie with a value that is no sealed value', '__Host-session=not+base64url', true],
    ['the cookie with an empty value', '__Host-session=', true],
    ['a cookie of another name', 'session=AQEC; __Host-session-hint=1', false],
    ['no cookie header', undefined, false],
  ])('for %s, answers %s', (_label, cookie, claims) => {
    expect(sessionCookie(sessionBench().sessions, { refresh: 'keep' }).claims(carrying(cookie))).toBe(claims)
  })

  it('claims the cookie without its prefix when the sessions are insecure', () => {
    expect(sessionCookie(sessionBench({ insecure: true }).sessions, { refresh: 'keep' }).claims(carrying('session=AQEC'))).toBe(true)
  })
})

describe('sessionCookie, a cookie that is no session', () => {
  it('answers absent without a cookie and annotates nothing for a request without the cookie', async () => {
    const { authenticator } = await signedIn()
    expect(await seen(authenticator)).toEqual({ reading: { outcome: 'absent' }, annotations: [], reported: [] })
  })

  it('answers absent without any cookie for a key the ring lacks, and annotates unknown-key', async () => {
    const { cookie } = await sessionBench({ keys: ringOf('k2') }).signIn()
    expect(await seen(sessionCookie(sessionBench().sessions, { refresh: 'keep' }), cookie)).toEqual({
      reading: { outcome: 'absent' },
      annotations: [['session', 'unknown-key']],
      reported: [],
    })
  })

  it('sends no clearing line for an unknown key even when the sessions it was handed return one', async () => {
    const own: Sessions = { ...sessionBench().sessions, read: async () => ({ state: 'invalid', reason: 'unknown-key', cookies: CLEARED }) }
    expect((await seen(sessionCookie(own, { refresh: 'keep' }), '__Host-session=AQEC')).reading).toEqual({ outcome: 'absent' })
  })

  it('answers absent with the clearing line for an expired session, and annotates expired', async () => {
    const { authenticator, cookie } = await signedIn('keep', HOUR)
    expect(await seen(authenticator, cookie)).toEqual({
      reading: { outcome: 'absent', cookies: CLEARED },
      annotations: [['session', 'expired']],
      reported: [],
    })
  })

  it.each([
    ['two cookies of the name', '__Host-session=AQEC; __Host-session=AQEC'],
    ['a value that is no sealed value', '__Host-session=AQEC'],
    ['a value outside the alphabet', '__Host-session=AQE+'],
  ])('answers absent with the clearing line for %s, and annotates invalid', async (_label, cookie) => {
    const { authenticator } = await signedIn()
    expect(await seen(authenticator, cookie)).toEqual({
      reading: { outcome: 'absent', cookies: CLEARED },
      annotations: [['session', 'invalid']],
      reported: [],
    })
  })

  it('answers absent with the clearing line for a cookie that does not open, and annotates invalid', async () => {
    const { authenticator, cookie } = await signedIn()
    const moved = (await sessionBench({ name: 'other' }).signIn()).cookie.replace('__Host-other=', '__Host-session=')
    expect([moved === cookie, await seen(authenticator, moved)]).toEqual([
      false,
      { reading: { outcome: 'absent', cookies: CLEARED }, annotations: [['session', 'invalid']], reported: [] },
    ])
  })

  it('refuses a revoked session with 401 session-revoked and the clearing line, and annotates revoked', async () => {
    const { bench, authenticator, cookie, session } = await signedIn('keep', 0, { store: true })
    await bench.sessions.revoke({ id: session.id }, recordingContext())
    expect(await seen(authenticator, cookie)).toEqual({
      reading: { outcome: 'refused', status: 401, code: 'session-revoked', cookies: CLEARED },
      annotations: [['session', 'revoked']],
      reported: [],
    })
  })
})

describe('sessionCookie, a valid session', () => {
  it('identifies the caller of a session that is not due, with a session credential named by its id, and annotates nothing', async () => {
    const { authenticator, cookie, session } = await signedIn()
    expect(await seen(authenticator, cookie)).toEqual({
      reading: {
        outcome: 'identified',
        principal: { ...WHO, credential: { kind: 'session', id: session.id, scopes: null, via: null } },
      },
      annotations: [],
      reported: [],
    })
  })

  it('does not look roles up for a session that is not due', async () => {
    let lookups = 0
    const { authenticator, cookie } = await signedIn(() => ((lookups += 1), ['admin']), DUE - 1)
    await seen(authenticator, cookie)
    expect(lookups).toBe(0)
  })

  it('rotates a due session with the roles it holds when refresh is keep, and annotates rotated', async () => {
    const { authenticator, cookie } = await signedIn('keep', DUE)
    const { reading, annotations } = await seen(authenticator, cookie)
    expect([(reading as IdentifiedReading).principal.roles, (reading as IdentifiedReading).cookies, annotations]).toEqual([
      ['reader'],
      [expect.stringMatching(/^__Host-session=[A-Za-z0-9_-]+; Path=\/; Max-Age=3600; HttpOnly; Secure; SameSite=Lax$/)],
      [['session', 'rotated']],
    ])
  })

  it('writes a cookie that holds the same session id and is no longer due', async () => {
    const { bench, authenticator, cookie, session } = await signedIn('keep', DUE)
    const { reading } = await seen(authenticator, cookie)
    const next = cookiePair(((reading as IdentifiedReading).cookies ?? [])[0])
    expect(await bench.sessions.read(carrying(next), recordingContext())).toMatchObject({
      state: 'valid',
      due: false,
      session: { id: session.id },
    })
  })

  it('rotates a fresh session that was sealed under a key that is no longer the first', async () => {
    const clock = handClock()
    const { cookie } = await sessionBench({ keys: ringOf('k1') }, clock).signIn()
    const authenticator = sessionCookie(sessionBench({ keys: ringOf('k2', 'k1') }, clock).sessions, { refresh: 'keep' })
    expect((await seen(authenticator, cookie)).annotations).toEqual([['session', 'rotated']])
  })

  it('hands the session and the context to the refresh of a due session', async () => {
    const calls: unknown[][] = []
    const refresh: RolesRefresh = (...given) => (calls.push(given), ['admin'])
    const { authenticator, cookie, session } = await signedIn(refresh, DUE)
    const context = recordingContext()
    await seen(authenticator, cookie, context)
    expect(calls).toEqual([[session, context]])
  })

  it('identifies the caller with the roles the refresh returned', async () => {
    const { authenticator, cookie } = await signedIn(async () => ['admin', 'auditor'], DUE)
    expect(((await seen(authenticator, cookie)).reading as IdentifiedReading).principal.roles).toEqual(['admin', 'auditor'])
  })

  it('seals those roles into the rotated cookie', async () => {
    const { bench, authenticator, cookie } = await signedIn(() => ['admin'], DUE)
    const next = cookiePair((((await seen(authenticator, cookie)).reading as IdentifiedReading).cookies ?? [])[0])
    expect(await bench.sessions.read(carrying(next), recordingContext())).toMatchObject({ session: { roles: ['admin'] } })
  })

  it('ends the session with 401 session-ended and the clearing line when the refresh returns null, and annotates ended', async () => {
    const { authenticator, cookie } = await signedIn(() => null, DUE)
    expect(await seen(authenticator, cookie)).toEqual({
      reading: { outcome: 'refused', status: 401, code: 'session-ended', cookies: CLEARED },
      annotations: [['session', 'ended']],
      reported: [],
    })
  })
})

describe('sessionCookie, a rotation that fails', () => {
  it('answers absent with the clearing line when the absolute lifetime passes while the roles are looked up, and annotates expired', async () => {
    const bench = sessionBench({ idleMs: HOUR, absoluteMs: HOUR })
    const { cookie } = await bench.signIn()
    bench.clock.shift(HOUR - 1)
    // note: the session is valid and due when it is read, one millisecond before its end, and the lookup takes that millisecond
    const slow: RolesRefresh = () => (bench.clock.shift(1), ['reader'])
    expect(await seen(sessionCookie(bench.sessions, { refresh: slow }), cookie)).toEqual({
      reading: { outcome: 'absent', cookies: CLEARED },
      annotations: [['session', 'expired']],
      reported: [],
    })
  })

  it('ends the session when the rotated cookie would not fit: 401 session-ended, the clearing line, and a report', async () => {
    const { authenticator, cookie } = await signedIn(tooManyRoles, DUE)
    expect(await seen(authenticator, cookie)).toEqual({
      reading: { outcome: 'refused', status: 401, code: 'session-ended', cookies: CLEARED },
      annotations: [['session', 'ended']],
      reported: ['session-too-large'],
    })
  })

  it('reports the rotation that did not fit with the failure itself', async () => {
    const { authenticator, cookie } = await signedIn(tooManyRoles, DUE)
    const context = recordingContext()
    await seen(authenticator, cookie, context)
    expect(context.reports).toEqual([['session-too-large', expect.objectContaining({ status: 500, code: 'session-too-large' })]])
  })

  it('finds no credential on the next request, which no longer carries the cookie', async () => {
    const { authenticator, cookie } = await signedIn(tooManyRoles, DUE)
    await seen(authenticator, cookie)
    expect([authenticator.claims(carrying()), (await seen(authenticator)).reading]).toEqual([false, { outcome: 'absent' }])
  })

  it('passes any other rejection of rotate through, a 503 as a 503', async () => {
    const { bench, cookie } = await signedIn('keep', DUE)
    const own: Sessions = { ...bench.sessions, rotate: () => Promise.reject(httpError(503, 'identity-unavailable')) }
    expect(await seen(sessionCookie(own, { refresh: 'keep' }), cookie)).toEqual({
      reading: { status: 503, code: 'identity-unavailable' },
      annotations: [],
      reported: [],
    })
  })

  it('passes a rejection of rotate that is no failure of the kernel through unchanged', async () => {
    const { bench, cookie } = await signedIn('keep', DUE)
    const broken = new Error('broken')
    const own: Sessions = { ...bench.sessions, rotate: () => Promise.reject(broken) }
    const thrown = await Promise.resolve(sessionCookie(own, { refresh: 'keep' }).read(carrying(cookie), recordingContext())).catch(
      (error: unknown) => error
    )
    expect(thrown).toBe(broken)
  })
})

describe('sessionCookie, a refresh or a store that fails', () => {
  it('turns a refresh that throws into 503 identity-unavailable and reports session-refresh-failed', async () => {
    const { authenticator, cookie } = await signedIn(() => Promise.reject(new Error('directory down')), DUE)
    expect(await seen(authenticator, cookie)).toEqual({
      reading: { status: 503, code: 'identity-unavailable' },
      annotations: [],
      reported: ['session-refresh-failed'],
    })
  })

  it('passes a failure of the kernel that the refresh throws through, unreported', async () => {
    const refresh: RolesRefresh = () => {
      throw httpError(503, 'directory-busy')
    }
    const { authenticator, cookie } = await signedIn(refresh, DUE)
    expect(await seen(authenticator, cookie)).toEqual({ reading: { status: 503, code: 'directory-busy' }, annotations: [], reported: [] })
  })

  it.each([
    ['a role with a space', ['Domain Users']],
    ['sixty-five roles', Array.from({ length: 65 }, (_, index) => `role-${index}`)],
    ['a text', 'admin'],
    ['nothing', undefined],
  ])('turns a refresh that returns %s into 500 lookup-invalid, reported', async (_label, roles) => {
    const { authenticator, cookie } = await signedIn((() => roles) as RolesRefresh, DUE)
    expect(await seen(authenticator, cookie)).toEqual({
      reading: { status: 500, code: 'lookup-invalid' },
      annotations: [],
      reported: ['lookup-invalid'],
    })
  })

  it('rejects with 503 when the store cannot be asked about the session, with no reading and so no cookie', async () => {
    const { bench, authenticator, cookie } = await signedIn('keep', 0, { store: true })
    bench.store.fail()
    expect(await seen(authenticator, cookie)).toEqual({
      reading: { status: 503, code: 'identity-unavailable' },
      annotations: [],
      reported: ['identity-store-failed'],
    })
  })
})

describe('sessionCookie behind an identity step, on the clock', () => {
  /**
   * Sends one request of a browser through a step that requires the session.
   *
   * @param bench - The sessions behind the step.
   * @param cookie - The `cookie` header the browser sends.
   * @param context - The context to run with; a fresh one when omitted.
   * @returns The status, the `Set-Cookie` lines, and the cookie the browser holds afterwards.
   */
  const visit = async (
    bench: SessionBench,
    cookie: string,
    context?: RecordingContext
  ): Promise<[status: number, lines: readonly string[], cookie: string]> => {
    const step = requireIdentity([sessionCookie(bench.sessions, { refresh: 'keep' })], { challenge: null }).step as AnyStep
    const { response } = await drive([step], carrying(cookie), undefined, context)
    const lines = response.cookies ?? []
    return [response.status, lines, lines.length === 0 ? cookie : cookiePair(lines[0])]
  }

  it('keeps a session in use alive past its first idle lifetime, by rotation', async () => {
    const bench = sessionBench()
    let { cookie } = await bench.signIn()
    const statuses: number[] = []
    for (let visits = 0; visits < 9; visits += 1) {
      bench.clock.shift(20 * 60000)
      const [status, , next] = await visit(bench, cookie)
      statuses.push(status)
      cookie = next
    }
    expect(statuses).toEqual(Array.from({ length: 9 }, () => 200))
  })

  it('lets a session die of idleness: an hour without a request ends it, with the clearing line', async () => {
    const bench = sessionBench()
    const { cookie } = await bench.signIn()
    bench.clock.shift(HOUR)
    expect((await visit(bench, cookie)).slice(0, 2)).toEqual([401, CLEARED])
  })

  it('ends a session at its absolute lifetime however often it was used', async () => {
    const bench = sessionBench()
    let { cookie } = await bench.signIn()
    for (let visits = 0; visits < 23; visits += 1) {
      bench.clock.shift(HOUR / 2)
      cookie = (await visit(bench, cookie))[2]
    }
    const before = (await visit(bench, cookie))[0]
    bench.clock.shift(HOUR / 2)
    expect([before, (await visit(bench, cookie)).slice(0, 2)]).toEqual([200, [401, CLEARED]])
  })

  it('answers 503 and keeps the cookie when the store is down, reporting identity-store-failed through the context', async () => {
    const bench = sessionBench({ store: true })
    const { cookie } = await bench.signIn()
    const down = new Error('connection refused')
    bench.store.fail(down)
    const context = recordingContext()
    expect([await visit(bench, cookie, context), context.reports, context.annotations]).toEqual([
      [503, [], cookie],
      [['identity-store-failed', down]],
      [['failure', 'identity-unavailable']],
    ])
  })
})
