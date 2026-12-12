import type { Plan, RunResults } from './model'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { LIBRARIES, runPipeline } from './__test-utils__/command-line'

/** A plan of one chain on Linux: the first library's lint. */
const PLAN: Plan = {
  base: 'abc',
  head: null,
  mode: 'affected',
  main: false,
  targets: ['lint'],
  drift: [],
  chains: [
    {
      project: 'lib-a',
      environment: 'linux',
      order: 0,
      tasks: [
        {
          id: 'lib-a:lint',
          project: 'lib-a',
          target: 'lint',
          environment: 'linux',
          needs: [],
          weight: 'light',
          reasons: [],
          command: ['node', '-e', ''],
          env: {},
        },
      ],
    },
  ],
  skipped: [],
  environments: ['linux'],
}

/** What a run left when its job was stopped: the lint of the first library ended, its build running. */
const STOPPED: RunResults = {
  environment: 'linux',
  base: 'abc',
  head: null,
  mode: 'affected',
  startedAt: 1000,
  endedAt: 2000,
  durationMs: 1000,
  complete: false,
  tasks: [
    {
      id: 'lib-a:lint',
      project: 'lib-a',
      target: 'lint',
      environment: 'linux',
      reasons: [],
      outcome: 'success',
      exitCode: 0,
      detail: null,
      startedAt: 1000,
      endedAt: 1400,
      durationMs: 400,
      log: null,
    },
  ],
  running: [{ id: 'lib-a:build', project: 'lib-a', target: 'build', environment: 'linux', reasons: [], startedAt: 1500 }],
}

const fixture = useTempDir({
  prefix: 'pipeline-leg-',
  tree: {
    ...LIBRARIES,
    '.hf/pipeline/plan.json': PLAN,
    '.hf/pipeline/stopped.json': STOPPED,
    '.hf/pipeline/logs/lib-a__build.log': 'so far\n',
  },
})

describe('pipeline run', () => {
  it('says how many tasks it runs at once, and how many of them heavy, before anything starts', () => {
    const run = runPipeline(fixture.path, ['run', '--environment', 'linux', '--parallel', '3', '--heavy', '1'])
    expect(run.stdout.split(/\r?\n/).slice(0, 2)).toEqual(['linux: 3 tasks at once, 1 of them heavy', '▶ lib-a:lint'])
  })
})

describe('pipeline finalize', () => {
  it('ends in the results file the tasks a stopped run was running, as cancelled from their start and with the log each left', () => {
    runPipeline(fixture.path, ['finalize', '--environment', 'linux', '--results', '.hf/pipeline/stopped.json'])
    const settled = parse(readFileSync(join(fixture.path, '.hf', 'pipeline', 'stopped.json'), 'utf8')) as RunResults
    expect({
      complete: settled.complete,
      running: settled.running,
      tasks: settled.tasks.map((task) => [task.id, task.outcome, task.detail, task.startedAt, task.log]),
    }).toEqual({
      complete: false,
      running: [],
      tasks: [
        ['lib-a:lint', 'success', null, 1000, null],
        ['lib-a:build', 'cancelled', 'did not end: the job was stopped', 1500, '.hf/pipeline/logs/lib-a__build.log'],
      ],
    })
  })

  it('shows the stopped task as cancelled in the summary of the run that did not end', () => {
    const { stdout } = runPipeline(fixture.path, ['finalize', '--environment', 'linux', '--results', '.hf/pipeline/stopped.json'])
    expect(stdout).toContain('did not end: the job was stopped |')
  })
})
