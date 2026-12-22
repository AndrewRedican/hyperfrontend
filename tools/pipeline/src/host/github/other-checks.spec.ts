import type { OtherCheck } from '../../run-state/other-checks'
import type { FetchLike } from './api'
import type { ReadOtherChecks } from './other-checks'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import {
  RECORDED_COMMIT,
  RECORDED_OWN_RUN,
  RECORDED_PREVIEW_CHECK_RUNS,
  RECORDED_PREVIEW_SUITE,
  RECORDED_RUNS,
  RECORDED_SCANNING_CHECK_RUNS,
  RECORDED_SCANNING_SUITE,
  RECORDED_STATUS,
  RECORDED_SUITES,
} from './__test-utils__/recorded-other-checks'
import { githubOtherChecks } from './other-checks'

const ENV = { GITHUB_TOKEN: 't0k', GITHUB_REPOSITORY: 'o/r' }

const API = 'https://api.github.com/repos/o/r'

/** A commit of the cases that are not the recorded one, and the run that asks about it. */
const COMMIT = 'abc'
const OWN_RUN = '42'

/** A workflow run as the cases list it. */
interface CaseRun {
  /** The run's id. */
  readonly id: number
  /** The workflow's name, where it has one. */
  readonly name?: string | null
  /** The workflow's file. */
  readonly path: string
  /** How far the run is. */
  readonly status: string
  /** What it concluded as. */
  readonly conclusion: string | null
}

/** A check suite as the cases list it, with the check runs it holds. */
interface CaseSuite {
  /** The suite's id. */
  readonly id: number
  /** The slug of its app, or null for a suite without one. */
  readonly app: string | null
  /** Its check runs, as `[name, status, conclusion]`. */
  readonly checkRuns: readonly (readonly [string, string, string | null])[]
}

/** What a commit of the cases holds. */
interface CaseCommit {
  /** The workflow runs on it. */
  readonly runs?: readonly CaseRun[]
  /** Its check suites. */
  readonly suites?: readonly CaseSuite[]
  /** Its statuses, as `[context, state]`. */
  readonly statuses?: readonly (readonly [string, string])[]
}

/**
 * The address of the runs on a commit.
 *
 * @param commit - Whose answer is asked for
 * @returns The address the reader asks
 */
function runsUrl(commit: string): string {
  return `${API}/actions/runs?head_sha=${commit}&per_page=100`
}

/**
 * The address of the check suites of a commit.
 *
 * @param commit - Whose answer is asked for
 * @returns The address the reader asks
 */
function suitesUrl(commit: string): string {
  return `${API}/commits/${commit}/check-suites?per_page=100`
}

/**
 * The address of the check runs of a suite.
 *
 * @param suite - The suite's id
 * @returns The address the reader asks
 */
function checkRunsUrl(suite: number): string {
  return `${API}/check-suites/${suite}/check-runs?per_page=100`
}

/**
 * The address of the combined status of a commit.
 *
 * @param commit - Whose answer is asked for
 * @returns The address the reader asks
 */
function statusUrl(commit: string): string {
  return `${API}/commits/${commit}/status?per_page=100`
}

/** What the host answered about the recorded commit, by address. */
const RECORDED: Readonly<Record<string, unknown>> = {
  [runsUrl(RECORDED_COMMIT)]: RECORDED_RUNS,
  [suitesUrl(RECORDED_COMMIT)]: RECORDED_SUITES,
  [checkRunsUrl(RECORDED_PREVIEW_SUITE)]: RECORDED_PREVIEW_CHECK_RUNS,
  [checkRunsUrl(RECORDED_SCANNING_SUITE)]: RECORDED_SCANNING_CHECK_RUNS,
  [statusUrl(RECORDED_COMMIT)]: RECORDED_STATUS,
}

/** The pipeline's own run on the commit of the cases. */
const OWN: CaseRun = { id: 42, name: 'pr', path: '.github/workflows/ci-pr.yml', status: 'in_progress', conclusion: null }

/**
 * What the host answers about the commit of the cases, by address.
 *
 * @param commit - What the commit holds
 * @returns The answer of each address the reader asks
 */
function answersOf(commit: CaseCommit): Record<string, unknown> {
  const { runs = [OWN], suites = [], statuses = [] } = commit
  const answers: Record<string, unknown> = {
    [runsUrl(COMMIT)]: { workflow_runs: runs.map((run) => ({ ...run, html_url: `https://github.com/o/r/actions/runs/${run.id}` })) },
    [suitesUrl(COMMIT)]: {
      check_suites: suites.map(({ id, app, checkRuns }) => ({
        id,
        app: app === null ? null : { slug: app },
        latest_check_runs_count: checkRuns.length,
      })),
    },
    [statusUrl(COMMIT)]: { statuses: statuses.map(([context, state]) => ({ context, state, target_url: null })) },
  }
  for (const { id, checkRuns } of suites)
    answers[checkRunsUrl(id)] = {
      check_runs: checkRuns.map(([name, status, conclusion]) => ({
        name,
        status,
        conclusion,
        html_url: `https://github.com/o/r/runs/${id}`,
      })),
    }
  return answers
}

