import type { Plan } from './model'
import { after as afterAll } from 'node:test'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createPipelineWorkspace, modified, PIPELINE_WORKSPACE } from './__test-utils__/workspace'
import { CI_TARGETS, createPlan, TOOLCHAIN_MANIFEST_INPUT } from './plan'

const workspace = createPipelineWorkspace()
const { graph } = workspace

afterAll(() => workspace.remove())

/** The fixture's workspace file, as far as a spec extends it. */
interface FixtureWorkspaceFile {
  /** The named inputs. */
  readonly namedInputs: Readonly<Record<string, readonly string[]>>
  /** The defaults of each target. */
  readonly targetDefaults: Readonly<Record<string, unknown>>
}

/**
 * The chains of a plan as one line each.
 *
 * @param plan - The plan described
 * @returns `<environment> <project>: <targets>` per chain, in scheduling order
 */
function chains(plan: Plan): string[] {
  return plan.chains.map((chain) => `${chain.environment} ${chain.project}: ${chain.tasks.map((task) => task.target).join(' ')}`)
}

describe('createPlan', () => {
  it('selects the pipeline targets by default', () => {
    expect([...CI_TARGETS]).toEqual(['typecheck', 'lint', 'test', 'build', 'e2e'])
  })

  it('plans every task of every project when there is no change set', () => {
    expect(chains(createPlan({ graph, changes: null, main: false }))).toEqual([
      'linux lib-beta: typecheck lint test build e2e probe',
      'macos lib-beta: typecheck lint test build e2e',
      'windows lib-beta: typecheck lint test build e2e',
      'linux lib-alpha: typecheck lint test build e2e probe smoke-floor smoke-major',
      'macos lib-alpha: typecheck lint test build e2e smoke-floor smoke-major',
      'windows lib-alpha: typecheck lint test build e2e smoke-floor smoke-major',
      'linux lib-testing: typecheck lint test build',
      'macos lib-testing: typecheck lint test build',
      'windows lib-testing: typecheck lint test build',
      'linux tool-ling: typecheck lint test',
      'macos tool-ling: typecheck lint test',
      'windows tool-ling: typecheck lint test',
      'linux app-site: typecheck lint build',
      'linux e2e-beta: lint',
      'linux e2e-alpha: lint',
      'linux e2e-orphan: lint e2e',
      'linux demo-one: install typecheck build verify',
      'linux demo-two: install build',
      'linux service-api: typecheck lint test build',
      'linux workspace: lint',
    ])
  })

  it('plans the build of a project whose project:target prerequisite the change selects, after that prerequisite', () => {
    const plan = createPlan({ graph, changes: modified('apps/demos/one/src/main.ts'), main: false })
    expect(
      plan.chains.flatMap((chain) =>
        chain.tasks.map((task) => `${task.id} after ${task.needs.length === 0 ? 'nothing' : task.needs.join(', ')}`)
      )
    ).toEqual([
      'demo-one:install after nothing',
      'demo-one:typecheck after demo-one:install',
      'demo-one:build after demo-one:install, demo-one:typecheck',
      'demo-one:verify after demo-one:build, demo-one:install',
      'demo-two:install after nothing',
      'demo-two:build after demo-one:verify, demo-two:install',
    ])
  })

  it('gives every e2e task the change reaches the build of its library, and no other build', () => {
    expect(chains(createPlan({ graph, changes: modified('libs/testing/src/index.ts'), main: false }))).toEqual([
      'linux lib-alpha: build e2e probe smoke-floor smoke-major',
      'macos lib-alpha: build e2e smoke-floor smoke-major',
      'windows lib-alpha: build e2e smoke-floor smoke-major',
      'linux lib-testing: typecheck lint test build',
      'macos lib-testing: typecheck lint test build',
      'windows lib-testing: typecheck lint test build',
    ])
  })

  it('describes a full plan', () => {
    const plan = createPlan({ graph, changes: null, main: false })
    expect({ base: plan.base, head: plan.head, mode: plan.mode, environments: plan.environments, skipped: plan.skipped }).toEqual({
      base: 'all',
      head: null,
      mode: 'all',
      environments: ['linux', 'windows', 'macos'],
      skipped: [],
    })
  })

  it('plans the tasks a change reaches', () => {
    expect(chains(createPlan({ graph, changes: modified('libs/beta/src/index.ts'), main: false }))).toEqual([
      'linux lib-beta: typecheck lint test build e2e probe',
      'macos lib-beta: typecheck lint test build e2e',
      'windows lib-beta: typecheck lint test build e2e',
      'linux app-site: typecheck build',
    ])
  })

  it('lists what the change does not reach, with the rule that makes the skip safe', () => {
    const plan = createPlan({ graph, changes: modified('libs/beta/src/index.ts'), main: false })
    expect(plan.skipped.find((item) => item.task === 'lib-alpha:build')?.reasons.map((reason) => reason.rule)).toEqual(['unreachable'])
  })

  it('describes an affected plan', () => {
    const plan = createPlan({ graph, changes: modified('libs/beta/src/index.ts'), main: false })
    expect({ base: plan.base, head: plan.head, mode: plan.mode, environments: plan.environments, main: plan.main }).toEqual({
      base: 'base-revision',
      head: null,
      mode: 'affected',
      environments: ['linux', 'windows', 'macos'],
      main: false,
    })
  })

  it('plans the publishes on main', () => {
    expect(chains(createPlan({ graph, changes: modified('libs/beta/src/index.ts'), main: true }))).toEqual([
      'linux lib-beta: typecheck lint test build e2e probe publish',
      'macos lib-beta: typecheck lint test build e2e',
      'windows lib-beta: typecheck lint test build e2e',
      'linux app-site: typecheck build',
    ])
  })

  it('plans the deploy of a demo last in its chain on main', () => {
    expect(chains(createPlan({ graph, changes: modified('apps/demos/one/src/main.ts'), main: true }))).toEqual([
      'linux demo-one: install typecheck build verify deploy',
      'linux demo-two: install build',
      'linux workspace: provision',
    ])
  })

  it('plans no deploy of a demo built only because the engine running it changed', () => {
    const file = parse(PIPELINE_WORKSPACE['hf.json'] as string) as FixtureWorkspaceFile
    const engined = createPipelineWorkspace({
      ...PIPELINE_WORKSPACE,
      'hf.json': stringify({
        ...file,
        namedInputs: { ...file.namedInputs, engine: ['{projectRoot}/src/**/*'] },
        targetDefaults: { ...file.targetDefaults, install: { inputs: ['default', { projects: 'tool-ling', input: 'engine' }] } },
      }),
    })
    try {
      const plan = createPlan({ graph: engined.graph, changes: modified('tools/tooling/src/publish.ts'), main: true })
      expect(chains(plan).filter((chain) => chain.includes('demo-') || chain.includes('provision'))).toEqual([
        'linux demo-one: install typecheck build verify',
        'linux demo-two: install build',
      ])
    } finally {
      engined.remove()
    }
  })

  it('plans no build for a change to the manifest of the builder alone, which a build inside the workspace does not read', () => {
    const file = parse(PIPELINE_WORKSPACE['hf.json'] as string) as FixtureWorkspaceFile
    const build = file.targetDefaults['build'] as { readonly inputs: readonly unknown[] }
    const pinned = createPipelineWorkspace({
      ...PIPELINE_WORKSPACE,
      'hf.json': stringify({
        ...file,
        namedInputs: { ...file.namedInputs, [TOOLCHAIN_MANIFEST_INPUT]: ['{projectRoot}/package.json'] },
        targetDefaults: {
          ...file.targetDefaults,
          build: { ...build, inputs: [...build.inputs, { projects: 'tool-ling', input: TOOLCHAIN_MANIFEST_INPUT }] },
        },
      }),
    })
    try {
      expect(chains(createPlan({ graph: pinned.graph, changes: modified('tools/tooling/package.json'), main: false }))).toEqual([
        'linux tool-ling: typecheck lint test',
        'macos tool-ling: typecheck lint test',
        'windows tool-ling: typecheck lint test',
      ])
    } finally {
      pinned.remove()
    }
  })

  it('plans no task for a lock file that installs what the one at the base installed', () => {
    const previousLock = { lockfileVersion: 3, packages: { '': {} } }
    expect(chains(createPlan({ graph, changes: modified('package-lock.json'), main: false, previousLock }))).toEqual([])
  })

  it('plans the tasks of the root project alone for a root manifest that only asks for other packages than the one at the base', () => {
    const previousManifest = { name: '@fixture/workspace', private: true, devDependencies: { typescript: '5.0.0' } }
    expect(chains(createPlan({ graph, changes: modified('package.json'), main: false, previousManifest }))).toEqual([
      'linux workspace: lint',
    ])
  })

  it('plans no deploy on main when everything is planned, since no change ships', () => {
    const targets = createPlan({ graph, changes: null, main: true }).chains.flatMap((chain) => chain.tasks.map((task) => task.target))
    expect(targets.filter((target) => target === 'deploy' || target === 'provision')).toEqual([])
  })

  it('plans the provision alone on main when only the Railway configuration changed', () => {
    expect(chains(createPlan({ graph, changes: modified('.railway/railway.ts'), main: true }))).toEqual(['linux workspace: provision'])
  })

  it('plans no provision off main when the Railway configuration changed', () => {
    expect(chains(createPlan({ graph, changes: modified('.railway/railway.ts'), main: false }))).toEqual([])
  })

  it('adds the whole chain of a drifted library on main', () => {
    const plan = createPlan({ graph, changes: modified('README.md'), main: true, drift: ['lib-alpha', 'lib-testing', 'lib-nobody'] })
    expect({ chains: chains(plan), drift: plan.drift }).toEqual({
      chains: [
        'linux lib-alpha: typecheck lint test build e2e probe smoke-floor smoke-major publish',
        'macos lib-alpha: typecheck lint test build e2e smoke-floor smoke-major',
        'windows lib-alpha: typecheck lint test build e2e smoke-floor smoke-major',
        'linux workspace: lint',
      ],
      drift: ['lib-alpha', 'lib-nobody', 'lib-testing'],
    })
  })

  it('names the registry drift as the reason', () => {
    const plan = createPlan({ graph, changes: modified('README.md'), main: true, drift: ['lib-alpha'] })
    expect(
      plan.chains[0]?.tasks.find((task) => task.target === 'publish')?.reasons.map((reason) => `${reason.rule}: ${reason.message}`)
    ).toEqual(['registry-drift: the registry lacks @fixture/alpha@1.2.0'])
  })

  it('ignores the drift off main', () => {
    expect(createPlan({ graph, changes: modified('README.md'), main: false, drift: ['lib-alpha'] }).drift).toEqual([])
  })

  it('lists no environment when nothing runs', () => {
    const plan = createPlan({ graph, changes: { base: 'b', head: null, changes: [] }, main: false })
    expect({ chains: plan.chains, environments: plan.environments }).toEqual({ chains: [], environments: [] })
  })
})

