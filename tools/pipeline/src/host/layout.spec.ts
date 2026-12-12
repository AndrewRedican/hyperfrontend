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

  it('names the definition of a push to the main branch', () => {
    expect(HOST_LAYOUT.mainDefinition).toBe('.github/workflows/ci-main.yml')
  })

  it('names the run-state service the runs write to at the origin the badges are read from, the host alone deciding the gate', () => {
    expect(HOST_LAYOUT.runState).toEqual({
      service: 'https://runs.hyperfrontend.dev',
      tenant: 'hyperfrontend',
      host: 'github',
      audience: 'hyperfrontend-run-state',
      gate: 'host',
    })
  })

  it('names where the job of a leg leaves the results of its run for the other jobs', () => {
    expect(HOST_LAYOUT.legResults('windows')).toEqual({ artifact: 'pipeline-results-windows', file: 'results-windows.json' })
  })

  it('names the statistics service a main run uploads size reports to', () => {
    expect(HOST_LAYOUT.statistics).toEqual({ service: 'https://stats.hyperfrontend.dev', audience: 'hyperfrontend-statistics' })
  })

  it("maps each job that is no leg to run-state's phase, and watches no other job", () => {
    expect({ phases: HOST_LAYOUT.phases, watched: HOST_LAYOUT.watchedJobs }).toEqual({
      phases: {
        plan: 'plan',
        'binary-budget': 'binary-budget',
        'version-check': 'version-check',
        'push-tags': 'push-tags',
        'github-release': 'release',
        'dispatch-native-builds': 'native-builds',
      },
      watched: [],
    })
  })

  it('builds the binaries of a new builder tag with the builder native pipeline', () => {
    expect(HOST_LAYOUT.nativeBuilds).toEqual({ 'lib-builder': 'ci-lib-builder-native' })
  })

  it('names the labels that ask a pull request for every task and allow its binaries to grow', () => {
    expect([HOST_LAYOUT.runAllLabel, HOST_LAYOUT.budgetApprovalLabel]).toEqual(['pipeline-run-all', 'binary-budget-approved'])
  })

  it('keeps only the variables a workload token is asked with for a publishing task', () => {
    expect(HOST_LAYOUT.provenanceVariables).toEqual(['ACTIONS_ID_TOKEN_REQUEST_URL', 'ACTIONS_ID_TOKEN_REQUEST_TOKEN'])
  })
})

describe('repositoryOf', () => {
  it('refuses a remote no known host claims', () => {
    expect(() => repositoryOf('not a remote')).toThrow('no known host claims not a remote')
  })
})
