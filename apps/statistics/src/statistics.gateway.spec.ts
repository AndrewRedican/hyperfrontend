import { describe, expect, it } from '@hyperfrontend/testing'
import { createFakeNpm } from './__test-utils__/fake-npm'
import { refuseStatistics, whileRunning } from './__test-utils__/run-statistics'

// note: The key the specs' gateway is known by, and another of the same length.
const GATEWAY_KEY = 'a-gateway-key-the-specs-know-it-by-00040'
const OTHER_KEY = 'a-gateway-key-the-specs-know-it-by-00041'

// note: A read the service counts by the client's address, and each address allowed one of them, so a second read from one address is refused.
const READ = '/v1/packages'
const ONE_READ = { STATISTICS_TRUSTED_PROXY_HOPS: '2', STATISTICS_READS_PER_MINUTE: '1' }

/**
 * Runs the service with the edge's two hops and one read an address, sends a read with each set of headers in turn, and stops it.
 *
 * @param env - Variables laid over the run's.
 * @param requests - The headers of each read, in order.
 * @returns The status of each read: a 429 is a read counted against an address that already read.
 */
async function readsAnswered(
  env: Readonly<Record<string, string>>,
  requests: ReadonlyArray<Readonly<Record<string, string>>>
): Promise<number[]> {
  return whileRunning(createFakeNpm('2026-09-11'), { env: { ...ONE_READ, ...env } }, async (running) => {
    const statuses: number[] = []
    for (const headers of requests) statuses.push((await fetch(new URL(READ, running.origin), { headers })).status)
    return statuses
  })
}

describe('the gateway key', () => {
  it('refuses a start with a malformed key, naming the variable and never the value', async () => {
    const malformed = `${GATEWAY_KEY} with spaces`
    const { exitCode, output } = await refuseStatistics(createFakeNpm('2026-09-11'), { env: { STATISTICS_GATEWAY_KEY: malformed } })
    expect({ exitCode, named: output.includes('STATISTICS_GATEWAY_KEY'), echoed: output.includes(malformed) }).toEqual({
      exitCode: 78,
      named: true,
      echoed: false,
    })
  })
})

describe('the service without the gateway key', () => {
  it('reads every client at the edge two hops back', async () => {
    const from = (client: string): Record<string, string> => ({ 'X-Forwarded-For': `${client}, 10.0.0.1` })
    expect(await readsAnswered({}, [from('203.0.113.7'), from('203.0.113.8'), from('203.0.113.7')])).toEqual([200, 200, 429])
  })

  it("believes no gateway's header, so a single forwarded entry is not read", async () => {
    const from = (client: string): Record<string, string> => ({ 'X-Forwarded-For': client, 'X-Gateway-Key': GATEWAY_KEY })
    expect(await readsAnswered({}, [from('203.0.113.7'), from('203.0.113.8')])).toEqual([200, 429])
  })
})

describe('the service with the gateway key', () => {
  const keyed = { STATISTICS_GATEWAY_KEY: GATEWAY_KEY }

  it('reads the client of a request that presents the key from the one entry the gateway wrote', async () => {
    const from = (client: string): Record<string, string> => ({ 'X-Forwarded-For': client, 'X-Gateway-Key': GATEWAY_KEY })
    expect(await readsAnswered(keyed, [from('203.0.113.7'), from('203.0.113.8'), from('203.0.113.7')])).toEqual([200, 200, 429])
  })

  it('reads a request with another key at the edge two hops back, and serves it', async () => {
    const from = (client: string): Record<string, string> => ({ 'X-Forwarded-For': `${client}, 10.0.0.1`, 'X-Gateway-Key': OTHER_KEY })
    expect(await readsAnswered(keyed, [from('203.0.113.7'), from('203.0.113.8'), from('203.0.113.7')])).toEqual([200, 200, 429])
  })

  it('reads a request without the key at the edge two hops back, and serves it', async () => {
    const from = (client: string): Record<string, string> => ({ 'X-Forwarded-For': `${client}, 10.0.0.1` })
    expect(await readsAnswered(keyed, [from('203.0.113.7'), from('203.0.113.8'), from('203.0.113.7')])).toEqual([200, 200, 429])
  })

  it('never reads an entry a client forged in front of the edge', async () => {
    const forged = (entry: string): Record<string, string> => ({ 'X-Forwarded-For': `${entry}, 203.0.113.7, 10.0.0.1` })
    expect(await readsAnswered(keyed, [forged('198.51.100.1'), forged('198.51.100.2')])).toEqual([200, 429])
  })

  it('never reads an entry a client with another key forged in front of the edge', async () => {
    const forged = (entry: string): Record<string, string> => ({
      'X-Forwarded-For': `${entry}, 203.0.113.7, 10.0.0.1`,
      'X-Gateway-Key': OTHER_KEY,
    })
    expect(await readsAnswered(keyed, [forged('198.51.100.1'), forged('198.51.100.2')])).toEqual([200, 429])
  })
})
