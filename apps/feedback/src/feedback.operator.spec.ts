import type { Running } from './__test-utils__/run'
import { before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { DAY, NOW, runFeedback } from './__test-utils__/run'

/**
 * Submits what the operator's specs read: two ratings of the website, five of three pages, and three reports a millisecond apart.
 *
 * @param feedback - The running service.
 * @returns The references of the three reports, oldest first.
 */
async function seed(feedback: Running): Promise<string[]> {
  const rate = (body: object) => feedback.send('/v1/ratings', { method: 'POST', body: { schema: 1, ...body } })
  await rate({ question: 'satisfaction', stars: 5 })
  await rate({ question: 'satisfaction', stars: 3 })
  for (const stars of [2, 3]) await rate({ question: 'usefulness', surface: '/docs/libraries/forge', stars })
  for (const stars of [5, 4]) await rate({ question: 'usefulness', surface: '/docs/libraries/server', stars })
  await rate({ question: 'usefulness', surface: '/demos/clock', stars: 1 })
  const references: string[] = []
  for (const [offset, body] of [
    [0, { kind: 'problem', surface: '/docs/libraries/forge', text: 'A broken link.', contact: 'reader@example.org' }],
    [1, { kind: 'suggestion', text: 'A dark logo.' }],
    [2, { kind: 'problem', surface: '/demos/clock', text: 'The clock stops.' }],
  ] as const) {
    feedback.clock.now = NOW + offset
    const answer = await feedback.send('/v1/reports', { method: 'POST', body: { schema: 1, ...body } })
    references.push((answer.body as { reference: string }).reference)
  }
  feedback.clock.now = NOW + DAY
  return references
}

describe('defineFeedback: the operator', () => {
  let feedback: Running
  let references: string[]
  before(async () => {
    feedback = await runFeedback()
    references = await seed(feedback)
  })

  it('sums up a window', async () => {
    expect((await feedback.send('/v1/operator/summary?least=2')).body).toEqual({
      schema: 1,
      window: { since: 0, until: NOW + DAY + 1 },
      surface: null,
      satisfaction: { count: 2, distribution: [0, 0, 1, 0, 1], mean: 4 },
      usefulness: { count: 5, distribution: [1, 1, 1, 1, 1], mean: 3, surfaces: 3 },
      reports: { count: 3, problem: 2, suggestion: 1, new: 3, reviewed: 0, dismissed: 0 },
      lowest: [
        { surface: '/docs/libraries/forge', count: 2, distribution: [0, 1, 1, 0, 0], mean: 2.5 },
        { surface: '/docs/libraries/server', count: 2, distribution: [0, 0, 0, 1, 1], mean: 4.5 },
      ],
    })
  })

  it.each([
    ['a window that ends before it starts', '/v1/operator/summary?since=10&until=5'],
    ['a time that is no number', '/v1/operator/summary?since=yesterday'],
    ['a surface outside the sections', '/v1/operator/summary?surface=/admin'],
    ['another order', '/v1/operator/surfaces?order=random'],
    ['a limit past the most', '/v1/operator/reports?limit=501'],
    ['another status', '/v1/operator/reports?status=open'],
    ['an after that is no id', '/v1/operator/export?after=x'],
  ])('refuses %s', async (_case, path) => {
    expect((await feedback.send(path)).status).toBe(400)
  })

  it('ranks the surfaces', async () => {
    const { body } = await feedback.send('/v1/operator/surfaces?order=highest&limit=2')
    expect(body).toMatchObject({
      order: 'highest',
      least: 1,
      ranked: 3,
      surfaces: [{ surface: '/docs/libraries/server' }, { surface: '/docs/libraries/forge' }],
    })
  })

  it('ranks the lowest first when no order is named', async () => {
    const { body } = await feedback.send('/v1/operator/surfaces')
    expect((body as { surfaces: { surface: string }[] }).surfaces.map(({ surface }) => surface)).toEqual([
      '/demos/clock',
      '/docs/libraries/forge',
      '/docs/libraries/server',
    ])
  })

  it('lists the newest reports first, telling whether each has a contact and never what it is', async () => {
    const { body } = await feedback.send('/v1/operator/reports?limit=2')
    expect(body).toEqual({
      schema: 1,
      window: { since: 0, until: NOW + DAY + 1 },
      count: 3,
      reports: [
        {
          reference: references[2],
          kind: 'problem',
          surface: '/demos/clock',
          text: 'The clock stops.',
          at: NOW + 2,
          status: 'new',
          reviewedAt: null,
          hasContact: false,
        },
        {
          reference: references[1],
          kind: 'suggestion',
          surface: null,
          text: 'A dark logo.',
          at: NOW + 1,
          status: 'new',
          reviewedAt: null,
          hasContact: false,
        },
      ],
    })
  })

  it('narrows the reports by kind and surface', async () => {
    const { body } = await feedback.send('/v1/operator/reports?kind=problem&surface=/docs')
    expect((body as { reports: { reference: string; hasContact: boolean }[] }).reports).toEqual([
      expect.objectContaining({ reference: references[0], hasContact: true }),
    ])
  })

  it('shows one report whole, its contact included', async () => {
    const { body } = await feedback.send(`/v1/operator/reports/${references[0] as string}`)
    expect(body).toEqual({ schema: 1, report: expect.objectContaining({ reference: references[0], contact: 'reader@example.org' }) })
  })

  it.each([
    ['text that is no reference', 'nonsense'],
    ['a reference of no report', 'fb-mxci7eo0-1111111111'],
  ])('answers 404 for %s', async (_case, reference) => {
    expect((await feedback.send(`/v1/operator/reports/${reference}`)).status).toBe(404)
  })

  it('sets a report status, and counts it reviewed', async () => {
    await feedback.send(`/v1/operator/reports/${references[1] as string}/status`, {
      method: 'PUT',
      body: { schema: 1, status: 'reviewed' },
    })
    const { body } = await feedback.send('/v1/operator/reports?status=reviewed')
    expect((body as { reports: { reference: string; reviewedAt: number }[] }).reports).toEqual([
      expect.objectContaining({ reference: references[1], reviewedAt: NOW + DAY }),
    ])
  })

  it('refuses a review of another status', async () => {
    const answer = await feedback.send(`/v1/operator/reports/${references[1] as string}/status`, {
      method: 'PUT',
      body: { schema: 1, status: 'open' },
    })
    expect(answer.status).toBe(400)
  })

  it('answers 404 to a review of no report', async () => {
    const answer = await feedback.send('/v1/operator/reports/fb-mxci7eo0-1111111111/status', {
      method: 'PUT',
      body: { schema: 1, status: 'new' },
    })
    expect(answer.status).toBe(404)
  })

  it('exports the ratings a page at a time, each page continuing after the last', async () => {
    const first = (await feedback.send('/v1/operator/export?limit=4')).body as { records: unknown[]; after: string }
    const second = (await feedback.send(`/v1/operator/export?limit=4&after=${first.after}`)).body as { records: unknown[]; after?: string }
    expect({ first: first.records.length, second: second.records.length, end: second.after }).toEqual({
      first: 4,
      second: 3,
      end: undefined,
    })
  })

  it('exports the reports, contacts included', async () => {
    const { body } = await feedback.send('/v1/operator/export?kind=reports')
    expect((body as { records: { contact: string | null }[] }).records.map(({ contact }) => contact)).toEqual([
      'reader@example.org',
      null,
      null,
    ])
  })

  it('refuses a caller without the operator key', async () => {
    expect((await feedback.send('/v1/operator/summary', { operator: false })).status).toBe(401)
  })

  it('refuses a caller on the machine that came through a proxy', async () => {
    expect((await feedback.send('/v1/operator/summary', { headers: { 'X-Forwarded-For': '127.0.0.1' } })).status).toBe(403)
  })

  it('deletes a report, which is gone after', async () => {
    const reference = references[2] as string
    const removed = await feedback.send(`/v1/operator/reports/${reference}`, { method: 'DELETE' })
    const again = await feedback.send(`/v1/operator/reports/${reference}`, { method: 'DELETE' })
    expect({ removed: removed.status, again: again.status }).toEqual({ removed: 204, again: 404 })
  })
})
