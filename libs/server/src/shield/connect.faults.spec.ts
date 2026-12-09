import type { HandClock } from '../service/__test-utils__/hand-clock'
import type { ServiceEvent } from '../service/events'
import type { Answering, CentralStandIn } from './__test-utils__/central-stand-in'
import type { ShieldCall, ShieldConnectionOptions } from './connect'
import type { Shield } from './shield'
import { describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { answer, centralStandIn, listAnswer } from './__test-utils__/central-stand-in'
import { connectShield } from './connect'

const ORIGIN = 'http://shield.railway.internal:8080'
const KEY = 'k'.repeat(32)
const HEAD = 'Invalid connectShield options:'
const EXCLUDED = { range: '198.51.100.1/32', since: 0, until: null, reasons: [] }

/** A connection a spec drives, with what it reaches. */
interface Connected {
  /** The shield. */
  readonly shield: Shield
  /** The central shield it calls. */
  readonly central: CentralStandIn
  /** The clock it runs on. */
  readonly clock: HandClock
  /** What it reported. */
  readonly events: ServiceEvent[]
}

/**
 * Connects a shield to a stand-in central, with the first answers scripted before the first call.
 *
 * @param answers - The answers of the first calls.
 * @param sink - Whether the connection is given a report sink.
 * @returns The connection.
 */
async function connect(answers: Answering[] = [], sink = true): Promise<Connected> {
  const central = centralStandIn()
  answers.forEach((answering) => central.next(answering))
  const clock = handClock()
  const events: ServiceEvent[] = []
  const shield = connectShield(
    { origin: ORIGIN, key: KEY, service: 'statistics' },
    { fetch: central.fetch, clock, ...(sink ? { report: (event: ServiceEvent) => events.push(event) } : {}) }
  )
  await flushPromises()
  return { shield, central, clock, events }
}

/**
 * Builds the failure event a connection reports.
 *
 * @param code - The failure code the connection names, `shield-refused` and the like.
 * @param name - The error's name.
 * @param cause - The cause, when there is one.
 * @returns The event.
 */
function failure(code: string, name: string, cause?: string): ServiceEvent {
  return { type: 'failure', code, name, method: null, route: null, path: null, ...(cause === undefined ? {} : { cause }) }
}

const refused: Answering = async () => answer(503)
const unreachable: Answering = async () => {
  throw new TypeError('fetch failed')
}

describe('connectShield options', () => {
  it.each([
    ['an origin that is no text', { origin: 7 }, '"origin" must be an http or https URL with no path, query or trailing slash.'],
    ['an origin that is no URL', { origin: 'shield' }, '"origin" must be an http or https URL with no path, query or trailing slash.'],
    [
      'an origin of another scheme',
      { origin: 'ftp://shield.example' },
      '"origin" must be an http or https URL with no path, query or trailing slash.',
    ],
    [
      'an origin with a path',
      { origin: 'http://shield.example/v1' },
      '"origin" must be an http or https URL with no path, query or trailing slash.',
    ],
    [
      'an origin with a trailing slash',
      { origin: 'http://shield.example/' },
      '"origin" must be an http or https URL with no path, query or trailing slash.',
    ],
    ['a key that is no text', { key: 12 }, '"key" must be 32 to 256 characters.'],
    ['a key too short', { key: 'k'.repeat(31) }, '"key" must be 32 to 256 characters.'],
    ['a key too long', { key: 'k'.repeat(257) }, '"key" must be 32 to 256 characters.'],
    ['a service that is no text', { service: null }, '"service" must be 1 to 64 letters, digits and "-".'],
    ['a service with a space', { service: 'run state' }, '"service" must be 1 to 64 letters, digits and "-".'],
    ['a refresh too often', { refreshMs: 999 }, '"refreshMs" must be an integer between 1000 and 3600000.'],
    ['a hold too long', { holdMs: 86400001 }, '"holdMs" must be an integer between 1000 and 86400000.'],
    ['an option it does not know', { refreshEvery: 1000 }, '"refreshEvery" is not an option.'],
  ])('refuses %s', (_case, changes, problem) => {
    const options = { origin: ORIGIN, key: KEY, service: 'statistics', ...changes } as unknown as ShieldConnectionOptions
    expect(() => connectShield(options, { fetch: centralStandIn().fetch, clock: handClock() })).toThrow(`${HEAD}\n  - ${problem}`)
  })

  it('accepts an https origin with a port', () => {
    const shield = connectShield(
      { origin: 'https://shield.example:8443', key: KEY, service: 'run-state' },
      { fetch: centralStandIn().fetch, clock: handClock() }
    )
    expect(shield.service).toBe('run-state')
  })
})

describe('connectShield faults', () => {
  it('reports a list the shield refuses, with its status', async () => {
    expect((await connect([refused])).events).toEqual([failure('shield-refused', 'Error', 'status-503')])
  })

  it('reports a list that is no JSON', async () => {
    expect((await connect([async () => answer(200, '{')])).events).toEqual([failure('shield-malformed', 'Error')])
  })

  it('reports a list that is no snapshot', async () => {
    expect((await connect([async () => answer(200, '{"schema":2}')])).events).toEqual([failure('shield-malformed', 'Error')])
  })

  it('reports a shield it cannot reach', async () => {
    expect((await connect([unreachable])).events).toEqual([failure('shield-unreachable', 'TypeError')])
  })

  it('reports a run of failures once', async () => {
    const { clock, events } = await connect([refused, unreachable, refused])
    await clock.run(60000)
    expect(events).toHaveLength(1)
  })

  it('reports a failure again after a list arrived', async () => {
    const { clock, events } = await connect([refused, async () => listAnswer([]), refused])
    await clock.run(60000)
    expect(events.map((event) => (event.type === 'failure' ? event.code : event.type))).toEqual(['shield-refused', 'shield-refused'])
  })

  it('reports a failure again after an unchanged list', async () => {
    const { clock, events } = await connect([refused, async () => answer(304), unreachable])
    await clock.run(60000)
    expect(events).toHaveLength(2)
  })

  it('keeps the list it holds while the shield cannot be reached', async () => {
    const { shield, clock } = await connect([async () => listAnswer([EXCLUDED]), unreachable])
    await clock.run(30000)
    expect(shield.find('198.51.100.1')?.range).toBe('198.51.100.1/32')
  })

  it('keeps asking while the shield cannot be reached', async () => {
    const { central, clock } = await connect([unreachable, unreachable])
    await clock.run(60000)
    expect(central.calls).toHaveLength(3)
  })

  it('reports offences the shield refuses, with its status', async () => {
    const { shield, central, clock, events } = await connect([async () => answer(304)])
    central.next(async () => answer(500))
    shield.report({ address: '203.0.113.7', code: 'scan.php', method: 'GET', path: '/index.php' })
    await clock.run(1000)
    expect(events).toEqual([failure('shield-refused', 'Error', 'status-500')])
  })

  it('reports offences it cannot send', async () => {
    const { shield, central, clock, events } = await connect([async () => answer(304)])
    central.next(unreachable)
    shield.report({ address: '203.0.113.7', code: 'scan.php', method: 'GET', path: '/index.php' })
    await clock.run(1000)
    expect(events).toEqual([failure('shield-unreachable', 'TypeError')])
  })

  it('keeps its own exclusion when the offence cannot be sent', async () => {
    const { shield, central, clock } = await connect([async () => answer(304)])
    central.next(unreachable)
    shield.report({ address: '203.0.113.7', code: 'scan.php', method: 'GET', path: '/index.php' })
    await clock.run(1000)
    expect(shield.find('203.0.113.7')?.range).toBe('203.0.113.7/32')
  })

  it('aborts a call that takes ten seconds', async () => {
    let signal: AbortSignal | null = null
    const hanging: Answering = (received) => {
      signal = received.call.signal
      return new Promise((_resolve, reject) => {
        received.call.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      })
    }
    const { clock, events } = await connect([hanging])
    await clock.run(10000)
    expect({ aborted: (signal as ShieldCall['signal'] | null)?.aborted, events }).toEqual({
      aborted: true,
      events: [failure('shield-unreachable', 'AbortError')],
    })
  })

  it('drops its faults when given no sink', async () => {
    const { shield } = await connect([refused], false)
    await expect(shield.close()).resolves.toBeUndefined()
  })
})
