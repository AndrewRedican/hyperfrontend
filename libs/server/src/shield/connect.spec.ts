import type { HandClock } from '../service/__test-utils__/hand-clock'
import type { ServiceEvent } from '../service/events'
import type { Answering, CentralStandIn } from './__test-utils__/central-stand-in'
import type { ShieldConnectionDeps, ShieldConnectionOptions } from './connect'
import type { Shield } from './shield'
import { afterEach } from 'node:test'
import { createDeferred, describe, expect, flushPromises, it, jest } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { answer, centralStandIn, listAnswer } from './__test-utils__/central-stand-in'
import { connectShield } from './connect'

const ORIGIN = 'http://shield.railway.internal:8080'
const KEY = 'k'.repeat(32)
const EXCLUDED = { range: '198.51.100.1/32', since: 0, until: null, reasons: [{ code: 'manual.abuse', at: 0, evidence: null, note: null }] }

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
 * @param options - Options to replace.
 * @param deps - Dependencies to replace.
 * @returns The connection.
 */
async function connect(
  answers: Answering[] = [],
  options: Partial<ShieldConnectionOptions> = {},
  deps: Partial<ShieldConnectionDeps> = {}
): Promise<Connected> {
  const central = centralStandIn()
  answers.forEach((answering) => central.next(answering))
  const clock = handClock()
  const events: ServiceEvent[] = []
  const shield = connectShield(
    { origin: ORIGIN, key: KEY, service: 'statistics', ...options },
    { fetch: central.fetch, clock, report: (event) => events.push(event), ...deps }
  )
  await flushPromises()
  return { shield, central, clock, events }
}

/**
 * Builds an offence report.
 *
 * @param code - The reason code.
 * @param address - The client's address.
 * @returns The offence a step would report.
 */
function offence(code = 'scan.wordpress', address = '203.0.113.7'): { address: string; code: string; method: string; path: string } {
  return { address, code, method: 'GET', path: '/wp-login.php' }
}

/**
 * Lists every offence the central received, across every call.
 *
 * @param central - The stand-in.
 * @returns The offences, in order.
 */
function sent(central: CentralStandIn): unknown[] {
  return central.calls
    .filter((received) => received.call.method === 'POST')
    .flatMap((received) => (JSON.parse(received.call.body ?? '{}') as { offences: unknown[] }).offences)
}

afterEach(() => {
  jest.restoreAllMocks()
})

describe('connectShield list', () => {
  it('asks for the list at once, with its key', async () => {
    const { central } = await connect()
    expect(central.calls.map(({ url, call }) => ({ url, method: call.method, headers: call.headers }))).toEqual([
      { url: `${ORIGIN}/v1/exclusions`, method: 'GET', headers: { 'x-api-key': KEY, accept: 'application/json' } },
    ])
  })

  it('excludes an address the list holds', async () => {
    const { shield } = await connect([async () => listAnswer([EXCLUDED])])
    expect(shield.find('198.51.100.1')?.range).toBe('198.51.100.1/32')
  })

  it('excludes nothing the list does not hold', async () => {
    const { shield } = await connect([async () => listAnswer([EXCLUDED])])
    expect(shield.find('198.51.100.2')).toBeNull()
  })

  it('asks again every thirty seconds', async () => {
    const { central, clock } = await connect()
    await clock.run(60000)
    expect(central.calls).toHaveLength(3)
  })

  it('asks again as often as it is told', async () => {
    const { central, clock } = await connect([], { refreshMs: 5000 })
    await clock.run(10000)
    expect(central.calls).toHaveLength(3)
  })

  it('sends the ETag of the list it holds', async () => {
    const { central, clock } = await connect([async () => listAnswer([EXCLUDED], '"v7"')])
    await clock.run(30000)
    expect(central.calls[1]?.call.headers['if-none-match']).toBe('"v7"')
  })

  it('sends no ETag when the list it holds came without one', async () => {
    const { central, clock } = await connect([async () => listAnswer([EXCLUDED])])
    await clock.run(30000)
    expect(central.calls[1]?.call.headers).toEqual({ 'x-api-key': KEY, accept: 'application/json' })
  })

  it('keeps the list it holds when the list has not changed', async () => {
    const { shield, clock } = await connect([async () => listAnswer([EXCLUDED], '"v7"'), async () => answer(304)])
    await clock.run(30000)
    expect(shield.find('198.51.100.1')?.range).toBe('198.51.100.1/32')
  })

  it('replaces the list it holds with a new one', async () => {
    const { shield, clock } = await connect([async () => listAnswer([EXCLUDED]), async () => listAnswer([])])
    await clock.run(30000)
    expect(shield.find('198.51.100.1')).toBeNull()
  })

  it('names its service and its catalog of reasons', async () => {
    const { shield } = await connect()
    expect({ service: shield.service, wordpress: shield.catalog.find('scan.wordpress')?.kind }).toEqual({
      service: 'statistics',
      wordpress: 'exclude',
    })
  })
})

