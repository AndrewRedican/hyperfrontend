import type { Running } from '../__test-utils__/run'
import type { OperatorFetch } from './command'
import { before } from 'node:test'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { DAY, KEYS, NOW, runFeedback, SETTINGS } from '../__test-utils__/run'
import { runOperator } from './command'

/** What one run of the command did. */
interface Operated {
  /** The exit code. */
  readonly code: number
  /** The lines it wrote. */
  readonly lines: string[]
}

describe('runOperator', () => {
  let feedback: Running
  let reference: string
  before(async () => {
    feedback = await runFeedback()
    await feedback.send('/v1/ratings', { method: 'POST', body: { schema: 1, question: 'satisfaction', stars: 4 } })
    await feedback.send('/v1/ratings', {
      method: 'POST',
      body: { schema: 1, question: 'usefulness', surface: '/docs/libraries/forge', stars: 2 },
    })
    const answer = await feedback.send('/v1/reports', {
      method: 'POST',
      body: { schema: 1, kind: 'problem', surface: '/docs/libraries/forge', text: 'Broken\u202e link', contact: 'reader@example.org' },
    })
    reference = (answer.body as { reference: string }).reference
    feedback.clock.now = NOW + DAY
  })

  /**
   * Runs the command against the spec's service.
   *
   * @param argv - The arguments after `operator`.
   * @param env - Variables laid over the port and the key.
   * @param fetcher - The transport; the global `fetch` when omitted.
   * @returns The exit code and the lines.
   */
  async function operate(argv: string[], env: Record<string, string | undefined> = {}, fetcher?: OperatorFetch): Promise<Operated> {
    const lines: string[] = []
    const code = await runOperator(argv, {
      settings: SETTINGS,
      env: { PORT: new URL(feedback.origin).port, FEEDBACK_OPERATOR_KEY: KEYS.operator, ...env },
      now: () => NOW + DAY,
      fetch: fetcher ?? ((url, call) => fetch(url, call)),
      write: (line) => void lines.push(line),
    })
    return { code, lines }
  }

  it('sums up the last week', async () => {
    const { code, lines } = await operate(['summary'])
    expect({ code, lines: lines.slice(0, 4) }).toEqual({
      code: 0,
      lines: ['Feedback from 2026-12-01 00:00 to 2026-12-08 00:00 UTC', '', 'Website satisfaction   4.0 / 5 from 1 rating', '  5★      0'],
    })
  })

  it('narrows a summary to a surface', async () => {
    expect((await operate(['summary', '--surface', '/docs/libraries', '--least', '1'])).lines).toEqual(
      expect.arrayContaining([
        'Pages and reports narrowed to /docs/libraries and the pages below it',
        '   2.0      1   0   1   0   0   0  /docs/libraries/forge',
      ])
    )
  })

  it('reads a day as its start in UTC', async () => {
    expect((await operate(['summary', '--since', '2026-12-06', '--until', '0d'])).lines[0]).toBe(
      'Feedback from 2026-12-06 00:00 to 2026-12-08 00:00 UTC'
    )
  })

  it('ranks the surfaces', async () => {
    expect((await operate(['surfaces', '--order', 'most', '--limit', '5'])).lines).toEqual([
      '  mean      n  1★  2★  3★  4★  5★  page',
      '   2.0      1   0   1   0   0   0  /docs/libraries/forge',
      '1 of 1 pages shown',
      expect.stringContaining('anonymous'),
    ])
  })

  it('lists the reports, a visitor text escaped', async () => {
    expect((await operate(['reports'])).lines).toEqual([
      `${reference}  2026-12-07 00:00  problem    new       /docs/libraries/forge  [contact]`,
      '  Broken\\u{202e} link',
      '1 of 1 shown, newest first',
    ])
  })

  it('shows one report whole', async () => {
    expect((await operate(['show', reference])).lines).toEqual([
      `reference  ${reference}`,
      'received   2026-12-07 00:00 UTC',
      'kind       problem',
      'page       /docs/libraries/forge',
      'status     new',
      'contact    reader@example.org',
      '',
      '  Broken\\u{202e} link',
    ])
  })

  it('sets a report status', async () => {
    expect(await operate(['review', reference, '--status', 'reviewed'])).toEqual({ code: 0, lines: [`${reference} is reviewed`] })
  })

  it('exports every record of a kind as JSON lines that stay JSON and act on no terminal', async () => {
    const { code, lines } = await operate(['export', '--kind', 'reports'])
    expect({ code, escaped: lines[0]?.includes('\\u202e'), parsed: lines.map((line) => parse(line).text) }).toEqual({
      code: 0,
      escaped: true,
      parsed: ['Broken\u202e link'],
    })
  })

  it('exports the ratings when no kind is named', async () => {
    expect((await operate(['export'])).lines).toHaveLength(2)
  })

  it.each([
    ['show', ['show', 'fb-mxci7eo0-1111111111']],
    ['review', ['review', 'fb-mxci7eo0-1111111111', '--status', 'new']],
    ['delete', ['delete', 'fb-mxci7eo0-1111111111']],
    ['summary', ['summary', '--surface', '/admin']],
    ['surfaces', ['surfaces', '--surface', '/admin']],
    ['reports', ['reports', '--status', 'open']],
    ['export', ['export', '--kind', 'everything']],
  ])('writes the refusal of %s and exits 1', async (_case, argv) => {
    const { code, lines } = await operate(argv)
    expect({ code, lines }).toEqual({ code: 1, lines: [expect.stringMatching(/^the feedback service answered (400|404)/)] })
  })

  it('writes the refusal of a wrong key', async () => {
    expect((await operate(['summary'], { FEEDBACK_OPERATOR_KEY: 'a-wrong-key-of-the-operator-of-32-chars' })).lines).toEqual([
      'the feedback service answered 401: {"message":"Unauthorized"}',
    ])
  })

  it('deletes a report', async () => {
    expect((await operate(['delete', reference])).code).toBe(0)
  })

  it.each([
    ['no key', [], { FEEDBACK_OPERATOR_KEY: undefined }, "the operator's key is not in FEEDBACK_OPERATOR_KEY"],
    ['an empty key', ['summary'], { FEEDBACK_OPERATOR_KEY: '' }, "the operator's key is not in FEEDBACK_OPERATOR_KEY"],
    ['no command', [], {}, 'no command was given'],
    ['another command', ['purge'], {}, '"purge" is no command'],
    ['an option of another command', ['summary', '--kind', 'reports'], {}, '"--kind" is no option of this command'],
    ['a word that is no option', ['summary', 'week'], {}, '"week" is no option of this command'],
    ['a time that does not read', ['summary', '--since', 'week'], {}, '"week" is no value of --since'],
    ['a day that does not exist', ['summary', '--since', '2026-02-31'], {}, '"2026-02-31" is no value of --since'],
    ['a limit that is no number', ['surfaces', '--limit', 'all'], {}, '"all" is no value of --limit'],
    ['an empty value', ['reports', '--surface', ''], {}, '"" is no value of --surface'],
    ['a value left out', ['reports', '--surface'], {}, '"" is no value of --surface'],
    ['no reference', ['show'], {}, 'the command needs a reference'],
    ['an option where the reference goes', ['review', '--status', 'new'], {}, 'the command needs a reference'],
  ])('refuses %s with the usage, exiting 64', async (_case, argv, env, mistake) => {
    const { code, lines } = await operate(argv, env)
    expect({ code, first: lines[0], usage: lines[1] }).toEqual({ code: 64, first: mistake, usage: 'usage: operator <command>' })
  })

  it('wants a status for a review, exiting 64', async () => {
    expect(await operate(['review', reference])).toEqual({ code: 64, lines: ['review needs --status'] })
  })

  it.each([
    ['an error', createError('connect ECONNREFUSED 127.0.0.1:1'), 'connect ECONNREFUSED 127.0.0.1:1'],
    ['anything else', 'gone', 'gone'],
  ])('writes a service it cannot reach, thrown as %s, and exits 1', async (_case, thrown, message) => {
    const { code, lines } = await operate(['summary'], {}, async () => Promise.reject(thrown))
    expect({ code, lines }).toEqual({ code: 1, lines: [`the feedback service could not be reached: ${message}`] })
  })

  it('exports page after page, each continuing after the last', async () => {
    const asked: (string | null)[] = []
    const pages = [{ records: [{ n: 1 }], after: '001796601600000-1111111111' }, { records: [{ n: 2 }] }]
    const { lines } = await operate(['export'], {}, async (url) => {
      asked.push(new URL(url).searchParams.get('after'))
      return Response.json({ schema: 1, ...pages[asked.length - 1] })
    })
    expect({ asked, lines }).toEqual({ asked: [null, '001796601600000-1111111111'], lines: ['{"n":1}', '{"n":2}'] })
  })

  it('writes a refusal with no body and no type', async () => {
    expect((await operate(['summary'], {}, async () => new Response(null, { status: 502 }))).lines).toEqual([
      'the feedback service answered 502: {"message":""}',
    ])
  })

  it('calls port 8080 when the environment names none', async () => {
    const called: string[] = []
    await operate(['summary'], { PORT: undefined }, async (url) => {
      called.push(url)
      return Promise.reject(createError('refused'))
    })
    expect(called).toEqual([expect.stringMatching(/^http:\/\/127\.0\.0\.1:8080\/v1\/operator\/summary\?since=/)])
  })
})
