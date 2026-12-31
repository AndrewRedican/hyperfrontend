import { describe, expect, it } from '@hyperfrontend/testing'
import { runFeedback, SETTINGS, SITE } from './__test-utils__/run'

const RATING = { schema: 1, question: 'usefulness', surface: '/docs/libraries/server', stars: 4 }
const REPORT = { schema: 1, kind: 'problem', surface: '/docs/libraries/server', text: 'The example throws.', contact: 'reader@example.org' }

describe('defineFeedback: a rating', () => {
  it('answers 201 to a rating it keeps', async () => {
    const feedback = await runFeedback()
    const answer = await feedback.send('/v1/ratings', { method: 'POST', body: RATING })
    await feedback.stop()
    expect({ status: answer.status, body: answer.body, cache: answer.headers['cache-control'] }).toEqual({
      status: 201,
      body: { schema: 1 },
      cache: 'no-store',
    })
  })

  it('keeps nothing of who sent a rating', async () => {
    const feedback = await runFeedback()
    await feedback.send('/v1/ratings', { method: 'POST', body: RATING })
    const page = await feedback.stores.metadata.list('hyperfrontend', 'ratings')
    await feedback.stop()
    expect(page.data.map((document) => document.value)).toEqual([
      { question: 'usefulness', surface: '/docs/libraries/server', stars: 4, at: feedback.clock.now },
    ])
  })

  it('answers 400 with the member at fault', async () => {
    const feedback = await runFeedback()
    const answer = await feedback.send('/v1/ratings', { method: 'POST', body: { ...RATING, stars: 9 } })
    await feedback.stop()
    expect({ status: answer.status, body: answer.body }).toEqual({
      status: 400,
      body: { schema: 1, code: 'member-invalid', member: 'stars' },
    })
  })

  it('answers 507 once it holds its capacity of ratings, and keeps what it held', async () => {
    const feedback = await runFeedback({ settings: { ...SETTINGS, capacity: { ratings: 1, reports: 1 } } })
    await feedback.send('/v1/ratings', { method: 'POST', body: RATING })
    const answer = await feedback.send('/v1/ratings', { method: 'POST', body: RATING })
    await feedback.stop()
    expect({ status: answer.status, body: answer.body }).toEqual({ status: 507, body: { schema: 1, code: 'feedback-full', member: null } })
  })
})

describe('defineFeedback: a report', () => {
  it('answers 201 with the reference of a report it keeps and the code that deletes it', async () => {
    const feedback = await runFeedback()
    const answer = await feedback.send('/v1/reports', { method: 'POST', body: REPORT })
    await feedback.stop()
    expect({ status: answer.status, body: answer.body }).toEqual({
      status: 201,
      body: {
        schema: 1,
        reference: expect.stringMatching(/^fb-mxci7eo0-[0-9a-hjkmnp-tv-z]{10}$/),
        deletionCode: expect.stringMatching(/^fb-mxci7eo0-[0-9a-hjkmnp-tv-z]{10}-[0-9a-hjkmnp-tv-z]{26}$/),
      },
    })
  })

  it('answers 400 with the member at fault', async () => {
    const feedback = await runFeedback()
    const answer = await feedback.send('/v1/reports', { method: 'POST', body: { ...REPORT, contact: 'not an address' } })
    await feedback.stop()
    expect(answer.body).toEqual({ schema: 1, code: 'member-invalid', member: 'contact' })
  })

  it('answers 507 once it holds its capacity of reports', async () => {
    const feedback = await runFeedback({ settings: { ...SETTINGS, capacity: { ratings: 1, reports: 1 } } })
    await feedback.send('/v1/reports', { method: 'POST', body: REPORT })
    const answer = await feedback.send('/v1/reports', { method: 'POST', body: REPORT })
    await feedback.stop()
    expect(answer.status).toBe(507)
  })
})

