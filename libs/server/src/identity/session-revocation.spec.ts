import type { HttpError } from '../service/http-error'
import type { RecordingContext } from './__test-utils__/requests'
import type { SessionBench } from './__test-utils__/sessions'
import type { IdentityStore, Session, SessionById, SessionsOfCaller } from './types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { memoryStore } from './__test-utils__/memory-store'
import { recordingContext } from './__test-utils__/requests'
import { carrying, sessionBench, WHO } from './__test-utils__/sessions'
import { createRevocation } from './session-revocation'

const CALLER: SessionsOfCaller = { issuer: WHO.issuer, subject: WHO.subject }
const HOUR = 3600000
const MONTH = 2592000000
const LONGEST = 2592060000
const UNAVAILABLE = { status: 503, code: 'identity-unavailable' }
const SESSION: Session = { id: 'A'.repeat(22), ...WHO, createdAt: 0, rotatedAt: 0, expiresAt: 0, epoch: '' }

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
 * Reads the state a cookie has on a bench.
 *
 * @param bench - The sessions that read.
 * @param cookie - The `cookie` header.
 * @param context - The context to read with; a fresh one when omitted.
 * @returns The state of the reading, or what the read rejected with.
 */
const stateOf = (bench: SessionBench, cookie: string, context: RecordingContext = recordingContext()): Promise<unknown> =>
  bench.sessions.read(carrying(cookie), context).then(
    (reading) => reading.state,
    (error: HttpError) => ({ status: error.status, code: error.code })
  )

/**
 * Revokes on a bench.
 *
 * @param bench - The sessions that revoke.
 * @param target - What to revoke, which no compiler need have seen.
 * @param context - The context to revoke with; a fresh one when omitted.
 * @returns The promise of the revocation.
 */
const revoke = (bench: SessionBench, target: unknown, context: RecordingContext = recordingContext()): Promise<void> =>
  bench.sessions.revoke(target as SessionById, context)

describe('revoke, without a store', () => {
  it.each([[{ id: 'A'.repeat(22) }], [CALLER]])('rejects with a TypeError for the target %j', async (target) => {
    expect(await failure(revoke(sessionBench(), target))).toBe('TypeError')
  })

  it('says why in the message', async () => {
    const error = await revoke(sessionBench(), CALLER).catch((thrown: Error) => thrown)
    expect((error as Error).message).toBe('revoke: sessions built without a store cannot be revoked.')
  })

  it('never calls a session revoked and gives every session an empty epoch', async () => {
    const revocation = createRevocation(null, 'identity', () => new Uint8Array(16))
    const context = recordingContext()
    expect([revocation.revocable, await revocation.isRevoked(SESSION, context), await revocation.epoch(CALLER, context)]).toEqual([
      false,
      false,
      '',
    ])
  })
})

describe('revoke, the target', () => {
  it.each([
    ['all three members', { id: 'A'.repeat(22), ...CALLER }],
    ['no member', {}],
    ['an id of 21 characters', { id: 'A'.repeat(21) }],
    ['an id of 23 characters', { id: 'A'.repeat(23) }],
    ['an id outside the alphabet', { id: `${'A'.repeat(21)}+` }],
    ['an id that is a number', { id: 7 }],
    ['an id beside a member it does not know', { id: 'A'.repeat(22), tenant: 'acme' }],
    ['a subject with a space', { issuer: WHO.issuer, subject: 'u 1' }],
    ['an empty issuer', { issuer: '', subject: 'u-1' }],
    ['an issuer of 256 characters', { issuer: 'i'.repeat(256), subject: 'u-1' }],
    ['a subject left out', { issuer: WHO.issuer }],
    ['a caller with a tenant', { ...CALLER, tenant: 'acme' }],
    ['a text', 'u-1'],
    ['an array', ['A'.repeat(22)]],
    ['null', null],
    ['nothing', undefined],
  ])('rejects with a TypeError for %s, and writes nothing', async (_label, target) => {
    const bench = sessionBench({ store: true })
    expect([await failure(revoke(bench, target)), bench.store.writes]).toEqual(['TypeError', []])
  })

  it('rejects with a TypeError of its own for a target that throws while it is read', async () => {
    const trap = new Proxy(
      {},
      {
        ownKeys: () => {
          throw new Error('trap')
        },
      }
    )
    const error = await revoke(sessionBench({ store: true }), trap).catch((thrown: Error) => thrown)
    expect((error as Error).message).toBe('revoke: the target must be { id } or { issuer, subject }, and nothing else.')
  })
})

