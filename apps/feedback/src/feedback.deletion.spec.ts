import type { Running } from './__test-utils__/run'
import { describe, expect, it } from '@hyperfrontend/testing'
import { runFeedback } from './__test-utils__/run'

const REPORT = { schema: 1, kind: 'problem', text: 'The example throws.' }

/**
 * Sends a report, as a visitor's browser does, and reads the deletion code it is answered with.
 *
 * @param feedback - The running service.
 * @returns The deletion code the report was answered with.
 */
async function codeOfReport(feedback: Running): Promise<string> {
  const answer = await feedback.send('/v1/reports', { method: 'POST', body: REPORT })
  return (answer.body as { readonly deletionCode: string }).deletionCode
}

describe('defineFeedback: a visitor deleting a report', () => {
  it('removes the report its code names, and answers 204', async () => {
    const feedback = await runFeedback()
    const code = await codeOfReport(feedback)
    const answer = await feedback.send('/v1/deletions', { method: 'POST', body: { schema: 1, code } })
    const page = await feedback.stores.metadata.list('hyperfrontend', 'reports')
    await feedback.stop()
    expect({ status: answer.status, cache: answer.headers['cache-control'], kept: page.data.length }).toEqual({
      status: 204,
      cache: 'no-store',
      kept: 0,
    })
  })

  it('takes the code written back in capitals', async () => {
    const feedback = await runFeedback()
    const code = await codeOfReport(feedback)
    const answer = await feedback.send('/v1/deletions', { method: 'POST', body: { schema: 1, code: ` ${code.toUpperCase()} ` } })
    await feedback.stop()
    expect(answer.status).toBe(204)
  })

  it('answers 404 to a code whose report is already gone', async () => {
    const feedback = await runFeedback()
    const code = await codeOfReport(feedback)
    await feedback.send('/v1/deletions', { method: 'POST', body: { schema: 1, code } })
    const answer = await feedback.send('/v1/deletions', { method: 'POST', body: { schema: 1, code } })
    await feedback.stop()
    expect({ status: answer.status, body: answer.body }).toEqual({ status: 404, body: { schema: 1, code: 'report-unknown', member: null } })
  })

  it('answers a wrong secret as it answers a report that is not there, and keeps the report', async () => {
    const feedback = await runFeedback()
    const code = await codeOfReport(feedback)
    const wrong = `${code.slice(0, -1)}${code.endsWith('0') ? '1' : '0'}`
    const answer = await feedback.send('/v1/deletions', { method: 'POST', body: { schema: 1, code: wrong } })
    const page = await feedback.stores.metadata.list('hyperfrontend', 'reports')
    await feedback.stop()
    expect({ status: answer.status, body: answer.body, kept: page.data.length }).toEqual({
      status: 404,
      body: { schema: 1, code: 'report-unknown', member: null },
      kept: 1,
    })
  })

  it('answers 400 to a reference sent without its secret', async () => {
    const feedback = await runFeedback()
    const code = await codeOfReport(feedback)
    const answer = await feedback.send('/v1/deletions', { method: 'POST', body: { schema: 1, code: code.slice(0, -27) } })
    await feedback.stop()
    expect({ status: answer.status, body: answer.body }).toEqual({
      status: 400,
      body: { schema: 1, code: 'member-invalid', member: 'code' },
    })
  })

  it('never shows the operator the digest of a deletion key', async () => {
    const feedback = await runFeedback()
    await codeOfReport(feedback)
    const answer = await feedback.send('/v1/operator/export?kind=reports')
    await feedback.stop()
    expect((answer.body as { readonly records: readonly object[] }).records.filter((record) => 'keyDigest' in record)).toEqual([])
  })
})
