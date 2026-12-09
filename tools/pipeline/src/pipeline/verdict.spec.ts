import type { HostJob } from '@hyperfrontend/forge'
import { describe, expect, it } from '@hyperfrontend/testing'
import { verdictOf } from './verdict'

/**
 * A needed job.
 *
 * @param name - Its name
 * @param outcome - How it ended
 * @returns The job, ended
 */
function job(name: string, outcome: HostJob['outcome']): HostJob {
  return { name, leg: null, state: 'ended', outcome }
}

describe('verdictOf', () => {
  it('passes a run whose needed jobs succeeded or had nothing to do', () => {
    expect(verdictOf([job('plan', 'success'), job('environment', 'skipped')], ['plan', 'environment'])).toEqual({
      passed: true,
      lines: ['Every job the run needs passed: plan, environment'],
    })
  })

  it('fails a run for each needed job that failed, was cancelled, has not ended or is not there', () => {
    const jobs: HostJob[] = [
      job('plan', 'failure'),
      job('environment', 'cancelled'),
      { name: 'budget', leg: null, state: 'running', outcome: null },
      job('odd', null),
    ]
    expect(verdictOf(jobs, ['plan', 'environment', 'budget', 'odd', 'missing'])).toEqual({
      passed: false,
      lines: [
        'plan ended failure',
        'environment ended cancelled',
        'budget has not ended',
        'odd ended without an outcome',
        'missing is not among the jobs the run needs',
      ],
    })
  })
})