describe('revoke, one session by its id', () => {
  it('writes the id under the prefix with the longest lifetime a store entry may have', async () => {
    const bench = sessionBench({ store: true })
    const { session } = await bench.signIn()
    await revoke(bench, { id: session.id })
    expect(bench.store.writes).toEqual([{ key: `identity:sid:${session.id}`, value: '1', ttlMs: LONGEST }])
  })

  it('refuses the session afterwards', async () => {
    const bench = sessionBench({ store: true })
    const { session, cookie } = await bench.signIn()
    await revoke(bench, { id: session.id })
    expect(await stateOf(bench, cookie)).toBe('revoked')
  })

  it('leaves another session of the same caller alone', async () => {
    const bench = sessionBench({ store: true })
    const [first, second] = [await bench.signIn(), await bench.signIn()]
    await revoke(bench, { id: first.session.id })
    expect(await stateOf(bench, second.cookie)).toBe('valid')
  })

  it('refuses a session whose id is in the store in any form', async () => {
    const bench = sessionBench({ store: true })
    const { session, cookie } = await bench.signIn()
    await bench.store.set(`identity:sid:${session.id}`, 'revoked-by-hand', { ttlMs: 60000 })
    expect(await stateOf(bench, cookie)).toBe('revoked')
  })

  it('writes under the prefix it was given', async () => {
    const bench = sessionBench({ store: true, storePrefix: 'reports' })
    const { session } = await bench.signIn()
    await revoke(bench, { id: session.id })
    expect(bench.store.keys()).toEqual([`reports:sid:${session.id}`])
  })
})

describe('revoke, every session of a caller', () => {
  it('writes a fresh marker of 22 characters under a key that holds nothing of the caller as text', async () => {
    const bench = sessionBench({ store: true })
    await revoke(bench, { issuer: 'https://issuer.example', subject: 'jane.doe@example.com' })
    expect(bench.store.writes).toEqual([
      {
        key: expect.stringMatching(/^identity:gen:[A-Za-z0-9_-]{43}$/),
        value: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/),
        ttlMs: LONGEST,
      },
    ])
  })

  it('writes another marker each time', async () => {
    const bench = sessionBench({ store: true })
    await revoke(bench, CALLER)
    await revoke(bench, CALLER)
    const [first, second] = bench.store.writes
    expect([first?.key === second?.key, first?.value === second?.value]).toEqual([true, false])
  })

  it('refuses a session issued before the revocation', async () => {
    const bench = sessionBench({ store: true })
    const { cookie } = await bench.signIn()
    await revoke(bench, CALLER)
    expect(await stateOf(bench, cookie)).toBe('revoked')
  })

  it('gives a session issued after the revocation the marker as its epoch', async () => {
    const bench = sessionBench({ store: true })
    await revoke(bench, CALLER)
    expect((await bench.signIn()).session.epoch).toBe(bench.store.writes[0]?.value)
  })

  it('accepts a session issued after the revocation', async () => {
    const bench = sessionBench({ store: true })
    await revoke(bench, CALLER)
    expect(await stateOf(bench, (await bench.signIn()).cookie)).toBe('valid')
  })

  it('still accepts that session once the entry has expired, because an absent entry refuses nobody', async () => {
    const bench = sessionBench({ store: true, idleMs: MONTH, absoluteMs: MONTH })
    await revoke(bench, CALLER)
    bench.clock.shift(120000)
    const { cookie } = await bench.signIn()
    bench.clock.shift(LONGEST - 120000 + 1)
    expect([bench.store.keys(), await stateOf(bench, cookie)]).toEqual([[], 'valid'])
  })

  it('refuses that session after a second revocation', async () => {
    const bench = sessionBench({ store: true })
    await revoke(bench, CALLER)
    const { cookie } = await bench.signIn()
    await revoke(bench, CALLER)
    expect(await stateOf(bench, cookie)).toBe('revoked')
  })

  it('refuses a session of the same caller in another tenant too', async () => {
    const bench = sessionBench({ store: true })
    const { cookie } = await bench.signIn({ ...WHO, tenant: 'globex' })
    await revoke(bench, CALLER)
    expect(await stateOf(bench, cookie)).toBe('revoked')
  })

  it.each([
    ['another subject of the issuer', { ...WHO, subject: 'u-2' }],
    ['the same subject of another issuer', { ...WHO, issuer: 'https://other.example' }],
  ])('leaves a session of %s alone', async (_label, who) => {
    const bench = sessionBench({ store: true })
    const { cookie } = await bench.signIn(who)
    await revoke(bench, CALLER)
    expect(await stateOf(bench, cookie)).toBe('valid')
  })

  it('keeps a session revoked across its rotation, since a rotation keeps the epoch', async () => {
    const bench = sessionBench({ store: true })
    const { session } = await bench.signIn()
    await revoke(bench, CALLER)
    const rotated = await bench.sessions.rotate(session, session.roles, recordingContext())
    expect(await stateOf(bench, (rotated.cookies[0] as string).split(';', 1)[0] as string)).toBe('revoked')
  })
})

