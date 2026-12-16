import { describe, expect, it } from '@hyperfrontend/testing'
import { openLines } from './open'

const ORIGIN = 'http://logs.internal:8080'
const KEY = { reveal: () => 'k'.repeat(32) }

describe('openLines', () => {
  it.each([
    ['no origin', { LOGS_ORIGIN: null, LOGS_KEY: KEY }],
    ['no key', { LOGS_ORIGIN: ORIGIN, LOGS_KEY: null }],
  ])('opens nothing with %s', (_name, values) => {
    expect(openLines(values)).toBeNull()
  })

  it('ships to the origin with the key when both are set', async () => {
    const sent: unknown[] = []
    const sink = openLines(
      { LOGS_ORIGIN: ORIGIN, LOGS_KEY: KEY },
      {
        fetch: async (url, call) => {
          sent.push({ url, key: call.headers['x-api-key'] })
          return { status: 204 }
        },
      }
    )
    sink?.write('started')
    await sink?.flush()
    expect(sent).toEqual([{ url: `${ORIGIN}/v1/lines`, key: KEY.reveal() }])
  })
})
