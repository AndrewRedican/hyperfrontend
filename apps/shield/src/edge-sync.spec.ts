import type { Exclusion } from '@hyperfrontend/server/shield'
import type { EdgeCall } from './edge'
import type { EdgeSync } from './edge-sync'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { createEdgeSync } from './edge-sync'

const QUARTER_MS = 900000
const HOUR_MS = 3600000

const signal = new AbortController().signal

/**
 * Builds exclusions of public IPv4 addresses, newest first.
 *
 * @param count - How many.
 * @returns The exclusions.
 */
const excluded = (count: number): Exclusion[] =>
  Array.from({ length: count }, (_, index) => ({ range: `11.0.0.${index}/32`, reasons: [], since: count - index, until: null }))

/** A sync over a stand-in of the platform, with what the spec reads and moves. */
interface Kit {
  /** The sync. */
  readonly sync: EdgeSync
  /** Each call the platform received, as `read a` or `write a`. */
  readonly calls: string[]
  /** The services the platform answers 500 for. */
  readonly down: string[]
  /** The clock the sync reads. */
  readonly clock: { now: number }
  /** The most calls the platform held at once. */
  readonly most: () => number
}

/**
 * Builds a sync over a stand-in of the platform that keeps the rules written to each service.
 *
 * @param names - The services, each under its name as its id.
 * @param callsPerHour - The most calls an hour.
 * @returns The sync, the calls, the services that are down, the clock and the most calls held at once.
 */
function kit(names: readonly string[], callsPerHour = 1000): Kit {
  const rules = createMap<string, unknown>()
  const calls: string[] = []
  const down: string[] = []
  const clock = { now: 1796601600000 }
  let held = 0
  let most = 0
  const fetch = async (_url: string, call: EdgeCall): Promise<Response> => {
    const { query, variables } = parse(call.body) as { query: string; variables: { serviceId?: string; input?: Record<string, unknown> } }
    const id = variables.serviceId ?? (variables.input?.['serviceId'] as string)
    calls.push(`${variables.input === undefined ? 'read' : 'write'} ${id}`)
    held += 1
    most = max(most, held)
    await flushPromises()
    held -= 1
    if (down.includes(id)) {
      return new Response('{}', { status: 500, headers: { 'RateLimit-Policy': `of-${id}` } })
    }
    if (variables.input !== undefined) {
      rules.set(id, variables.input['edgeRules'])
    }
    return new Response(
      stringify({
        data: query.startsWith('query')
          ? { serviceInstance: { edgeConfig: { edgeRules: rules.get(id) ?? null } } }
          : { updateServiceEdgeRules: { id: 'e' } },
      })
    )
  }
  const settings = {
    api: 'https://platform.test/graphql',
    environmentId: 'env',
    targets: names.map((name) => ({ name, serviceId: name })),
    ruleAllowance: 3,
    callsPerHour,
  }
  return { sync: createEdgeSync({ settings, token: 't', fetch, now: () => clock.now }), calls, down, clock, most: () => most }
}

/**
 * Runs one turn and collects what it wrote on its line, whether it failed or not.
 *
 * @param sync - What runs the turn.
 * @param exclusions - The exclusions in force.
 * @returns The line's annotations, as `name=value`.
 */
async function lineOf(sync: EdgeSync, exclusions: readonly Exclusion[]): Promise<string[]> {
  const line: string[] = []
  await sync(exclusions, signal, (name, value) => void line.push(`${name}=${value}`)).catch(() => undefined)
  return line
}