describe('revocation across two instances that share one store', () => {
  /**
   * Builds two replicas on one store, each with a clock of its own, the second half an hour behind the first.
   *
   * @param first - Options of the first replica.
   * @param second - Options of the second replica.
   * @returns Both replicas.
   */
  const pair = (
    first: Parameters<typeof sessionBench>[0] = {},
    second: Parameters<typeof sessionBench>[0] = {}
  ): [SessionBench, SessionBench] => {
    const one = sessionBench({ ...first, store: true })
    const behind = handClock()
    behind.shift(-HOUR / 2)
    return [one, sessionBench({ ...second, store: true }, behind, one.store)]
  }

  it('refuses on one instance a session the other revoked by its id', async () => {
    const [one, two] = pair()
    const { session, cookie } = await one.signIn()
    await revoke(two, { id: session.id })
    expect(await stateOf(one, cookie)).toBe('revoked')
  })

  it('refuses on one instance every session of a caller the other revoked', async () => {
    const [one, two] = pair()
    const { cookie } = await two.signIn()
    await revoke(one, CALLER)
    expect(await stateOf(two, cookie)).toBe('revoked')
  })

  it('compares no clock: a session issued after the revocation by an instance whose clock is behind it passes on both', async () => {
    const [one, two] = pair()
    await revoke(one, CALLER)
    const { cookie, session } = await two.signIn()
    expect([session.createdAt < one.clock.now(), await stateOf(one, cookie), await stateOf(two, cookie)]).toEqual([true, 'valid', 'valid'])
  })

  it('compares no clock: a session issued before the revocation by an instance whose clock is ahead of it is refused on both', async () => {
    const [one, two] = pair()
    const { cookie, session } = await one.signIn()
    await revoke(two, CALLER)
    expect([session.createdAt > two.clock.now(), await stateOf(one, cookie), await stateOf(two, cookie)]).toEqual([
      true,
      'revoked',
      'revoked',
    ])
  })

  it.each([
    ['one session', true],
    ['a caller', false],
  ])('writes the entry that revokes %s with 2592060000 from an instance whose absolute lifetime is one hour', async (_label, byId) => {
    const [one] = pair({ idleMs: HOUR, absoluteMs: HOUR })
    const { session } = await one.signIn()
    await revoke(one, byId ? { id: session.id } : CALLER)
    expect(one.store.writes.map((write) => write.ttlMs)).toEqual([LONGEST])
  })

  it('still refuses, two hours later, a twelve-hour session that an instance configured with one hour revoked', async () => {
    const short = sessionBench({ idleMs: HOUR, absoluteMs: HOUR, store: true })
    const long = sessionBench({ idleMs: 12 * HOUR, absoluteMs: 12 * HOUR, store: true }, short.clock, short.store)
    const { cookie } = await long.signIn()
    await revoke(short, CALLER)
    short.clock.shift(2 * HOUR)
    expect(await stateOf(long, cookie)).toBe('revoked')
  })
})

