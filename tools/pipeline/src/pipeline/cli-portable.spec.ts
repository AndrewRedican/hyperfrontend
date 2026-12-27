import type { Environment, Plan, PortableOutputs, RunResults } from './model'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { LIBRARIES, runPipeline } from './__test-utils__/command-line'

/** What the task of the plan runs: it records one output where the leg tells it to. */
const RECORDS = [
  "const { mkdirSync, writeFileSync } = require('node:fs')",
  "const directory = process.env['HF_PIPELINE_PORTABLE']",
  'mkdirSync(directory, { recursive: true })',
  "writeFileSync(`${directory}/widget.json`, JSON.stringify({ 'index.mjs': 'aa' }))",
].join('\n')

/** A plan of one chain on Linux: the first library's build, which records an output. */
const PLAN: Plan = {
  base: 'abc',
  head: null,
  mode: 'affected',
  main: false,
  targets: ['build'],
  drift: [],
  chains: [
    {
      project: 'lib-a',
      environment: 'linux',
      order: 0,
      tasks: [
        {
          id: 'lib-a:build',
          project: 'lib-a',
          target: 'build',
          environment: 'linux',
          needs: [],
          weight: 'light',
          reasons: [],
          command: ['node', '-e', RECORDS],
          env: {},
        },
      ],
    },
  ],
  skipped: [],
  environments: ['linux'],
}

/**
 * What a leg left whose build recorded an output.
 *
 * @param environment - The leg
 * @param portable - What its build recorded
 * @returns The results of a run that ended
 */
function built(environment: Environment, portable: PortableOutputs): RunResults {
  return {
    environment,
    base: 'abc',
    head: null,
    mode: 'affected',
    startedAt: 1000,
    endedAt: 2000,
    durationMs: 1000,
    complete: true,
    tasks: [
      {
        id: 'lib-a:build',
        project: 'lib-a',
        target: 'build',
        environment,
        reasons: [],
        outcome: 'success',
        exitCode: 0,
        detail: null,
        startedAt: 1000,
        endedAt: 1400,
        durationMs: 400,
        log: null,
        portable,
      },
    ],
  }
}

const leg = useTempDir({ prefix: 'pipeline-portable-leg-', tree: { ...LIBRARIES, '.hf/pipeline/plan.json': PLAN } })

const agreeing = useTempDir({
  prefix: 'pipeline-portable-same-',
  tree: {
    ...LIBRARIES,
    '.hf/pipeline/results-linux.json': built('linux', { widget: { 'index.mjs': 'aa' } }),
    '.hf/pipeline/results-windows.json': built('windows', { widget: { 'index.mjs': 'aa' } }),
  },
})

const differing = useTempDir({
  prefix: 'pipeline-portable-other-',
  tree: {
    ...LIBRARIES,
    '.hf/pipeline/results-linux.json': built('linux', { widget: { 'index.mjs': 'aa' } }),
    '.hf/pipeline/results-windows.json': built('windows', { widget: { 'index.mjs': 'ff' } }),
  },
})

describe('pipeline run', () => {
  it("keeps in a task's result what the task recorded where the leg told it to", () => {
    runPipeline(leg.path, ['run', '--environment', 'linux'])
    const results = parse(readFileSync(join(leg.path, '.hf', 'pipeline', 'results-linux.json'), 'utf8')) as RunResults
    expect(results.tasks.map((task) => [task.id, task.outcome, task.portable])).toEqual([
      ['lib-a:build', 'success', { widget: { 'index.mjs': 'aa' } }],
    ])
  })
})

describe('pipeline portable', () => {
  it('passes legs that built the same bytes', () => {
    const { status, stdout } = runPipeline(agreeing.path, ['portable'])
    expect({ status, stdout }).toEqual({ status: 0, stdout: 'lib-a:build widget: 1 files, the same bytes on linux, windows\n' })
  })

  it('leaves what the comparison came to for the step that ends the attempt', () => {
    runPipeline(differing.path, ['portable'])
    expect(parse(readFileSync(join(differing.path, '.hf', 'pipeline', 'portable.json'), 'utf8'))).toEqual({
      passed: false,
      compared: 1,
      startedAt: expect.any(Number),
      endedAt: expect.any(Number),
    })
  })

  it('fails legs that built other bytes, naming the file', () => {
    const { status, stdout } = runPipeline(differing.path, ['portable'])
    expect({ status, stdout }).toEqual({
      status: 1,
      stdout: 'lib-a:build widget: not the same bytes on linux, windows\n  index.mjs: linux aa, windows ff\n',
    })
  })
})