/**
 * A host that answers by address and remembers what it was asked.
 *
 * @param answers - The body of each address; any other is not found
 * @param failing - The status of each address that fails
 * @returns The request function, the addresses it was asked and the authorization of each request
 */
function hostOf(
  answers: Readonly<Record<string, unknown>>,
  failing: Readonly<Record<string, number>> = {}
): { request: FetchLike; asked: string[]; authorized: string[] } {
  const asked: string[] = []
  const authorized: string[] = []
  return {
    asked,
    authorized,
    request: async (url, init) => {
      asked.push(url)
      authorized.push(init.headers['authorization'] ?? '')
      const status = failing[url] ?? (url in answers ? 200 : 404)
      return { ok: status < 300, status, text: async () => stringify(answers[url]) }
    },
  }
}

/**
 * The reader of a host, which the cases expect to be there.
 *
 * @param request - The request function
 * @returns What reads the checks of a commit through it
 */
function readerOf(request: FetchLike): ReadOtherChecks {
  const read = githubOtherChecks(ENV, request)
  if (read === null) throw new Error('no reader')
  return read
}

/**
 * What the reader answers about the commit of the cases.
 *
 * @param commit - What the commit holds
 * @returns The checks, each as its name, who reported it and what it is
 */
async function checksOf(commit: CaseCommit): Promise<string[]> {
  const checks = await readerOf(hostOf(answersOf(commit)).request)(COMMIT, OWN_RUN)
  return checks.map((check) => `${check.name} (${check.from}): ${check.outcome ?? check.state}`)
}