describe('connectShield offences', () => {
  it('excludes the client of an offence at once', async () => {
    const { shield } = await connect()
    shield.report(offence())
    expect(shield.find('203.0.113.7')?.reasons.map((cause) => cause.code)).toEqual(['scan.wordpress'])
  })

  it('holds its own exclusion for ten minutes', async () => {
    const { shield, clock } = await connect()
    shield.report(offence())
    expect(shield.find('203.0.113.7')?.until).toBe(clock.now() + 600000)
  })

  it('holds its own exclusion for as long as it is told', async () => {
    const { shield, clock } = await connect([], { holdMs: 5000 })
    shield.report(offence())
    expect(shield.find('203.0.113.7')?.until).toBe(clock.now() + 5000)
  })

  it('sends an offence a second later', async () => {
    const { shield, central, clock } = await connect()
    const at = clock.now()
    shield.report(offence())
    await clock.run(1000)
    expect(central.calls.at(-1)).toEqual({
      url: `${ORIGIN}/v1/offences`,
      call: {
        method: 'POST',
        headers: { 'x-api-key': KEY, 'content-type': 'application/json' },
        body: JSON.stringify({
          offences: [
            {
              address: '203.0.113.7',
              code: 'scan.wordpress',
              at,
              evidence: { method: 'GET', path: '/wp-login.php', service: 'statistics' },
            },
          ],
        }),
        signal: expect.any(AbortSignal),
      },
    })
  })

  it('sends nothing before the second has passed', async () => {
    const { shield, central, clock } = await connect()
    shield.report(offence())
    await clock.run(999)
    expect(central.calls).toHaveLength(1)
  })

  it('sends the offences of one second in one call', async () => {
    const { shield, central, clock } = await connect()
    shield.report(offence('scan.wordpress'))
    shield.report(offence('scan.vcs', '198.51.100.9'))
    await clock.run(1000)
    expect(central.calls.filter((received) => received.call.method === 'POST')).toHaveLength(1)
  })

  it('sends at most a hundred offences in one call', async () => {
    const { shield, central } = await connect()
    for (let index = 0; index < 150; index += 1) {
      shield.report(offence())
    }
    await shield.close()
    expect(
      central.calls
        .filter((received) => received.call.method === 'POST')
        .map((received) => (JSON.parse(received.call.body ?? '') as { offences: unknown[] }).offences.length)
    ).toEqual([100, 50])
  })

  it('holds at most a thousand offences unsent', async () => {
    const { shield, central } = await connect()
    for (let index = 0; index < 1001; index += 1) {
      shield.report(offence())
    }
    await shield.close()
    expect(sent(central)).toHaveLength(1000)
  })

  it('starts a new second after a call has gone', async () => {
    const { shield, central, clock } = await connect()
    shield.report(offence())
    await clock.run(1000)
    shield.report(offence('scan.vcs'))
    await clock.run(1000)
    expect(central.calls.filter((received) => received.call.method === 'POST')).toHaveLength(2)
  })

  it('sends nothing for an offence that excludes nothing', async () => {
    const { shield, central, clock } = await connect()
    shield.report(offence('scan.nothing'))
    await clock.run(1000)
    expect(central.calls).toHaveLength(1)
  })

  it('sends a reason that takes repeated offences without excluding locally', async () => {
    const { shield, central, clock } = await connect()
    shield.report(offence('rate.exceeded'))
    await clock.run(1000)
    expect({ found: shield.find('203.0.113.7'), sent: sent(central).length }).toEqual({ found: null, sent: 1 })
  })

  it('knows the reasons of the service', async () => {
    const own = {
      code: 'scan.forge-probe',
      kind: 'exclude',
      title: 'Probed',
      description: '',
      certainty: 'definite',
      windowMs: 86400000,
      after: null,
    } as const
    const { shield } = await connect([], { reasons: [own] })
    shield.report(offence('scan.forge-probe'))
    expect(shield.find('203.0.113.7')?.reasons[0]?.code).toBe('scan.forge-probe')
  })
})

