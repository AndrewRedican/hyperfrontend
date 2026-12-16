import type { TaskResult } from './model'
import { describe, expect, it } from '@hyperfrontend/testing'
import { nearLimitLines } from './near-limit'
import { runSummary } from './report'

/** A test task that succeeded with a file and a test close to their limit. */
const TESTED: TaskResult = {
  id: 'lib-a:test',
  project: 'lib-a',
  target: 'test',
  environment: 'windows',
  reasons: [],
  outcome: 'success',
  exitCode: 0,
  detail: null,
  startedAt: 1000,
  endedAt: 301_000,
  durationMs: 300_000,
  log: 'logs/lib-a-test.log',
  nearLimit: [
    { file: 'src/server.spec.ts', test: null, durationMs: 270_000, limitMs: 300_000 },
    { file: 'src/client.spec.ts', test: 'client > reads `name`', durationMs: 8_500, limitMs: 10_000 },
  ],
}

describe('nearLimitLines', () => {
  it('lists each entry under its task with its time, its limit and the part it took', () => {
    expect(nearLimitLines([TESTED])).toEqual([
      '<details><summary>Passed close to a time limit (2)</summary>',
      '',
      '- `lib-a:test` `src/server.spec.ts`: 4m 30s of 5m 0s (90%)',
      "- `lib-a:test` `src/client.spec.ts > client > reads 'name'`: 8.5s of 10s (85%)",
      '',
      '</details>',
      '',
    ])
  })

  it('names the test alone when its spec file is not known', () => {
    const nearLimit = [{ file: null, test: 'client > connects', durationMs: 8_500, limitMs: 10_000 }]
    expect(nearLimitLines([{ ...TESTED, nearLimit }])).toContain('- `lib-a:test` `client > connects`: 8.5s of 10s (85%)')
  })

  it('counts the entries past the twentieth instead of listing them', () => {
    const entries = Array.from({ length: 22 }, (_, index) => ({ file: `src/${index}.spec.ts`, test: null, durationMs: 9, limitMs: 10 }))
    expect(nearLimitLines([{ ...TESTED, nearLimit: entries }]).slice(21, 23)).toEqual([
      '- `lib-a:test` `src/19.spec.ts`: 0s of 0s (90%)',
      '- and 2 more',
    ])
  })

  it('adds nothing when no task came close', () => {
    expect(nearLimitLines([{ ...TESTED, nearLimit: undefined }])).toEqual([])
  })
})

describe('runSummary of a leg whose tests came close to a limit', () => {
  it('names them after the task table', () => {
    const run = {
      environment: 'windows',
      base: 'a',
      head: null,
      mode: 'all',
      startedAt: 0,
      endedAt: 1,
      durationMs: 1,
      complete: true,
    } as const
    expect(runSummary({ ...run, tasks: [TESTED] }, null)).toContain('<details><summary>Passed close to a time limit (2)</summary>')
  })
})
