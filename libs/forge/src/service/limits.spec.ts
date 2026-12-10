import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { startOwned } from './__test-utils__/owner'
import { recordingShield } from './__test-utils__/shield'

describe('the rate limits', () => {
  const temp = useTempDir()

  it("reports the address limit's refusal to the shield as rate.exceeded", async () => {
    const shield = recordingShield()
    const { forge } = await startOwned({
      dataDir: temp.path,
      env: { FORGE_REQUESTS_PER_MINUTE: '10', FORGE_TRUSTED_PROXY_HOPS: '1' },
      options: { shield: () => shield },
    })
    const statuses: number[] = []
    for (let index = 0; index < 11; index++)
      statuses.push((await forge.send('GET', '/-/auth/sign-in', { 'X-Forwarded-For': '203.0.113.7' })).status)
    await forge.stop()
    expect({ last: statuses.at(-1), codes: shield.offences.map((offence) => offence.code) }).toEqual({
      last: 429,
      codes: ['rate.exceeded'],
    })
  })

  it("never reports the caller limit's refusal", async () => {
    const shield = recordingShield()
    const { forge, api, owner } = await startOwned({
      dataDir: temp.path,
      env: { FORGE_CALLER_REQUESTS_PER_MINUTE: '11' },
      options: { shield: () => shield },
    })
    const statuses: number[] = []
    for (let index = 0; index < 8; index++) statuses.push((await api('GET', '/status', owner)).status)
    await forge.stop()
    expect({ last: statuses.at(-1), offences: shield.offences }).toEqual({ last: 429, offences: [] })
  })
})
