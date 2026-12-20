import { describe, expect, it } from '@hyperfrontend/testing'
import { badgeAddress, runStatePaths } from './paths'

const REF = { host: 'ci', run: '8127', attempt: 2 }

describe('runStatePaths', () => {
  const paths = runStatePaths('acme-app')

  it('answers the path of every resource of a repository', () => {
    expect({
      runs: paths.runs,
      run: paths.run('ci', '8127'),
      attempt: paths.attempt(REF),
      plan: paths.plan(REF),
      legs: paths.legs(REF),
      leg: paths.leg(REF, 'linux'),
      tasks: paths.tasks(REF, 'linux'),
      results: paths.results(REF, 'linux'),
      phase: paths.phase(REF, 'plan'),
      end: paths.end(REF),
      planned: paths.planned,
      status: paths.status,
      badge: paths.badge,
      coverageBadge: paths.coverageBadge,
      graph: paths.graph,
      queued: paths.queued,
    }).toEqual({
      runs: '/v1/acme-app/runs',
      run: '/v1/acme-app/runs/ci/8127',
      attempt: '/v1/acme-app/runs/ci/8127/attempts/2',
      plan: '/v1/acme-app/runs/ci/8127/attempts/2/plan',
      legs: '/v1/acme-app/runs/ci/8127/attempts/2/legs',
      leg: '/v1/acme-app/runs/ci/8127/attempts/2/legs/linux',
      tasks: '/v1/acme-app/runs/ci/8127/attempts/2/legs/linux/tasks',
      results: '/v1/acme-app/runs/ci/8127/attempts/2/legs/linux/results',
      phase: '/v1/acme-app/runs/ci/8127/attempts/2/phases/plan',
      end: '/v1/acme-app/runs/ci/8127/attempts/2/end',
      planned: '/v1/acme-app/planned',
      status: '/v1/acme-app/status',
      badge: '/v1/acme-app/badge.svg',
      coverageBadge: '/v1/acme-app/coverage.svg',
      graph: '/v1/acme-app/graph',
      queued: '/v1/acme-app/queued',
    })
  })

  it('keeps a name that is not well formed inside its own segment', () => {
    expect(runStatePaths('a/b').leg({ host: 'c i', run: '../8127', attempt: 1 }, 'linux?x#y')).toBe(
      '/v1/a%2Fb/runs/c%20i/..%2F8127/attempts/1/legs/linux%3Fx%23y'
    )
  })

  it('keeps the name of a phase inside its own segment', () => {
    expect(paths.phase(REF, 'version check/1')).toBe('/v1/acme-app/runs/ci/8127/attempts/2/phases/version%20check%2F1')
  })

  it('answers frozen paths', () => {
    expect(Object.isFrozen(paths)).toBe(true)
  })
})

describe('badgeAddress', () => {
  it("answers the address of a project's badge, the name percent-encoded into the query", () => {
    expect(badgeAddress('https://runs.example.com', 'acme-app', '@hyperfrontend/hf-link')).toBe(
      'https://runs.example.com/v1/acme-app/badge.svg?project=%40hyperfrontend%2Fhf-link'
    )
  })

  it('reads a service written with a closing slash as the same origin', () => {
    expect(badgeAddress('https://runs.example.com/', 'acme-app', 'lib-forge')).toBe(
      'https://runs.example.com/v1/acme-app/badge.svg?project=lib-forge'
    )
  })

  it("answers the address of a project's coverage badge", () => {
    expect(badgeAddress('https://runs.example.com', 'acme-app', 'lib-forge', { kind: 'coverage' })).toBe(
      'https://runs.example.com/v1/acme-app/coverage.svg?project=lib-forge'
    )
  })

  it("answers the address of a project's build badge in the dark look", () => {
    expect(badgeAddress('https://runs.example.com', 'acme-app', 'lib-forge', { kind: 'build', theme: 'dark' })).toBe(
      'https://runs.example.com/v1/acme-app/badge.svg?project=lib-forge&theme=dark'
    )
  })

  it("answers the address of the repository's own badges where no project is named", () => {
    expect([
      badgeAddress('https://runs.example.com', 'acme-app', null),
      badgeAddress('https://runs.example.com', 'acme-app', null, { theme: 'dark' }),
      badgeAddress('https://runs.example.com', 'acme-app', null, { kind: 'coverage', theme: 'dark' }),
    ]).toEqual([
      'https://runs.example.com/v1/acme-app/badge.svg',
      'https://runs.example.com/v1/acme-app/badge.svg?theme=dark',
      'https://runs.example.com/v1/acme-app/coverage.svg?theme=dark',
    ])
  })
})
