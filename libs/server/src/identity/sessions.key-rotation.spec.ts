import type { HandClock } from '../service/__test-utils__/hand-clock'
import type { SessionBench } from './__test-utils__/sessions'
import type { AnyStep } from './__test-utils__/steps'
import type { SessionReading } from './types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { recordingContext } from './__test-utils__/requests'
import { ringOf } from './__test-utils__/rings'
import { carrying, cookiePair, sessionBench } from './__test-utils__/sessions'
import { drive } from './__test-utils__/steps'
import { optionalIdentity, requireIdentity } from './identity-step'
import { sessionCookie } from './session-cookie'

/** One request of a browser to one replica, and what came of it. */
interface Hop {
  /** The status the replica answered with. */
  readonly status: number
  /** The `Set-Cookie` lines of the answer. */
  readonly lines: readonly string[]
  /** The `cookie` header the browser sends next: the cookie the answer set, or the one it sent. */
  readonly cookie: string
}

// note: The rings of two replicas at each moment of a key rotation in three deploys, a deploy replacing one replica at a time.
const STAGES: readonly (readonly [moment: string, first: readonly string[], second: readonly string[]])[] = [
  ['before the rotation', ['k1'], ['k1']],
  ['during the first deploy, which adds the new key anywhere but first', ['k1', 'k2'], ['k1']],
  ['after the first deploy', ['k1', 'k2'], ['k1', 'k2']],
  ['during the second deploy, which moves the new key first', ['k2', 'k1'], ['k1', 'k2']],
  ['after the second deploy', ['k2', 'k1'], ['k2', 'k1']],
  ['during the third deploy, which removes the old key', ['k2'], ['k2', 'k1']],
  ['after the third deploy', ['k2'], ['k2']],
]

/**
 * Builds one replica of the service: sessions on a ring, on the clock all replicas share.
 *
 * @param clock - The shared clock.
 * @param ids - The key ids of the replica's ring, current first.
 * @returns The replica's sessions.
 */
const replica = (clock: HandClock, ids: readonly string[]): SessionBench => sessionBench({ keys: ringOf(...ids) }, clock)

/**
 * Has each of two replicas seal cookies, by issuing and by rotating, and the other read them.
 *
 * @param first - The ring of one replica.
 * @param second - The ring of the other.
 * @returns The four readings: an issued and a rotated cookie of each replica, read by the other.
 */
const exchanged = async (first: readonly string[], second: readonly string[]): Promise<SessionReading[]> => {
  const clock = handClock()
  const [one, two] = [replica(clock, first), replica(clock, second)]
  const [fromOne, fromTwo] = [await one.signIn(), await two.signIn()]
  const context = recordingContext()
  const rotatedByOne = await one.sessions.rotate(fromTwo.session, ['admin'], context)
  const rotatedByTwo = await two.sessions.rotate(fromOne.session, ['admin'], context)
  return Promise.all([
    two.sessions.read(carrying(fromOne.cookie), context),
    one.sessions.read(carrying(fromTwo.cookie), context),
    two.sessions.read(carrying(cookiePair(rotatedByOne.cookies[0])), context),
    one.sessions.read(carrying(cookiePair(rotatedByTwo.cookies[0])), context),
  ])
}

/**
 * Sends the browser's next request to one replica, through an identity step that requires the session and rotates it when due.
 *
 * @param bench - The replica.
 * @param cookie - The `cookie` header the browser sends.
 * @returns The answer, and the cookie the browser holds after it.
 */
const hop = async (bench: SessionBench, cookie: string): Promise<Hop> => {
  const step = requireIdentity([sessionCookie(bench.sessions, { refresh: 'keep' })], { challenge: null }).step as AnyStep
  const { response } = await drive([step], carrying(cookie))
  const lines = response.cookies ?? []
  return { status: response.status, lines, cookie: lines.length === 0 ? cookie : cookiePair(lines[0]) }
}

/**
 * Carries one browser's session through every stage of the rotation, four requests a stage, alternating between the two replicas, a minute apart.
 *
 * @returns Every hop, in order.
 */
