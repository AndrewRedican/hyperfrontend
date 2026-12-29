import { memoryKeyValueStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { runArtifactHost } from './__test-utils__/run'
import { shellTarball } from './__test-utils__/shell'

// note: A list of a name that holds no release, whose answer of a few bytes spends a budget of one byte an hour.
const READ = '/v1/acme/releases/clock'
const SPENT = { ARTIFACT_HOST_BYTES_PER_HOUR: '1' }
const ADDRESS_SPENT = { ARTIFACT_HOST_ADDRESS_BYTES_PER_DAY: '1' }

describe('the budget of answer bytes', () => {
  it('refuses a read with 503 and Retry-After once the hour holds the budget', async () => {
    const running = await runArtifactHost({ env: SPENT })
    await running.send(READ)
    const answer = await running.send(READ)
    await running.stop()
    expect({ status: answer.status, retry: answer.headers.has('retry-after') }).toEqual({ status: 503, retry: true })
  })

  it('lands a publish that carries a credential while the budget is spent', async () => {
    const running = await runArtifactHost({ env: SPENT })
    await running.send(READ)
    const answer = await running.publish('clock', '1.0.0', shellTarball({ package: '@acme/clock-shell', version: '1.0.0' }).bytes)
    await running.stop()
    expect(answer.status).toBe(201)
  })

  it('still answers the probes while the budget is spent', async () => {
    const running = await runArtifactHost({ env: SPENT })
    await running.send(READ)
    const probe = await running.send('/readyz')
    await running.stop()
    expect(probe.status).toBe(200)
  })

  it('writes one line when the budget is spent, however many requests it refuses', async () => {
    const running = await runArtifactHost({ env: SPENT })
    await running.send(READ)
    await running.send(READ)
    await running.send(READ)
    await running.stop()
    expect(running.written.filter((line) => line.startsWith('failure code=egress-budget '))).toHaveLength(1)
  })
})

describe("an address's budget of answer bytes", () => {
  it('refuses the address with 429 and Retry-After once its day holds the budget', async () => {
    const running = await runArtifactHost({ env: ADDRESS_SPENT })
    await running.send(READ)
    const answer = await running.send(READ)
    await running.stop()
    expect({ status: answer.status, retry: answer.headers.has('retry-after') }).toEqual({ status: 429, retry: true })
  })

  it('lands a publish that carries a credential while the address is past its budget', async () => {
    const running = await runArtifactHost({ env: ADDRESS_SPENT })
    await running.send(READ)
    const answer = await running.publish('clock', '1.0.0', shellTarball({ package: '@acme/clock-shell', version: '1.0.0' }).bytes)
    await running.stop()
    expect(answer.status).toBe(201)
  })

  it("writes the refusal's line with the address it refused", async () => {
    const running = await runArtifactHost({ env: ADDRESS_SPENT })
    await running.send(READ)
    await running.send(READ)
    await running.stop()
    expect(running.written.filter((line) => line.includes('failure=bandwidth-exhausted'))).toEqual([
      expect.stringContaining(' status=429 outcome=sent'),
    ])
  })
})

describe('the counts of answer bytes', () => {
  it('are in the store once the service has stopped', async () => {
    const running = await runArtifactHost()
    await running.send(READ)
    await running.stop()
    expect(await running.stores.keyValue.get('artifact-host', 'egress/window')).not.toBeNull()
  })

  it('hold a spent budget through a restart', async () => {
    const keyValue = memoryKeyValueStore()
    const before = await runArtifactHost({ env: SPENT, stores: { keyValue } })
    await before.send(READ)
    await before.stop()
    const after = await runArtifactHost({ env: SPENT, stores: { keyValue } })
    const answer = await after.send(READ)
    await after.stop()
    expect(answer.status).toBe(503)
  })
})