describe('a change to the environment jobs', () => {
  const withHf = createPipelineWorkspace({
    ...PIPELINE_WORKSPACE,
    'libs/workspace/project.json': '{ "name": "lib-workspace", "targets": { "typecheck": {} } }\n',
    'libs/workspace/src/bin/hf.ts': 'export {}\n',
    'libs/workspace/bin/package.json': '{ "name": "@fixture/hf-link", "private": true }\n',
    'libs/workspace/bin/hf.mjs': '',
  })
  const rootless = createPipelineWorkspace({
    'hf.json': '{}\n',
    'libs/alpha/project.json': '{ "name": "lib-alpha", "targets": { "typecheck": {} } }\n',
  })

  afterAll(() => {
    withHf.remove()
    rootless.remove()
  })

  it('type checks the project providing hf on every leg when a pipeline workflow changed', () => {
    expect(chains(createPlan({ graph: withHf.graph, changes: modified('.github/workflows/ci-pr.yml'), main: false }))).toEqual([
      'linux lib-workspace: typecheck',
      'macos lib-workspace: typecheck',
      'windows lib-workspace: typecheck',
    ])
  })

  it('type checks the project providing hf on every leg when a file under the actions changed', () => {
    const plan = createPlan({ graph: withHf.graph, changes: modified('.github/actions/setup-monorepo/action.yml'), main: true })
    expect(plan.environments).toEqual(['linux', 'windows', 'macos'])
  })

  it('names the changed file as the reason', () => {
    const plan = createPlan({ graph: withHf.graph, changes: modified('.github/workflows/ci-main.yml'), main: true })
    expect(plan.chains[0]?.tasks[0]?.reasons).toEqual([
      {
        rule: 'environment-jobs',
        file: '.github/workflows/ci-main.yml',
        path: [],
        message: '.github/workflows/ci-main.yml defines the environment jobs, which start libs/workspace/bin/hf.mjs on every leg',
      },
    ])
  })

  it('plans nothing for a workflow that defines no environment job', () => {
    expect(chains(createPlan({ graph: withHf.graph, changes: modified('.github/workflows/security-scan.yml'), main: false }))).toEqual([])
  })

  it('plans nothing when the project providing hf has no type check', () => {
    expect(chains(createPlan({ graph, changes: modified('.github/workflows/ci-pr.yml'), main: false }))).toEqual([])
  })

  it('plans nothing when no project provides hf', () => {
    expect(chains(createPlan({ graph: rootless.graph, changes: modified('.github/workflows/ci-pr.yml'), main: false }))).toEqual([])
  })
})
