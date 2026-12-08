import type { Plan, PlanTask } from './model'
import { after as afterAll } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createPipelineWorkspace, modified } from './__test-utils__/workspace'
import { createPlan } from './plan'

const workspace = createPipelineWorkspace()
const { graph } = workspace

afterAll(() => workspace.remove())

/**
 * The chains of a plan as one line each.
 *
 * @param plan - The plan described
 * @returns `<environment> <project>: <targets>` per chain, in scheduling order
 */
function chains(plan: Plan): string[] {
  return plan.chains.map((chain) => `${chain.environment} ${chain.project}: ${chain.tasks.map((task) => task.target).join(' ')}`)
}

/**
 * A planned size task's needs and command.
 *
 * @param plan - The plan holding it
 * @param project - Its library
 * @returns What it waits for and what it runs, or undefined where the plan holds none
 */
function sizeOf(plan: Plan, project: string): Pick<PlanTask, 'needs' | 'command' | 'weight'> | undefined {
  const found = plan.chains.flatMap((chain) => chain.tasks).find((task) => task.id === `${project}:size`)
  return found === undefined ? undefined : { needs: found.needs, command: found.command, weight: found.weight }
}

describe('createPlan with sizes on main', () => {
  it('measures a library statistics holds no measurement of after its publish, which never waits for it', () => {
    const plan = createPlan({
      graph,
      changes: modified('libs/beta/src/index.ts'),
      main: true,
      measured: { builds: true, versions: ['lib-beta'] },
    })
    expect({
      chains: chains(plan),
      size: sizeOf(plan, 'lib-beta'),
      publish: plan.chains[0]?.tasks.find((task) => task.target === 'publish')?.needs,
    }).toEqual({
      chains: [
        'linux lib-beta: typecheck lint test build e2e probe publish size',
        'macos lib-beta: typecheck lint test build e2e',
        'windows lib-beta: typecheck lint test build e2e',
        'linux app-site: typecheck build',
      ],
      size: {
        needs: ['lib-beta:publish'],
        command: ['node', '--import', './libs/workspace/src/hooks/index.ts', 'tools/pipeline/bin/size.ts', 'lib-beta', '--after-publish'],
        weight: 'heavy',
      },
      publish: ['e2e-beta:e2e', 'lib-beta:build', 'lib-beta:lint', 'lib-beta:probe', 'lib-beta:test', 'lib-beta:typecheck'],
    })
  })

  it('measures a library the change does not reach alone, needing nothing', () => {
    const plan = createPlan({
      graph,
      changes: modified('apps/demos/one/src/main.ts'),
      main: true,
      measured: { builds: false, versions: ['lib-beta'] },
    })
    expect({ chain: chains(plan).find((line) => line.includes('lib-beta')), size: sizeOf(plan, 'lib-beta') }).toEqual({
      chain: 'linux lib-beta: size',
      size: {
        needs: [],
        command: ['node', '--import', './libs/workspace/src/hooks/index.ts', 'tools/pipeline/bin/size.ts', 'lib-beta'],
        weight: 'heavy',
      },
    })
  })

  it('measures nothing statistics holds, a project the graph lacks or a library that does not publish', () => {
    const plan = createPlan({
      graph,
      changes: modified('libs/beta/src/index.ts'),
      main: true,
      measured: { builds: false, versions: ['lib-gone', 'lib-testing'] },
    })
    expect(plan.chains.flatMap((chain) => chain.tasks).filter((task) => task.target === 'size')).toEqual([])
  })
})

describe('createPlan with sizes on a pull request', () => {
  it('measures the packed build of each publishable library whose build is planned, on Linux alone', () => {
    const plan = createPlan({
      graph,
      changes: modified('libs/beta/src/index.ts'),
      main: false,
      measured: { builds: true, versions: ['lib-alpha'] },
    })
    expect({ chains: chains(plan), size: sizeOf(plan, 'lib-beta') }).toEqual({
      chains: [
        'linux lib-beta: typecheck lint test build e2e probe size',
        'macos lib-beta: typecheck lint test build e2e',
        'windows lib-beta: typecheck lint test build e2e',
        'linux app-site: typecheck build',
      ],
      size: {
        needs: ['lib-beta:build'],
        command: ['node', '--import', './libs/workspace/src/hooks/index.ts', 'tools/pipeline/bin/size.ts', 'lib-beta', '--local'],
        weight: 'heavy',
      },
    })
  })

  it('measures nothing where the plan does not ask', () => {
    const plan = createPlan({ graph, changes: modified('libs/beta/src/index.ts'), main: false })
    expect(sizeOf(plan, 'lib-beta')).toBeUndefined()
  })
})