describe('createEdgeSync: what a turn asks', () => {
  it('reads and writes every service on its first turn', async () => {
    const { sync, calls } = kit(['a', 'b'])
    await sync(excluded(1), signal)
    expect([...calls].sort()).toEqual(['read a', 'read b', 'write a', 'write b'])
  })

  it('says what it did for each service it asked about', async () => {
    expect(await kit(['a', 'b']).sync(excluded(1), signal)).toEqual([
      { name: 'a', result: 'written', ranges: 1, left: 0 },
      { name: 'b', result: 'written', ranges: 1, left: 0 },
    ])
  })

  it('calls nothing on a turn in which nothing changed', async () => {
    const { sync, calls } = kit(['a', 'b'])
    await sync(excluded(1), signal)
    const before = calls.length
    expect({ outcomes: await sync(excluded(1), signal), asked: calls.slice(before) }).toEqual({ outcomes: [], asked: [] })
  })

  it('calls nothing when only an IPv6 exclusion changed', async () => {
    const { sync, calls } = kit(['a'])
    await sync(excluded(1), signal)
    const before = calls.length
    await sync([{ range: '2001:db8::/64', reasons: [], since: 9, until: null }, ...excluded(1)], signal)
    expect(calls.slice(before)).toEqual([])
  })

  it('reads and writes a service again when the list has changed', async () => {
    const { sync, calls } = kit(['a'])
    await sync(excluded(1), signal)
    const before = calls.length
    await sync(excluded(2), signal)
    expect(calls.slice(before)).toEqual(['read a', 'write a'])
  })

  it('reads a service whose rules it last read a quarter of an hour ago', async () => {
    const { sync, calls, clock } = kit(['a'])
    await sync(excluded(1), signal)
    const before = calls.length
    clock.now += QUARTER_MS
    await sync(excluded(1), signal)
    expect(calls.slice(before)).toEqual(['read a'])
  })

  it('leaves a service unread until the quarter of an hour is over', async () => {
    const { sync, calls, clock } = kit(['a'])
    await sync(excluded(1), signal)
    const before = calls.length
    clock.now += QUARTER_MS - 1
    await sync(excluded(1), signal)
    expect(calls.slice(before)).toEqual([])
  })

  it('asks about four services at once', async () => {
    const { sync, most } = kit(['a', 'b', 'c', 'd', 'e'])
    await sync(excluded(1), signal)
    expect(most()).toBe(4)
  })
})

describe('createEdgeSync: a service that failed', () => {
  it('fails once every service was tried', async () => {
    const { sync, down } = kit(['a', 'b'])
    down.push('a')
    await expect(sync(excluded(1), signal)).rejects.toThrow('the edge rules of a are not up to date')
  })

  it('writes the others all the same', async () => {
    const { sync, calls, down } = kit(['a', 'b'])
    down.push('a')
    await sync(excluded(1), signal).catch(() => undefined)
    expect(calls).toContain('write b')
  })

  it('names every service that failed on the line of its turn', async () => {
    const { sync, down } = kit(['a', 'b', 'c'])
    down.push('a', 'b')
    expect(await lineOf(sync, excluded(1))).toContain('failed=a:500,b:500')
  })

  it('keeps of any other name the value of the last service that wrote it', async () => {
    const { sync, down } = kit(['a', 'b'])
    down.push('a', 'b')
    expect(await lineOf(sync, excluded(1))).toEqual(['rate-policy=of-b', 'failed=a:500,b:500'])
  })

  it('is tried again on the next turn', async () => {
    const { sync, calls, down } = kit(['a'])
    down.push('a')
    await sync(excluded(1), signal).catch(() => undefined)
    const before = calls.length
    down.pop()
    await sync(excluded(1), signal)
    expect(calls.slice(before)).toEqual(['read a', 'write a'])
  })
})

describe('createEdgeSync: the calls of an hour', () => {
  it('names the services the hour does not cover on the line of its turn', async () => {
    expect(await lineOf(kit(['a', 'b', 'c'], 4).sync, excluded(1))).toEqual(['deferred=c'])
  })

  it('fails a turn that left a service for later', async () => {
    await expect(kit(['a', 'b', 'c'], 4).sync(excluded(1), signal)).rejects.toThrow('the edge rules of c are not up to date')
  })

  it('calls nothing while the calls of the hour are spent', async () => {
    const { sync, calls, clock } = kit(['a', 'b', 'c'], 4)
    await sync(excluded(1), signal).catch(() => undefined)
    const before = calls.length
    clock.now += HOUR_MS - 1
    await sync(excluded(2), signal).catch(() => undefined)
    expect(calls.slice(before)).toEqual([])
  })

  it('asks first about the service that waited longest, once the hour is over', async () => {
    const { sync, calls, clock } = kit(['a', 'b', 'c'], 4)
    await sync(excluded(1), signal).catch(() => undefined)
    const before = calls.length
    clock.now += HOUR_MS
    await sync(excluded(2), signal).catch(() => undefined)
    expect(calls.slice(before).filter((call) => call.startsWith('read'))).toEqual(['read c', 'read a'])
  })

  it('counts a service whose rules already said the same as one call', async () => {
    const { sync, calls, clock } = kit(['a', 'b'], 4)
    await sync(excluded(1), signal)
    clock.now += HOUR_MS
    await sync(excluded(1), signal)
    const before = calls.length
    await sync(excluded(2), signal).catch(() => undefined)
    expect(calls.slice(before)).toEqual(['read a', 'write a'])
  })
})