describe('githubOtherChecks', () => {
  it.each([
    ['token', { GITHUB_REPOSITORY: 'o/r' }],
    ['repository', { GITHUB_TOKEN: 't0k' }],
  ])('answers no reader without the %s', (_missing, env) => {
    expect(githubOtherChecks(env, hostOf({}).request)).toBeNull()
  })

  it('reads the recorded commit as the checks others reported on it, none of them of the run that asks', async () => {
    const expected: OtherCheck[] = [
      {
        name: 'security',
        from: 'workflow',
        state: 'ended',
        outcome: 'success',
        url: 'https://github.com/o/r/actions/runs/50927119076',
        awaited: true,
      },
      {
        name: 'cla',
        from: 'workflow',
        state: 'ended',
        outcome: 'failure',
        url: 'https://github.com/o/r/actions/runs/50927119000',
        awaited: true,
      },
      {
        name: 'Vercel Preview Comments',
        from: 'vercel',
        state: 'ended',
        outcome: 'success',
        url: 'https://github.com/o/r/runs/157211893671',
        awaited: true,
      },
      {
        name: 'CodeQL',
        from: 'github-advanced-security',
        state: 'ended',
        outcome: 'failure',
        url: 'https://github.com/o/r/runs/157212685730',
        awaited: true,
      },
      {
        name: 'Vercel',
        from: 'status',
        state: 'ended',
        outcome: 'success',
        url: 'https://vercel.com/hyperfrontend/docs-site/9SUXaXERDoAT1Qxt49cUj757mUni',
        awaited: false,
      },
    ]
    expect(await readerOf(hostOf(RECORDED).request)(RECORDED_COMMIT, RECORDED_OWN_RUN)).toEqual(expected)
  })

  it('asks for the runs, the suites, the check runs of each suite of another app that holds any, and the statuses', async () => {
    const host = hostOf(RECORDED)
    await readerOf(host.request)(RECORDED_COMMIT, RECORDED_OWN_RUN)
    expect(host.asked).toEqual([
      runsUrl(RECORDED_COMMIT),
      suitesUrl(RECORDED_COMMIT),
      checkRunsUrl(RECORDED_PREVIEW_SUITE),
      checkRunsUrl(RECORDED_SCANNING_SUITE),
      statusUrl(RECORDED_COMMIT),
    ])
  })

  it('sends the token with every request', async () => {
    const host = hostOf(RECORDED)
    await readerOf(host.request)(RECORDED_COMMIT, RECORDED_OWN_RUN)
    expect(host.authorized.filter((authorization) => authorization !== 'Bearer t0k')).toEqual([])
  })

  it('leaves out every run of the workflow of the run that asks: an earlier run of the pipeline is no other check', async () => {
    const earlier: CaseRun = { ...OWN, id: 41, status: 'completed', conclusion: 'failure' }
    expect(await checksOf({ runs: [OWN, earlier] })).toEqual([])
  })

  it('leaves out only the run that asks where the list does not hold it', async () => {
    const earlier: CaseRun = { ...OWN, id: 41, status: 'completed', conclusion: 'failure' }
    expect(await checksOf({ runs: [earlier] })).toEqual(['pr (workflow): failure'])
  })

  it('keeps the newest run of each other workflow, wherever the list holds it', async () => {
    const scan: CaseRun = {
      id: 50,
      name: 'security',
      path: '.github/workflows/security-scan.yml',
      status: 'completed',
      conclusion: 'failure',
    }
    const runs = [OWN, scan, { ...scan, id: 52, conclusion: 'success' }, { ...scan, id: 51, conclusion: 'cancelled' }]
    expect(await checksOf({ runs })).toEqual(['security (workflow): success'])
  })

  it('reports nothing of a workflow whose newest run was skipped, whatever an earlier one concluded', async () => {
    const review: CaseRun = { id: 50, name: 'review', path: '.github/workflows/review.yml', status: 'completed', conclusion: 'failure' }
    expect(await checksOf({ runs: [OWN, { ...review, id: 51, conclusion: 'skipped' }, review] })).toEqual([])
  })

  it('names a workflow run that has no name by its file', async () => {
    const unnamed: CaseRun = { id: 50, name: null, path: '.github/workflows/cla.yml', status: 'completed', conclusion: 'success' }
    expect(await checksOf({ runs: [OWN, unnamed] })).toEqual(['.github/workflows/cla.yml (workflow): success'])
  })

  it.each([
    ['completed', 'success', 'success'],
    ['completed', 'neutral', 'success'],
    ['completed', 'failure', 'failure'],
    ['completed', 'timed_out', 'failure'],
    ['completed', 'action_required', 'failure'],
    ['completed', 'startup_failure', 'failure'],
    ['completed', null, 'failure'],
    ['completed', 'cancelled', 'cancelled'],
    ['queued', null, 'running'],
    ['in_progress', null, 'running'],
    ['waiting', null, 'running'],
    ['pending', null, 'running'],
  ])('reads a check run that is %s with the conclusion %s as %s', async (status, conclusion, expected) => {
    expect(await checksOf({ suites: [{ id: 7, app: 'scanner', checkRuns: [['scan', status, conclusion]] }] })).toEqual([
      `scan (scanner): ${expected}`,
    ])
  })

  it.each(['skipped', 'stale'])('reports nothing of a check run concluded %s', async (conclusion) => {
    expect(await checksOf({ suites: [{ id: 7, app: 'scanner', checkRuns: [['scan', 'completed', conclusion]] }] })).toEqual([])
  })

  it('waits for a workflow run and a check run still running, and never for a pending status', async () => {
    const scan: CaseRun = { id: 50, name: 'security', path: '.github/workflows/security-scan.yml', status: 'in_progress', conclusion: null }
    const read = readerOf(
      hostOf(
        answersOf({
          runs: [OWN, scan],
          suites: [{ id: 7, app: 'scanner', checkRuns: [['scan', 'queued', null]] }],
          statuses: [['license/cla', 'pending']],
        })
      ).request
    )
    expect((await read(COMMIT, OWN_RUN)).map((check) => [check.name, check.state, check.awaited])).toEqual([
      ['security', 'running', true],
      ['scan', 'running', true],
      ['license/cla', 'running', false],
    ])
  })

  it('reads no check run of the suites of the app that runs the workflows', async () => {
    const host = hostOf(answersOf({ suites: [{ id: 7, app: 'github-actions', checkRuns: [['pipeline plan', 'completed', 'failure']] }] }))
    await readerOf(host.request)(COMMIT, OWN_RUN)
    expect(host.asked).toEqual([runsUrl(COMMIT), suitesUrl(COMMIT), statusUrl(COMMIT)])
  })

  it('reads the check runs of a suite that names no app', async () => {
    expect(await checksOf({ suites: [{ id: 7, app: null, checkRuns: [['scan', 'completed', 'success']] }] })).toEqual([
      'scan (app): success',
    ])
  })

  it.each([
    ['success', 'success'],
    ['failure', 'failure'],
    ['error', 'failure'],
    ['pending', 'running'],
  ])('reads a status that is %s as %s', async (state, expected) => {
    expect(await checksOf({ statuses: [['license/cla', state]] })).toEqual([`license/cla (status): ${expected}`])
  })

  it('rejects with what the host answered a request that failed, and asks nothing more', async () => {
    const host = hostOf(RECORDED, { [suitesUrl(RECORDED_COMMIT)]: 403 })
    const error: unknown = await readerOf(host.request)(RECORDED_COMMIT, RECORDED_OWN_RUN).catch((reason: unknown) => reason)
    expect({ error, asked: host.asked }).toEqual({
      error: expect.objectContaining({ message: `GET ${suitesUrl(RECORDED_COMMIT)} answered 403`, kind: 'refused' }),
      asked: [runsUrl(RECORDED_COMMIT), suitesUrl(RECORDED_COMMIT)],
    })
  })
})