describe('a store that cannot be reached', () => {
  /**
   * Builds revocable sessions with one session issued, then takes the store down.
   *
   * @returns The bench, the cookie of the session, the error the store rejects with and a context.
   */
  const outage = async (): Promise<[SessionBench, string, Error, RecordingContext]> => {
    const bench = sessionBench({ store: true })
    const { cookie } = await bench.signIn()
    const down = new Error('connection refused')
    bench.store.fail(down)
    return [bench, cookie, down, recordingContext()]
  }

  it('makes read reject with 503 identity-unavailable: a session is never accepted because the store could not be asked', async () => {
    const [bench, cookie, , context] = await outage()
    expect(await stateOf(bench, cookie, context)).toEqual(UNAVAILABLE)
  })

  it('makes read report identity-store-failed through the context, with the error of the store', async () => {
    const [bench, cookie, down, context] = await outage()
    await stateOf(bench, cookie, context)
    expect(context.reports).toEqual([['identity-store-failed', down]])
  })

  it('makes issue reject with 503 and report the same way', async () => {
    const [bench, , down, context] = await outage()
    expect([await failure(bench.sessions.issue(WHO, context)), context.reports]).toEqual([UNAVAILABLE, [['identity-store-failed', down]]])
  })

  it.each([[{ id: 'A'.repeat(22) }], [CALLER]])('makes revoke of %j reject with 503 and report the same way', async (target) => {
    const [bench, , down, context] = await outage()
    expect([await failure(revoke(bench, target, context)), context.reports]).toEqual([UNAVAILABLE, [['identity-store-failed', down]]])
  })

  it('accepts the session again once the store is back', async () => {
    const [bench, cookie] = await outage()
    bench.store.heal()
    expect(await stateOf(bench, cookie)).toBe('valid')
  })

  it('treats a store that throws at once as it treats one that rejects', async () => {
    const down = new Error('not connected')
    const store = {
      get: () => {
        throw down
      },
    } as unknown as IdentityStore
    const context = recordingContext()
    const revocation = createRevocation(store, 'identity', () => new Uint8Array(16))
    expect([await failure(revocation.isRevoked(SESSION, context)), context.reports]).toEqual([
      UNAVAILABLE,
      [['identity-store-failed', down]],
    ])
  })
})

describe('read and the store', () => {
  it('asks for the entry of the session and for the marker of its caller, and for nothing else', async () => {
    const asked: string[] = []
    const inner = memoryStore(handClock())
    const store: IdentityStore = { ...inner, get: (key) => (asked.push(key), inner.get(key)) }
    await createRevocation(store, 'identity', () => new Uint8Array(16)).isRevoked(SESSION, recordingContext())
    expect(asked).toEqual([`identity:sid:${SESSION.id}`, expect.stringMatching(/^identity:gen:[A-Za-z0-9_-]{43}$/)])
  })

  it('asks for both at once, without waiting for the first answer', async () => {
    let waiting = 0
    let most = 0
    const store = {
      get: async () => {
        waiting += 1
        most = Math.max(most, waiting)
        await Promise.resolve()
        waiting -= 1
        return null
      },
    } as unknown as IdentityStore
    await createRevocation(store, 'identity', () => new Uint8Array(16)).isRevoked(SESSION, recordingContext())
    expect(most).toBe(2)
  })

  it('refuses a session when the store answers with anything but null for its id', async () => {
    const store = { get: async (key: string) => (key.includes(':sid:') ? undefined : null) } as unknown as IdentityStore
    expect(await createRevocation(store, 'identity', () => new Uint8Array(16)).isRevoked(SESSION, recordingContext())).toBe(true)
  })

  it('draws the marker of a caller from the injected source of random bytes', async () => {
    const store = memoryStore(handClock())
    await createRevocation(store, 'identity', (length) => new Uint8Array(length).fill(255)).revoke(CALLER, recordingContext())
    expect(store.writes.map((write) => write.value)).toEqual(['_'.repeat(21) + 'w'])
  })
})
