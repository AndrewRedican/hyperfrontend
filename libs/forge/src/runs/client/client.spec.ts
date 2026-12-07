import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { forgeError } from '../../error'
import { HEADER } from '../__test-utils__/documents'
import { ciHostWith, harness, ORIGIN, REF, scriptedService } from './__test-utils__/harness'
import { runStateClient } from './client'

const ATTEMPT = '/v1/acme-app/runs/ci/8127/attempts/1'

describe('runStateClient', () => {
  it('speaks to the global fetch where it was given none', async () => {
    const { fetch, calls } = scriptedService()
    jest.stubGlobal('fetch', fetch)
    try {
      const client = runStateClient({
        service: ORIGIN,
        tenant: 'acme-app',
        host: 'ci',
        audience: 'acme-run-state',
        ciHost: ciHostWith(async () => 'opaque'),
      })
      await client.write?.open(REF, HEADER)
      await client.write?.settle()
    } finally {
      jest.restoreAllMocks()
    }
    expect(calls.map((call) => call.path)).toEqual([ATTEMPT])
  })

  it('proves the writer with the service key on a CI host that issues no token', async () => {
    const { writer, calls } = harness([], { ciHost: ciHostWith(null), serviceKey: 'key-of-the-ci' })
    await writer.open(REF, HEADER)
    await writer.settle()
    expect(calls[0]?.headers).toEqual({ 'X-Api-Key': 'key-of-the-ci', Accept: 'application/json', 'Content-Type': 'application/json' })
  })

  it('stops writing the run where the CI host refuses to issue a token', async () => {
    const { writer } = harness([], {
      ciHost: ciHostWith(async () => {
        throw forgeError('refused', 'This job may not ask for a token.')
      }),
    })
    await writer.open(REF, HEADER)
    expect((await writer.settle()).map(({ why, detail }) => ({ why, detail }))).toEqual([{ why: 'stopped', detail: 'workload-token' }])
  })

  it('asks again for a token the CI host failed to issue', async () => {
    let asked = 0
    const { writer, calls } = harness([], {
      ciHost: ciHostWith(async () => {
        asked += 1
        if (asked === 1) {
          throw forgeError('unavailable', 'The token service did not answer.')
        }
        return 'opaque'
      }),
    })
    await writer.open(REF, HEADER)
    await writer.settle()
    expect(calls.map((call) => call.headers['Authorization'])).toEqual(['Bearer opaque'])
  })
})
