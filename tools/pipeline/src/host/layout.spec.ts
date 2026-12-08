import { describe, expect, it } from '@hyperfrontend/testing'
import { HOST_LAYOUT, repositoryOf } from './layout'

describe('HOST_LAYOUT', () => {
  it('names the repository', () => {
    expect(HOST_LAYOUT.repository.base).toBe('https://github.com/AndrewRedican/hyperfrontend')
  })

  it('names the definitions a change to which reaches every leg, and those an inheriting run must not skip past', () => {
    expect(HOST_LAYOUT.definitionFiles).toEqual({
      everyLeg: ['.github/workflows/ci-pr.yml', '.github/workflows/ci-main.yml', '.github/actions/'],
      inheritance: ['.github/workflows/ci-pr.yml', '.github/actions/'],
    })
  })

  it('asks of a library the status workflow the generator writes', () => {
    expect(HOST_LAYOUT.libraryFiles('lib-a', 'libs/a')).toEqual([
      {
        path: '.github/workflows/ci-lib-a.yml',
        content: expect.stringContaining('    with:\n      project-name: lib-a\n      library-path: libs/a\n'),
      },
    ])
  })

  it("registers a library's coverage by its flag and its root", () => {
    expect({ definition: HOST_LAYOUT.mainDefinition, entry: HOST_LAYOUT.coverageEntry('a', 'libs/a') }).toEqual({
      definition: '.github/workflows/ci-main.yml',
      entry: '"a:libs/a"',
    })
  })

  it('links the build badge of a library to its status workflow', () => {
    expect(HOST_LAYOUT.buildBadge('lib-a')).toEqual({
      page: 'https://github.com/AndrewRedican/hyperfrontend/actions/workflows/ci-lib-a.yml',
      image:
        'https://img.shields.io/github/actions/workflow/status/AndrewRedican/hyperfrontend/ci-lib-a.yml?style=flat-square&logo=github&label=build',
    })
  })

  it('names the run-state service a main run writes to at the origin the badges are read from', () => {
    expect(HOST_LAYOUT.runState).toEqual({
      service: 'https://runs.hyperfrontend.dev',
      tenant: 'hyperfrontend',
      host: 'github',
      audience: 'hyperfrontend-run-state',
    })
  })

  it('names the statistics service a main run uploads size reports to', () => {
    expect(HOST_LAYOUT.statistics).toEqual({ service: 'https://stats.hyperfrontend.dev', audience: 'hyperfrontend-statistics' })
  })

  it("maps each job that is no leg to run-state's phase, and watches the records job", () => {
    expect({ phases: HOST_LAYOUT.phases, watched: HOST_LAYOUT.watchedJobs }).toEqual({
      phases: {
        plan: 'plan',
        'binary-budget': 'binary-budget',
        'version-check': 'version-check',
        'push-tags': 'push-tags',
        'github-release': 'release',
        'dispatch-native-builds': 'native-builds',
      },
      watched: ['records'],
    })
  })

  it('keeps only the variables a workload token is asked with for a publishing task', () => {
    expect(HOST_LAYOUT.provenanceVariables).toEqual(['ACTIONS_ID_TOKEN_REQUEST_URL', 'ACTIONS_ID_TOKEN_REQUEST_TOKEN'])
  })

  it('lists the badges a README carries, in the order their absence is reported', () => {
    expect(HOST_LAYOUT.badges.map((badge) => badge.name)).toEqual([
      'Build badge',
      'Coverage badge',
      'npm version badge',
      'Bundle size badge',
      'Contributors badge',
      'License badge',
      'npm downloads badge',
      'GitHub stars badge',
      'Node version badge',
      'Tree-shakeable badge',
    ])
  })
})

describe('repositoryOf', () => {
  it('refuses a remote no known host claims', () => {
    expect(() => repositoryOf('not a remote')).toThrow('no known host claims not a remote')
  })
})