const walked = async (): Promise<Hop[]> => {
  const clock = handClock()
  const hops: Hop[] = []
  let { cookie } = await replica(clock, ['k1']).signIn()
  for (const [, first, second] of STAGES) {
    const pair = [replica(clock, first), replica(clock, second)] as const
    for (const turn of [0, 1, 0, 1] as const) {
      clock.shift(60000)
      const made = await hop(pair[turn], cookie)
      hops.push(made)
      cookie = made.cookie
    }
  }
  return hops
}

/**
 * Reads the id of the key a cookie was sealed under, from the bytes of its value.
 *
 * @param cookie - A `cookie` header that holds one session cookie.
 * @returns The id written in the header of the sealed value.
 */
const keyIdOf = (cookie: string): string => {
  const bytes = Buffer.from(cookie.slice(cookie.indexOf('=') + 1), 'base64url')
  return bytes.subarray(3, 3 + (bytes[2] as number)).toString('latin1')
}

describe('a key rotation in three deploys, two replicas on two rings', () => {
  it.each(STAGES)('%s, a cookie sealed by either replica is valid on the other', async (_moment, first, second) => {
    expect((await exchanged(first, second)).map((reading) => reading.state)).toEqual(['valid', 'valid', 'valid', 'valid'])
  })

  it.each(STAGES)('%s, neither replica returns a line that clears the cookie of the other', async (_moment, first, second) => {
    expect((await exchanged(first, second)).filter((reading) => 'cookies' in reading)).toEqual([])
  })

  it('answers every request of a browser carried through the whole rotation with 200', async () => {
    expect((await walked()).filter((made) => made.status !== 200)).toEqual([])
  })

  it('never sends that browser a line that clears its session', async () => {
    expect((await walked()).flatMap((made) => made.lines).filter((line) => line.includes('Max-Age=0'))).toEqual([])
  })

  it('leaves that browser with a session under the new key', async () => {
    expect(keyIdOf(((await walked()).at(-1) as Hop).cookie)).toBe('k2')
  })

  it('re-seals the cookie on every hop while the two replicas disagree on which key is first, and signs nobody out', async () => {
    const hops = (await walked()).slice(12, 16)
    expect(hops.map((made) => [made.status, keyIdOf(made.cookie)])).toEqual([
      [200, 'k2'],
      [200, 'k1'],
      [200, 'k2'],
      [200, 'k1'],
    ])
  })
})

describe('a replica that meets a key its ring lacks', () => {
  /**
   * Plays the deploy that skipped the first step: one replica already seals under a key the other has never seen.
   *
   * @returns The shared clock and the cookie the ahead replica re-sealed under the new key.
   */
  const ahead = async (): Promise<[clock: HandClock, cookie: string]> => {
    const clock = handClock()
    const { cookie } = await replica(clock, ['k1']).signIn()
    return [clock, (await hop(replica(clock, ['k2', 'k1']), cookie)).cookie]
  }

  it('treats the cookie as no credential, clears nothing and says so on the event', async () => {
    const [clock, cookie] = await ahead()
    const behind = optionalIdentity([sessionCookie(replica(clock, ['k1']).sessions, { refresh: 'keep' })], { challenge: null })
    const { response, callers, context } = await drive([behind.step as AnyStep], carrying(cookie))
    expect([response.status, response.cookies, callers, context.annotations]).toEqual([
      200,
      undefined,
      [null],
      [['session', 'unknown-key']],
    ])
  })

  it('answers 401 where a caller is required, still without a line that clears the cookie', async () => {
    const [clock, cookie] = await ahead()
    expect(await hop(replica(clock, ['k1']), cookie)).toEqual({ status: 401, lines: [], cookie })
  })

  it('accepts the very same cookie once it holds the key, so a corrected deploy brings every session back', async () => {
    const [clock, cookie] = await ahead()
    await hop(replica(clock, ['k1']), cookie)
    expect((await hop(replica(clock, ['k1', 'k2']), cookie)).status).toBe(200)
  })

  it('clears no session it sees when it was deployed with a mistyped ring', async () => {
    const clock = handClock()
    const { cookie } = await replica(clock, ['k1']).signIn()
    expect((await hop(replica(clock, ['x9']), cookie)).lines).toEqual([])
  })
})
