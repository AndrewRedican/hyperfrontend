import { describe, expect, it } from '@hyperfrontend/testing'
import { GATEWAY_KEY_HEADER, upstreamOf } from './upstreams'

describe('upstreamOf', () => {
  it('bounds a forwarded request at 8 MiB and a minute, over plain http on the private network alone', () => {
    expect(upstreamOf('statistics', { origin: 'http://statistics.railway.internal:8080', key: null })).toEqual({
      origin: 'http://statistics.railway.internal:8080',
      name: 'statistics',
      plainHttpHosts: ['.railway.internal'],
      maxBodyBytes: 8388608,
      answerTimeoutMs: 60000,
      requestTimeoutMs: 60000,
      idleCloseMs: 3000,
    })
  })

  it('sends a key that is set under the gateway header', () => {
    const key = { reveal: () => 'k'.repeat(32) }
    expect(upstreamOf('run-state', { origin: 'http://run-state.railway.internal:8080', key })).toMatchObject({
      key,
      keyHeader: GATEWAY_KEY_HEADER,
    })
  })
})
