import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { refuseFeedback, runFeedback, SETTINGS } from './__test-utils__/run'

// why: a schedule's turn runs on the real clock, so the wait only ends a hang; a loaded machine takes several times an idle one's turn
const TURN_WAIT_MS = 10000

describe('defineFeedback: start and stop', () => {
  it('refuses settings that are wrong', async () => {
    expect((await refuseFeedback({ settings: { ...SETTINGS, tenant: '' } })).output).toContain(
      'Invalid feedback settings:\n  - tenant must be 1 to 64 characters.'
    )
  })

  it('refuses to start without the gateway key', async () => {
    expect((await refuseFeedback({ env: { FEEDBACK_GATEWAY_KEY: undefined } })).exitCode).toBe(78)
  })

  it('closes its stores when they cannot be counted', async () => {
    let closed = false
    const failing = { ...memoryMetadataStore(), list: async () => Promise.reject(createError('disk gone')) }
    await refuseFeedback({ stores: { metadata: failing, close: async () => void (closed = true) } })
    expect(closed).toBe(true)
  })

  it('closes its stores when it cannot listen', async () => {
    const first = await runFeedback()
    let closed = false
    await refuseFeedback({ env: { PORT: new URL(first.origin).port }, stores: { close: async () => void (closed = true) } })
    await first.stop()
    expect(closed).toBe(true)
  })

  it('stops cleanly and closes its stores', async () => {
    let closed = false
    const feedback = await runFeedback({ stores: { close: async () => void (closed = true) } })
    expect({ code: await feedback.stop(), closed }).toEqual({ code: 0, closed: true })
  })

  it('is ready once its store answers', async () => {
    const feedback = await runFeedback()
    const { status } = await feedback.send('/readyz', { gateway: false })
    await feedback.stop()
    expect(status).toBe(200)
  })

  it('is not ready while its store does not answer', async () => {
    const metadata = memoryMetadataStore()
    const feedback = await runFeedback({ stores: { metadata: { ...metadata, get: async () => Promise.reject(createError('disk gone')) } } })
    const { status } = await feedback.send('/readyz', { gateway: false })
    await feedback.stop()
    expect(status).toBe(503)
  })

  it('takes submissions before the operator key is set', async () => {
    const feedback = await runFeedback({ env: { FEEDBACK_OPERATOR_KEY: undefined } })
    const { status } = await feedback.send('/v1/ratings', { method: 'POST', body: { schema: 1, question: 'satisfaction', stars: 5 } })
    await feedback.stop()
    expect(status).toBe(201)
  })

  it('refuses the operator while the operator key is not set', async () => {
    const feedback = await runFeedback({ env: { FEEDBACK_OPERATOR_KEY: undefined } })
    const { status } = await feedback.send('/v1/operator/summary')
    await feedback.stop()
    expect(status).toBe(401)
  })
})

describe('defineFeedback: schedules', () => {
  it('applies its retention when it starts, and writes what it removed', async () => {
    const feedback = await runFeedback()
    const line = await waitUntil(() => feedback.written.find((written) => written.startsWith('turn schedule=retention')), {
      timeout: TURN_WAIT_MS,
    })
    await feedback.stop()
    expect(line).toMatch(/outcome=completed .*ratings=0 reports=0 contacts=0/)
  })
})
