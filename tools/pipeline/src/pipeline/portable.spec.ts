import type { RunOutcome } from './execute'
import type { Environment, PortableOutputs, RunResults, TaskResult } from './model'
import type { PortableRecord } from './portable'
import { join } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { comparePortable, PORTABLE_VARIABLE, portablePathOf, portableRecords, withPortable } from './portable'

/** A task that succeeded with nothing measured. */
const SUCCEEDED: RunOutcome = { outcome: 'success', exitCode: 0, log: null, detail: null }

/** The widget as Linux built it. */
const WIDGET = { 'index.cjs': 'aa', 'index.mjs': 'bb' }

/**
 * A task's result in a leg's results.
 *
 * @param id - The task, as `<project>:<target>`
 * @param more - What the result holds besides
 * @returns The result, ended with success
 */
function task(id: string, more: Partial<TaskResult> = {}): TaskResult {
  const [project = '', target = ''] = id.split(':')
  return {
    id,
    project,
    target,
    environment: 'linux',
    reasons: [],
    outcome: 'success',
    exitCode: 0,
    detail: null,
    startedAt: 0,
    endedAt: 1,
    durationMs: 1,
    log: null,
    ...more,
  }
}

/**
 * What a leg left.
 *
 * @param environment - Which leg left them
 * @param tasks - Its tasks' results
 * @returns The results of a run that ended
 */
function leg(environment: Environment, tasks: readonly TaskResult[]): RunResults {
  return { environment, base: 'abc', head: null, mode: 'affected', startedAt: 0, endedAt: 1, durationMs: 1, complete: true, tasks }
}

/**
 * A task's result that keeps the outcome of an earlier run.
 *
 * @param id - The task's id
 * @param run - The run it really ran in, or null for a run on this machine
 * @returns The result, inherited
 */
function inherited(id: string, run: number | null): TaskResult {
  return task(id, { inherited: { run, attempt: 1, sha: null, url: null, tree: 'tree', node: 'v24.0.0', endedAt: 1 } })
}

/**
 * A record of the widget.
 *
 * @param environment - The leg that built it
 * @param digests - The digest of each of its files
 * @returns The record, of the features e2e task
 */
function widget(environment: Environment, digests: Readonly<Record<string, string>>): PortableRecord {
  return { environment, task: 'e2e-lib-features:e2e', name: 'widget', digests }
}

const fixture = useTempDir({
  prefix: 'pipeline-portable-',
  tree: {
    'recorded/widget.json': WIDGET,
    'recorded/another.json': { 'main.js': 'cc' },
    'recorded/notes.txt': 'not a record\n',
    'empty/notes.txt': 'not a record\n',
  },
})

describe('portablePathOf', () => {
  it('names the directory of a task as its log is named', () => {
    expect(portablePathOf('e2e-lib-features:e2e', '.hf/pipeline/portable')).toBe('.hf/pipeline/portable/e2e-lib-features__e2e')
  })

  it('is handed to a task under a variable of the pipeline', () => {
    expect(PORTABLE_VARIABLE).toBe('HF_PIPELINE_PORTABLE')
  })
})

describe('withPortable', () => {
  it('adds every record the task left, by the name of its file', () => {
    expect(withPortable(SUCCEEDED, join(fixture.path, 'recorded'))).toEqual({
      ...SUCCEEDED,
      portable: { another: { 'main.js': 'cc' }, widget: WIDGET },
    })
  })

  it('adds nothing for a task that left no directory', () => {
    expect(withPortable(SUCCEEDED, join(fixture.path, 'absent'))).toBe(SUCCEEDED)
  })

  it('adds nothing for a directory that holds no record', () => {
    expect(withPortable(SUCCEEDED, join(fixture.path, 'empty'))).toBe(SUCCEEDED)
  })

  it('adds nothing for a task that did not succeed', () => {
    const failed: RunOutcome = { ...SUCCEEDED, outcome: 'failure', exitCode: 1 }
    expect(withPortable(failed, join(fixture.path, 'recorded'))).toBe(failed)
  })
})

