import { describe, expect, it } from '@hyperfrontend/testing'
import { COMMIT, NOW, RUN_PAGES } from '../../__test-utils__/documents'
import { WORKFLOWS } from '../../__test-utils__/run'
import { REPOSITORY_ID, workflowRun } from './__test-utils__/deliveries'
import { attemptOf, queuedRunOf } from './delivery'

describe('queuedRunOf', () => {
  it('describes a run a pull request queued', () => {
    expect(queuedRunOf(workflowRun(9001), 'ci', `${REPOSITORY_ID}`)).toEqual({
      ref: { host: 'ci', run: '9001', attempt: 1 },
      commit: COMMIT,
      branch: 'count-reads',
      change: { id: '218', title: 'Count reads by address', branch: 'count-reads' },
      trigger: 'change',
      workflow: WORKFLOWS[0],
      url: `${RUN_PAGES}9001`,
      actor: 'octocat',
      queuedAt: NOW,
    })
  })

  it.each([
    ['push', 'push'],
    ['workflow_dispatch', 'manual'],
    ['schedule', 'schedule'],
    ['repository_dispatch', 'other'],
    ['constructor', 'other'],
  ])('names the trigger of a run the event %s started %s', (event, trigger) => {
    expect(queuedRunOf(workflowRun(9001, { event }), 'ci', `${REPOSITORY_ID}`).trigger).toBe(trigger)
  })

  it.each([
    ['no list of pull requests', null],
    ['an empty list', []],
    ['only one whose base is another repository', [{ number: 7, base: { repo: { id: 99 } } }]],
    ['one with no base', [{ number: 7 }]],
  ])('names no change request for %s', (_title, pullRequests) => {
    expect(queuedRunOf(workflowRun(9001, { pull_requests: pullRequests }), 'ci', `${REPOSITORY_ID}`).change).toBeNull()
  })

  it('names the first change request whose base is the repository, past one of another repository', () => {
    const pullRequests = [
      { number: 7, base: { repo: { id: 99 } } },
      { number: 218, base: { repo: { id: REPOSITORY_ID } } },
    ]
    expect(queuedRunOf(workflowRun(9001, { pull_requests: pullRequests }), 'ci', `${REPOSITORY_ID}`).change?.id).toBe('218')
  })

  it('names no actor where the host names none', () => {
    expect(queuedRunOf(workflowRun(9001, { triggering_actor: null }), 'ci', `${REPOSITORY_ID}`).actor).toBeNull()
  })

  it('takes when this try started, not when the first did', () => {
    const run = workflowRun(9001, { run_attempt: 2, created_at: '2025-12-01T00:00:00Z', run_started_at: '2025-12-06T05:46:40.000Z' })
    expect(queuedRunOf(run, 'ci', `${REPOSITORY_ID}`).queuedAt).toBe(Date.parse('2025-12-06T05:46:40.000Z'))
  })
})

describe('attemptOf', () => {
  it('reads the attempt of a try', () => {
    expect(attemptOf({ id: 9001, run_attempt: 3 }, 'ci')).toEqual({ host: 'ci', run: '9001', attempt: 3 })
  })
})