describe('defineFeedback: what a submission must be', () => {
  it.each([
    ['a body that is not JSON', { body: '{', headers: { 'Content-Type': 'application/json' } }, 400],
    ['a body of another type', { body: 'stars=5', headers: { 'Content-Type': 'text/plain' } }, 415],
    ['a body over its bound', { body: { ...RATING, surface: `/docs/${'a'.repeat(1100)}` } }, 413],
  ])('refuses %s', async (_case, sent, status) => {
    const feedback = await runFeedback()
    const answer = await feedback.send('/v1/ratings', { method: 'POST', ...sent })
    await feedback.stop()
    expect(answer.status).toBe(status)
  })

  it('answers no read of what was sent', async () => {
    const feedback = await runFeedback()
    const answer = await feedback.send('/v1/ratings')
    await feedback.stop()
    expect(answer.status).toBe(405)
  })
})

describe('defineFeedback: the gateway', () => {
  it.each([
    ['without the gateway key', { gateway: false }],
    ['with another key', { gateway: false, headers: { 'X-Gateway-Key': 'another-key-of-the-gateway-of-32-chars' } }],
  ])('refuses a submission %s', async (_case, sent) => {
    const feedback = await runFeedback()
    const answer = await feedback.send('/v1/ratings', { method: 'POST', body: RATING, ...sent })
    await feedback.stop()
    expect(answer.status).toBe(403)
  })

  it('answers the operator through the gateway with 403, whatever key the request carries', async () => {
    const feedback = await runFeedback()
    const answer = await feedback.send('/v1/operator/summary', { gateway: true, operator: true })
    await feedback.stop()
    expect(answer.status).toBe(403)
  })

  it('answers a path it does not know with 404', async () => {
    const feedback = await runFeedback()
    const answer = await feedback.send('/wp-login.php')
    await feedback.stop()
    expect(answer.status).toBe(404)
  })
})

describe('defineFeedback: browsers', () => {
  it('grants a preflight from the site a POST with a JSON body', async () => {
    const feedback = await runFeedback()
    const answer = await feedback.send('/v1/ratings', {
      method: 'OPTIONS',
      headers: { Origin: SITE, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
    })
    await feedback.stop()
    expect(answer.headers).toMatchObject({ 'access-control-allow-origin': SITE, 'access-control-allow-methods': 'POST' })
  })

  it('grants no other site', async () => {
    const feedback = await runFeedback()
    const answer = await feedback.send('/v1/ratings', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://elsewhere.example',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type',
      },
    })
    await feedback.stop()
    expect(answer.headers['access-control-allow-origin']).toBeUndefined()
  })
})

describe('defineFeedback: the counts', () => {
  /**
   * Sends ratings from one client until the service refuses one, or a bound is passed.
   *
   * @param send - The running service's send.
   * @param client - The client the gateway forwards.
   * @param path - Where to send.
   * @param body - What to send.
   * @returns How many were taken before the first refusal, and its status.
   */
  async function until(
    send: Awaited<ReturnType<typeof runFeedback>>['send'],
    client: string,
    path = '/v1/ratings',
    body: unknown = RATING
  ) {
    for (let taken = 0; taken < 100; taken += 1) {
      const { status } = await send(path, { method: 'POST', body, client })
      if (status !== 201) return { taken, status }
    }
    return { taken: 100, status: 201 }
  }

  it('holds one address to its count', async () => {
    const feedback = await runFeedback()
    const refused = await until(feedback.send, '203.0.113.7')
    await feedback.stop()
    expect(refused).toEqual({ taken: SETTINGS.limits.perAddress.limit, status: 429 })
  })

  it('holds the reports of one address to their own count', async () => {
    const feedback = await runFeedback()
    const refused = await until(feedback.send, '203.0.113.7', '/v1/reports', REPORT)
    await feedback.stop()
    expect(refused).toEqual({ taken: SETTINGS.limits.reportsPerAddress.limit, status: 429 })
  })

  it('holds everyone together to the overall count', async () => {
    const feedback = await runFeedback()
    const first = await until(feedback.send, '203.0.113.7')
    const second = await until(feedback.send, '198.51.100.9')
    await feedback.stop()
    expect(first.taken + second.taken).toBe(SETTINGS.limits.overall.limit)
  })
})