describe('portableRecords', () => {
  const portable: PortableOutputs = { widget: WIDGET }
  const never = (): Promise<RunResults> => {
    throw createError('nothing is inherited')
  }

  it('takes what the tasks of each leg recorded', async () => {
    const legs = [
      leg('linux', [task('lib-a:build'), task('e2e-lib-features:e2e', { portable })]),
      leg('windows', [task('e2e-lib-features:e2e', { portable })]),
    ]
    expect(await portableRecords(legs, never)).toEqual({ records: [widget('linux', WIDGET), widget('windows', WIDGET)], lines: [] })
  })

  it('takes what an inherited task recorded in the run it really ran in, and nothing else of that run', async () => {
    const asked: string[] = []
    const earlier = leg('windows', [task('e2e-lib-features:e2e', { portable }), task('lib-a:build', { portable: { other: {} } })])
    const { records } = await portableRecords(
      [leg('windows', [inherited('e2e-lib-features:e2e', 7), inherited('lib-b:build', 7), task('lib-a:build')])],
      async (run, environment) => {
        asked.push(`${run} ${environment}`)
        return earlier
      }
    )
    expect({ asked, records }).toEqual({ asked: ['7 windows'], records: [widget('windows', WIDGET)] })
  })

  it('asks no host about a task inherited from a run on this machine', async () => {
    expect(await portableRecords([leg('linux', [inherited('e2e-lib-features:e2e', null)])], never)).toEqual({ records: [], lines: [] })
  })

  it('says which earlier run cannot be read and goes on without it', async () => {
    const legs = [leg('macos', [inherited('e2e-lib-features:e2e', 7)]), leg('linux', [task('e2e-lib-features:e2e', { portable })])]
    expect(
      await portableRecords(legs, async () => {
        throw createError('the run holds no artifact pipeline-results-macos')
      })
    ).toEqual({
      records: [widget('linux', WIDGET)],
      lines: [
        'what run 7 recorded on macos cannot be read, so its tasks are not compared: the run holds no artifact pipeline-results-macos',
      ],
    })
  })
})

describe('comparePortable', () => {
  it('passes with one line when no task recorded anything', () => {
    expect(comparePortable([])).toEqual({
      passed: true,
      compared: 0,
      lines: ['No task recorded an output that must be the same on every platform'],
    })
  })

  it('passes an output every leg built to the same bytes', () => {
    expect(comparePortable([widget('linux', WIDGET), widget('windows', WIDGET), widget('macos', WIDGET)])).toEqual({
      passed: true,
      compared: 1,
      lines: ['e2e-lib-features:e2e widget: 2 files, the same bytes on linux, windows, macos'],
    })
  })

  it('passes an output one leg alone built, saying there is nothing to compare it with', () => {
    expect(comparePortable([widget('linux', WIDGET)])).toEqual({
      passed: true,
      compared: 0,
      lines: ['e2e-lib-features:e2e widget: only linux built it, so there is nothing to compare'],
    })
  })

  it('fails an output a leg built to other bytes, naming each file that differs and what each leg built', () => {
    expect(comparePortable([widget('linux', WIDGET), widget('windows', { 'index.cjs': 'aa', 'index.mjs': 'ff' })])).toEqual({
      passed: false,
      compared: 1,
      lines: ['e2e-lib-features:e2e widget: not the same bytes on linux, windows', '  index.mjs: linux bb, windows ff'],
    })
  })

  it('fails an output a leg built without one of its files', () => {
    expect(comparePortable([widget('linux', WIDGET), widget('macos', { 'index.cjs': 'aa' })]).lines).toEqual([
      'e2e-lib-features:e2e widget: not the same bytes on linux, macos',
      '  index.mjs: linux bb, macos absent',
    ])
  })

  it('compares each output by itself, in the order of their names', () => {
    const other: PortableRecord = { environment: 'linux', task: 'e2e-lib-builder:e2e', name: 'bundle', digests: { 'a.js': 'aa' } }
    expect(comparePortable([widget('linux', WIDGET), widget('macos', WIDGET), other])).toEqual({
      passed: true,
      compared: 1,
      lines: [
        'e2e-lib-builder:e2e bundle: only linux built it, so there is nothing to compare',
        'e2e-lib-features:e2e widget: 2 files, the same bytes on linux, macos',
      ],
    })
  })
})