describe('connectShield close', () => {
  it('sends what it holds unsent at once', async () => {
    const { shield, central } = await connect()
    shield.report(offence())
    await shield.close()
    expect(sent(central)).toHaveLength(1)
  })

  it('leaves no timer behind', async () => {
    const { shield, clock } = await connect()
    shield.report(offence())
    await shield.close()
    expect(clock.pending()).toEqual([])
  })

  it('asks for no list after it has closed', async () => {
    const { shield, central, clock } = await connect()
    await shield.close()
    await clock.run(120000)
    expect(central.calls).toHaveLength(1)
  })

  it('sends nothing reported after it has closed', async () => {
    const { shield, central, clock } = await connect()
    await shield.close()
    shield.report(offence())
    await clock.run(2000)
    expect(central.calls).toHaveLength(1)
  })

  it('waits for a call in flight', async () => {
    const deferred = createDeferred<ReturnType<typeof answer>>()
    const { shield } = await connect([() => deferred.promise])
    let closed = false
    const closing = shield.close().then(() => {
      closed = true
    })
    await flushPromises()
    const before = closed
    deferred.resolve(answer(304))
    await closing
    expect({ before, after: closed }).toEqual({ before: false, after: true })
  })

  it('does not schedule another list after a call that was in flight when it closed', async () => {
    const deferred = createDeferred<ReturnType<typeof answer>>()
    const { shield, clock } = await connect([() => deferred.promise])
    const closing = shield.close()
    deferred.resolve(answer(304))
    await closing
    expect(clock.pending()).toEqual([])
  })

  it('closes once', async () => {
    const { shield, central } = await connect()
    shield.report(offence())
    await shield.close()
    shield.report(offence('scan.vcs'))
    await shield.close()
    expect(sent(central)).toHaveLength(1)
  })
})

describe('connectShield defaults', () => {
  it('calls through the global fetch when given no transport', async () => {
    const central = centralStandIn()
    jest.stubGlobal('fetch', central.fetch)
    const shield = connectShield({ origin: ORIGIN, key: KEY, service: 'statistics' }, { clock: handClock() })
    await flushPromises()
    await shield.close()
    expect(central.calls.map((received) => received.url)).toEqual([`${ORIGIN}/v1/exclusions`])
  })

  it('runs on the system clock when given none', async () => {
    const central = centralStandIn()
    const shield = connectShield({ origin: ORIGIN, key: KEY, service: 'statistics' }, { fetch: central.fetch })
    const before = Date.now()
    shield.report(offence())
    const until = shield.find('203.0.113.7')?.until ?? 0
    await shield.close()
    expect(until >= before + 600000).toBe(true)
  })
})

describe('connectShield hand-over', () => {
  it('lets go of its own exclusion once a list asked for after the shield took the offence arrives', async () => {
    const { shield, clock } = await connect()
    shield.report(offence())
    await clock.run(1000)
    await clock.run(30000)
    expect(shield.find('203.0.113.7')).toBeNull()
  })

  it("takes the shield's exclusion in place of its own", async () => {
    const { shield, central, clock } = await connect()
    shield.report(offence())
    await clock.run(1000)
    central.next(async () =>
      listAnswer([
        { range: '203.0.113.7/32', since: 0, until: null, reasons: [{ code: 'scan.wordpress', at: 0, evidence: null, note: null }] },
      ])
    )
    await clock.run(30000)
    expect(shield.find('203.0.113.7')?.until).toBeNull()
  })

  it('keeps its own exclusion while the shield has not taken the offence', async () => {
    const { shield, central, clock } = await connect()
    central.next(async () => answer(503))
    shield.report(offence())
    await clock.run(1000)
    await clock.run(30000)
    expect(shield.find('203.0.113.7')?.until).toBe(clock.now() - 31000 + 600000)
  })

  it('keeps its own exclusion for a list asked for before the shield took the offence', async () => {
    const { shield, central, clock } = await connect([], { refreshMs: 1000 })
    const taken = createDeferred<ReturnType<typeof answer>>()
    central.next(() => taken.promise)
    shield.report(offence())
    await clock.run(1000)
    clock.shift(1)
    taken.resolve(answer(202))
    await flushPromises()
    expect(shield.find('203.0.113.7')?.reasons.map((cause) => cause.code)).toEqual(['scan.wordpress'])
  })
})
