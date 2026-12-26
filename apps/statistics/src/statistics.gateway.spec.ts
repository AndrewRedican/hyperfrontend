import { describe, expect, it } from '@hyperfrontend/testing'
import { createFakeNpm } from './__test-utils__/fake-npm'
import { GATEWAY_SECRET, refuseStatistics, whileRunning } from './__test-utils__/run-statistics'

// note: Another key of the gateway's shape and length.
const OTHER_KEY = 'a-gateway-key-the-specs-know-it-by-00041'

// note: A read the service counts by the client's address, and each address allowed one of them, so a second read from one address is refused.
const READ = '/v1/packages'
const ONE_READ = { STATISTICS_READS_PER_MINUTE: '1' }

/**
 * Runs the service with one read an address, sends a read with each set of headers in turn, as the gateway would, and stops it.
 *
 * @param requests - The headers of each read, in order.
 * @returns The status of each read: a 429 is a read counted against an address that already read.
 */
async function readsAnswered(requests: ReadonlyArray<Readonly<Record<string, string>>>): Promise<number[]> {
  return whileRunning(createFakeNpm('2026-09-11'), { env: ONE_READ }, async (running) => {
    const statuses: number[] = []
    for (const headers of requests) statuses.push((await running.ask(READ, { headers })).status)
    return statuses
  })
}

/**
 * Runs the service, sends one request straight to it with the headers given and no other, and stops it.
 *
 * @param path - The request's path.
 * @param headers - Its headers.
 * @returns The answer's status, and the line the service wrote for the request.
 */
async function sentDirectly(path: string, headers: Readonly<Record<string, string>>): Promise<{ status: number; line: string }> {
  return whileRunning(createFakeNpm('2026-09-11'), {}, async (running) => {
    const response = await fetch(`${running.origin}${path}`, { headers })
    await response.text()
    return { status: response.status, line: running.written.find((line) => line.startsWith('request ')) ?? '' }
  })
}

describe('the gateway key', () => {
  it('refuses a start without the key, naming the variable', async () => {
    const { exitCode, output } = await refuseStatistics(createFakeNpm('2026-09-11'), { env: { STATISTICS_GATEWAY_KEY: undefined } })
    expect({ exitCode, named: output.includes('STATISTICS_GATEWAY_KEY') }).toEqual({ exitCode: 78, named: true })
  })

  it('refuses a start with a malformed key, naming the variable and never the value', async () => {
    const malformed = `${GATEWAY_SECRET} with spaces`
    const { exitCode, output } = await refuseStatistics(createFakeNpm('2026-09-11'), { env: { STATISTICS_GATEWAY_KEY: malformed } })
    expect({ exitCode, named: output.includes('STATISTICS_GATEWAY_KEY'), echoed: output.includes(malformed) }).toEqual({
      exitCode: 78,
      named: true,
      echoed: false,
    })
  })
})

describe('a request that came round the gateway', () => {
  it.each([
    ['without the key', {}],
    ['with another key', { 'X-Gateway-Key': OTHER_KEY }],
  ])('is refused %s', async (_name, headers: Record<string, string>) => {
    expect((await sentDirectly(READ, headers)).status).toBe(403)
  })

  it('is written to the log as refused for coming round the gateway', async () => {
    expect((await sentDirectly(READ, {})).line).toContain('refused=gateway-only')
  })

  it.each(['/healthz', '/readyz'])('still reaches the probe %s, which the platform asks without a key', async (probe) => {
    expect((await sentDirectly(probe, {})).status).toBe(200)
  })
})

describe("the gateway's requests", () => {
  it('are read for their client from the one entry the gateway wrote', async () => {
    const from = (client: string): Record<string, string> => ({ 'X-Forwarded-For': client })
    expect(await readsAnswered([from('203.0.113.7'), from('203.0.113.8'), from('203.0.113.7')])).toEqual([200, 200, 429])
  })

  it('are never read for an entry in front of that one', async () => {
    const forged = (entry: string): Record<string, string> => ({ 'X-Forwarded-For': `${entry}, 203.0.113.7` })
    expect(await readsAnswered([forged('198.51.100.1'), forged('198.51.100.2')])).toEqual([200, 429])
  })
})
