import { describe, expect, it } from '@hyperfrontend/testing'
import { runArtifactHost, SETTINGS } from './__test-utils__/run'

// note: A body no gzip reader takes, which a publish refuses after it is counted.
const GARBAGE = Buffer.from('not a tarball')

describe('the counts', () => {
  it('answers 429 with Retry-After to an address past its requests a minute', async () => {
    const running = await runArtifactHost({ env: { ARTIFACT_HOST_REQUESTS_PER_MINUTE: '2' } })
    await running.send('/v1/acme/releases/clock')
    await running.send('/v1/acme/releases/clock')
    const answer = await running.send('/v1/acme/releases/clock')
    await running.stop()
    expect({ status: answer.status, retry: answer.headers.has('retry-after') }).toEqual({ status: 429, retry: true })
  })

  it('answers 429 to a credential past its publishes', async () => {
    const running = await runArtifactHost({
      settings: { ...SETTINGS, publishLimits: { ...SETTINGS.publishLimits, perCredential: { limit: 1, perMs: 60000 } } },
    })
    const first = await running.publish('clock', '1.0.0', GARBAGE)
    const second = await running.publish('secret', '1.0.0', GARBAGE)
    await running.stop()
    expect([first.status, second.status]).toEqual([422, 429])
  })

  it('answers 429 to a name past its publishes, whichever credential sends them', async () => {
    const running = await runArtifactHost({
      settings: { ...SETTINGS, publishLimits: { ...SETTINGS.publishLimits, perName: { limit: 1, perMs: 3600000 } } },
    })
    const first = await running.publish('clock', '1.0.0', GARBAGE)
    const second = await running.publish('clock', '1.0.0', GARBAGE, { token: running.token() })
    const elsewhere = await running.publish('secret', '1.0.0', GARBAGE)
    await running.stop()
    expect([first.status, second.status, elsewhere.status]).toEqual([422, 429, 422])
  })
})
