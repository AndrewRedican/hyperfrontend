import type { Plan, PlanTask } from './model'
import { describe, expect, it } from '@hyperfrontend/testing'
import { taskCommand } from './commands'
import { planCheckOutput } from './live'

/**
 * A task.
 *
 * @param project - The chain's project
 * @param target - What the task runs
 * @param needs - What must succeed first
 * @returns The task, with one reason
 */
function task(project: string, target: string, needs: string[] = []): PlanTask {
  return {
    id: `${project}:${target}`,
    project,
    target,
    environment: 'linux',
    needs,
    weight: target === 'build' ? 'heavy' : 'light',
    reasons: [{ rule: 'changed-input', file: `libs/${project}/src/index.ts`, path: [], message: 'an own file changed' }],
    command: taskCommand(`${project}:${target}`),
    env: {},
  }
}

/** A plan of one chain. */
const PLAN: Plan = {
  base: 'abcdef0123456789',
  head: '0123456789abcdef',
  mode: 'affected',
  main: false,
  targets: ['typecheck', 'build'],
  drift: [],
  chains: [
    { project: 'lib-a', environment: 'linux', order: 0, tasks: [task('lib-a', 'typecheck'), task('lib-a', 'build', ['lib-a:typecheck'])] },
  ],
  skipped: [{ task: 'lib-b:build', reasons: [{ rule: 'unreachable', file: null, path: [], message: 'nothing reaches it' }] }],
  environments: ['linux'],
}

describe('planCheckOutput', () => {
  it('titles the counts and summarises the plan, with nothing a reader would read back', () => {
    expect(planCheckOutput(PLAN)).toEqual({ title: '1 chains, 2 tasks', body: expect.stringMatching(/^## Pipeline plan\n/) })
  })
})
