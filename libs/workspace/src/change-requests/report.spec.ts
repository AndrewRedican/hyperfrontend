import { describe, expect, it } from '@hyperfrontend/testing'
import { attemptOf, headerOf, legOf, summaryOf, taskOf } from './__test-utils__/runs'
import { createReport, exitOf, isOver, runLine } from './report'

/** A plan of two chains on two legs. */
const PLANNED = { mode: 'affected' as const, main: false, legs: ['linux', 'windows'], chains: 2, tasks: 5 }

/**
 * The lines a report printed of the states it was given in turn.
 *
 * @param states - The attempt as it changed
 * @returns Every line the report printed, in order
 */
function linesOf(...states: Parameters<typeof attemptOf>[0][]): string[] {
  const lines: string[] = []
  const report = createReport((line) => void lines.push(line))
  for (const state of states) report.update(attemptOf(state))
  return lines
}

describe('runLine', () => {
  it('names the run by its page, its kind and its attempt', () => {
    expect(runLine(summaryOf({ kind: 'change', change: '42', attempt: 2 }))).toBe('run https://ci.example.com/runs/7 (change, attempt 2)')
  })

  it('names a run without a page by its id', () => {
    expect(runLine(summaryOf({ url: null }))).toBe('run 7 (main, attempt 1)')
  })
})

describe('isOver', () => {
  it.each([
    ['opened', false],
    ['planned', false],
    ['running', false],
    ['ended', true],
    ['abandoned', true],
  ] as const)('answers %s as %s', (status, over) => {
    expect(isOver(attemptOf({ status }))).toBe(over)
  })
})

describe('exitOf', () => {
  it.each([
    ['ended', 'success', 0],
    ['ended', 'failure', 1],
    ['ended', 'cancelled', 1],
    ['ended', 'incomplete', 1],
    ['abandoned', 'incomplete', 1],
  ] as const)('answers an attempt %s as %s with %s', (status, outcome, code) => {
    expect(exitOf(attemptOf({ status, outcome }))).toBe(code)
  })
})

describe('createReport', () => {
  it('says the attempt is planning until its plan is written', () => {
    expect(linesOf({}, {})).toEqual(['planning'])
  })

  it('says how large the plan is once it is written', () => {
    expect(linesOf({}, { planned: PLANNED })).toEqual(['planning', '2 chains, 5 tasks on linux, windows'])
  })

  it('says when a leg starts and how it ended, with the page of its job', () => {
    expect(
      linesOf(
        { planned: PLANNED, legs: [legOf('linux', undefined, 'https://ci.example.com/jobs/3')] },
        { planned: PLANNED, legs: [legOf('linux', { outcome: 'failure', endedAt: 91_000 }, 'https://ci.example.com/jobs/3')] }
      )
    ).toEqual([
      '2 chains, 5 tasks on linux, windows',
      'linux started https://ci.example.com/jobs/3',
      'linux failure in 1m 30s https://ci.example.com/jobs/3',
    ])
  })

  it('says each task that ended other than in success, once, with its detail when it has one', () => {
    const tasks = {
      linux: [taskOf('app:test', 'failure'), taskOf('app:lint', 'success'), taskOf('app:build', 'skipped', 'a prerequisite failed')],
    }
    expect(linesOf({ planned: PLANNED, legs: [legOf('linux')], tasks }, { planned: PLANNED, legs: [legOf('linux')], tasks })).toEqual([
      '2 chains, 5 tasks on linux, windows',
      'linux started',
      'linux app:test failure',
      'linux app:build skipped: a prerequisite failed',
    ])
  })

  it('says how the attempt ended, with its counts and its page', () => {
    const lines: string[] = []
    createReport((line) => void lines.push(line)).end(
      attemptOf({
        status: 'ended',
        outcome: 'failure',
        tasks: {
          linux: [
            taskOf('a:test', 'success'),
            taskOf('a:lint', 'failure'),
            { id: 'a:build', state: 'running', startedAt: 1, conflict: false },
          ],
          windows: [taskOf('a:test', 'skipped'), taskOf('a:e2e', 'cancelled'), taskOf('b:test', 'success')],
        },
      })
    )
    expect(lines).toEqual(['failure: 2 succeeded, 1 failed, 1 skipped, 1 cancelled', 'https://ci.example.com/runs/7'])
  })

  it('leaves the page out of the end of an attempt that has none', () => {
    const lines: string[] = []
    createReport((line) => void lines.push(line)).end(
      attemptOf({ status: 'abandoned', outcome: 'incomplete', header: headerOf({ url: null }) })
    )
    expect(lines).toEqual(['incomplete: 0 succeeded, 0 failed, 0 skipped, 0 cancelled'])
  })
})
