import { describe, expect, it } from '@hyperfrontend/testing'
import { CHANGE_HEADER } from './__test-utils__/documents'
import { GATEWAY_SECRET, KEY_SECRET, refuseRunState, runRunState } from './__test-utils__/run'

// note: Another key of the gateway's shape and length.
const OTHER_KEY = 'a-gateway-key-the-specs-know-it-by-00041'

// note: A read the service counts by the client's address, and each address allowed one of them, so a second read from one address is refused.
const READ = '/v1/acme-app/status?project=lib-server'
const ONE_READ = { RUN_STATE_READS_PER_MINUTE: '1' }

/**
 * Runs the service with one read an address, sends a read with each set of headers in turn, as the gateway would, and stops it.
 *
 * @param requests - The headers of each read, in order.
 * @returns The status of each read: a 429 is a read counted against an address that already read.
 */
async function readsAnswered(requests: ReadonlyArray<Readonly<Record<string, string>>>): Promise<number[]> {
  const running = await runRunState({ env: ONE_READ })
  const statuses: number[] = []
  for (const headers of requests) statuses.push((await running.send('GET', READ, null, undefined, headers)).status)
  await running.stop()
  return statuses
}

/**
 * Runs the service, sends one request straight to it with the headers given and no other, and stops it.
 *
 * @param path - The request's path.
 * @param headers - Its headers.
 * @returns The answer's status, and the line the service wrote for the request.
 */
async function sentDirectly(path: string, headers: Readonly<Record<string, string>>): Promise<{ status: number; line: string }> {
  const running = await runRunState()
  const response = await fetch(`${running.origin}${path}`, { headers })
  await response.text()
  await running.stop()
  return { status: response.status, line: running.written.find((line) => line.startsWith('request ')) ?? '' }
}

describe('the gateway key', () => {
  it('refuses a start without the key, naming the variable', async () => {
    const { exitCode, output } = await refuseRunState({ env: { RUN_STATE_GATEWAY_KEY: undefined } })
    expect({ exitCode, named: output.includes('RUN_STATE_GATEWAY_KEY') }).toEqual({ exitCode: 78, named: true })
  })

  it('refuses a start with a malformed key, naming the variable and never the value', async () => {
    const malformed = `${GATEWAY_SECRET} with spaces`
    const { exitCode, output } = await refuseRunState({ env: { RUN_STATE_GATEWAY_KEY: malformed } })
    expect({ exitCode, named: output.includes('RUN_STATE_GATEWAY_KEY'), echoed: output.includes(malformed) }).toEqual({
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
    ['with the service key and no gateway key', { 'X-Api-Key': KEY_SECRET }],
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

  it('carry a write under the service key, beside the gateway key', async () => {
    const running = await runRunState()
    const answer = await running.send('PUT', '/v1/acme-app/runs/keyed/1/attempts/1', null, CHANGE_HEADER, { 'X-Api-Key': KEY_SECRET })
    await running.stop()
    expect(answer.status).toBe(201)
  })
})
