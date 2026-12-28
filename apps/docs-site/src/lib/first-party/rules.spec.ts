import type { FirstPartyEvent } from './model'
import type { Deployment, MeasuredVersion, RepoFacts, RunAttempt, RunLeg, RunTask } from './rules'
import { describe, expect, it } from 'vitest'
import { cacheEvents, ciEvents, LEG_CACHES, railwayEvents, sizeEventId, sizeEvents } from './rules'

const STARTED = Date.UTC(2026, 11, 8, 3, 47, 30, 934)
const ENDED = Date.UTC(2026, 11, 8, 3, 53, 14, 308)
const RUN = 'ci:52373986735/1'

const facts: RepoFacts = {
  root: ['@hyperfrontend/versioning'],
  installs: new Map([
    ['docs-site:install', ['@hyperfrontend/features', '@hyperfrontend/logging']],
    ['demo-clock:install', ['@hyperfrontend/features']],
  ]),
  peers: new Map([['lib-features-e2e:e2e', { '@hyperfrontend/server': [2, 3] }]]),
}

/**
 * A task as the run-state service records one that ran here and passed.
 *
 * @param id - The task, as `project:target`
 * @param fields - What the case records differently
 * @returns What the service would hold for it
 */
function task(id: string, fields: Partial<RunTask> = {}): RunTask {
  return { id, state: 'ended', outcome: 'success', endedAt: ENDED, inherited: null, ...fields }
}

/**
 * A leg as the run-state service records one whose machine started here.
 *
 * @param name - The leg's operating system
 * @param fields - What the case records differently
 * @returns What the service would hold for it
 */
function leg(name: string, fields: Partial<RunLeg> = {}): RunLeg {
  return { leg: name, state: 'ended', startedAt: STARTED, carriedFrom: null, ...fields }
}

/**
 * The first attempt of one run, on one leg.
 *
 * @param on - The leg
 * @param tasks - The tasks recorded for that leg
 * @returns The whole document of that attempt
 */
function attemptOn(on: RunLeg, tasks: readonly RunTask[] = []): RunAttempt {
  return { ref: { host: 'github', run: '52373986735', attempt: 1 }, legs: [on], tasks: { [on.leg]: tasks } }
}

/**
 * The packages of one event among several.
 *
 * @param events - The events to look in
 * @param id - The id of the event wanted
 * @returns Its packages, or undefined when no event has the id
 */
function fetchesOf(events: readonly FirstPartyEvent[], id: string): FirstPartyEvent['fetches'] | undefined {
  return events.find((event) => event.id === id)?.fetches
}

/**
 * A deployment that started by installing a pinned package.
 *
 * @param status - How the deployment ended
 * @param startCommand - The command its container starts with
 * @returns What the host's list would hold for it
 */
function deployment(status: string, startCommand: string | null = 'npx -y @hyperfrontend/features@0.15.3 serve'): Deployment {
  return { id: '0bce9215-e6db-4753-8a3a-b5bf854551f8', status, createdAt: '2026-08-15T10:59:27.195Z', startCommand }
}

describe('LEG_CACHES', () => {
  it('has Windows fetch everything, Linux fetch what tasks install, and macOS restore both', () => {
    expect(LEG_CACHES).toEqual({
      windows: { root: 'cold', nested: 'cold' },
      linux: { root: 'warm', nested: 'cold' },
      macos: { root: 'warm', nested: 'warm' },
    })
  })
})

describe('ciEvents for the root install', () => {
  it('names the run, the attempt and the leg in the id', () => {
    expect(ciEvents(attemptOn(leg('windows')), facts).map((event) => event.id)).toEqual(['ci:52373986735/1/windows/root'])
  })

  it('names a later attempt of the same run apart', () => {
    const second = { ...attemptOn(leg('windows')), ref: { host: 'github', run: '52373986735', attempt: 2 } }
    expect(ciEvents(second, facts)[0].id).toBe('ci:52373986735/2/windows/root')
  })

  it('happens when the leg started', () => {
    expect(ciEvents(attemptOn(leg('windows')), facts)[0].at).toBe('2026-12-08T03:47:30.934Z')
  })

  it('is an inferred record of the pipeline', () => {
    expect(ciEvents(attemptOn(leg('windows')), facts)[0]).toMatchObject({ source: 'ci', evidence: 'inferred' })
  })

  it('is a fetch on Windows, where nothing is restored', () => {
    expect(ciEvents(attemptOn(leg('windows')), facts)[0].fetches).toEqual({ '@hyperfrontend/versioning': [1, 1] })
  })

  it('is at most a fetch on Linux, where the root cache is restored', () => {
    expect(ciEvents(attemptOn(leg('linux')), facts)[0].fetches).toEqual({ '@hyperfrontend/versioning': [0, 1] })
  })

  it('is at most a fetch on macOS, where the cache is restored', () => {
    expect(ciEvents(attemptOn(leg('macos')), facts)[0].fetches).toEqual({ '@hyperfrontend/versioning': [0, 1] })
  })

  it('names every package the root lockfile takes from the registry', () => {
    const two = { ...facts, root: ['@hyperfrontend/versioning', '@hyperfrontend/logging'] }
    expect(ciEvents(attemptOn(leg('windows')), two)[0].fetches).toEqual({
      '@hyperfrontend/versioning': [1, 1],
      '@hyperfrontend/logging': [1, 1],
    })
  })

  it('is left out when the root lockfile takes nothing from the registry', () => {
    expect(ciEvents(attemptOn(leg('windows')), { ...facts, root: [] })).toEqual([])
  })

  it('is left out for a leg whose cache is not known', () => {
    expect(ciEvents(attemptOn(leg('freebsd'), [task('docs-site:install'), task('lib-features-e2e:e2e')]), facts)).toEqual([])
  })

  it('is one event a leg, in the order of the legs', () => {
    const three = { ...attemptOn(leg('linux')), legs: [leg('linux'), leg('windows'), leg('macos')] }
    expect(ciEvents(three, facts).map((event) => event.id)).toEqual([`${RUN}/linux/root`, `${RUN}/windows/root`, `${RUN}/macos/root`])
  })
})

describe('ciEvents for a leg that did not run here', () => {
  it('yields nothing for a leg carried from an earlier run', () => {
    const carried = attemptOn(leg('windows', { carriedFrom: 1 }), [task('docs-site:install'), task('lib-features-e2e:e2e')])
    expect(ciEvents(carried, facts)).toEqual([])
  })

  it('yields nothing for a leg whose machine never started', () => {
    const waiting = attemptOn(leg('windows', { state: 'running', startedAt: null }), [task('docs-site:install')])
    expect(ciEvents(waiting, facts)).toEqual([])
  })

  it('still yields the events of the legs beside a carried one', () => {
    const mixed = { ...attemptOn(leg('linux')), legs: [leg('linux', { carriedFrom: 1 }), leg('windows')] }
    expect(ciEvents(mixed, facts).map((event) => event.id)).toEqual([`${RUN}/windows/root`])
  })
})

describe('ciEvents for the installs tasks ran', () => {
  const both = [task('docs-site:install', { endedAt: ENDED + 60_000 }), task('demo-clock:install')]

  it('adds one event for all of a leg', () => {
    expect(ciEvents(attemptOn(leg('windows'), both), facts).map((event) => event.id)).toEqual([
      `${RUN}/windows/root`,
      `${RUN}/windows/installs`,
    ])
  })

  it('happens when the first of them ended', () => {
    expect(ciEvents(attemptOn(leg('windows'), both), facts)[1].at).toBe('2026-12-08T03:53:14.308Z')
  })

  it('is an inferred record of the pipeline', () => {
    expect(ciEvents(attemptOn(leg('windows'), both), facts)[1]).toMatchObject({ source: 'ci', evidence: 'inferred' })
  })

  it('counts a package two installs share once at least and once each at most', () => {
    expect(fetchesOf(ciEvents(attemptOn(leg('windows'), both), facts), `${RUN}/windows/installs`)).toEqual({
      '@hyperfrontend/features': [1, 2],
      '@hyperfrontend/logging': [1, 1],
    })
  })

  it('fetches on Linux, whose restored cache holds no nested install', () => {
    expect(fetchesOf(ciEvents(attemptOn(leg('linux'), both), facts), `${RUN}/linux/installs`)).toEqual({
      '@hyperfrontend/features': [1, 2],
      '@hyperfrontend/logging': [1, 1],
    })
  })

  it('adds to the ceiling alone on macOS, whose cache is restored', () => {
    expect(fetchesOf(ciEvents(attemptOn(leg('macos'), both), facts), `${RUN}/macos/installs`)).toEqual({
      '@hyperfrontend/features': [0, 2],
      '@hyperfrontend/logging': [0, 1],
    })
  })

  it('adds an install that failed to the ceiling and not to the count', () => {
    const failed = [task('docs-site:install', { outcome: 'failure' }), task('demo-clock:install', { outcome: 'failure' })]
    expect(fetchesOf(ciEvents(attemptOn(leg('windows'), failed), facts), `${RUN}/windows/installs`)).toEqual({
      '@hyperfrontend/features': [0, 2],
      '@hyperfrontend/logging': [0, 1],
    })
  })

  it('keeps the count of a package when a later install of it failed', () => {
    const mixed = [task('demo-clock:install'), task('docs-site:install', { outcome: 'failure' })]
    expect(fetchesOf(ciEvents(attemptOn(leg('windows'), mixed), facts), `${RUN}/windows/installs`)).toEqual({
      '@hyperfrontend/features': [1, 2],
      '@hyperfrontend/logging': [0, 1],
    })
  })

  it('counts a package when an install of it passed after another failed', () => {
    const mixed = [task('docs-site:install', { outcome: 'failure' }), task('demo-clock:install')]
    expect(fetchesOf(ciEvents(attemptOn(leg('windows'), mixed), facts), `${RUN}/windows/installs`)).toEqual({
      '@hyperfrontend/features': [1, 2],
      '@hyperfrontend/logging': [0, 1],
    })
  })

  it('adds an install that was cancelled after it started to the ceiling alone', () => {
    const cancelled = [task('demo-clock:install', { outcome: 'cancelled' })]
    expect(fetchesOf(ciEvents(attemptOn(leg('windows'), cancelled), facts), `${RUN}/windows/installs`)).toEqual({
      '@hyperfrontend/features': [0, 1],
    })
  })

  it('leaves out an install whose result was inherited from an earlier run', () => {
    const partly = [task('docs-site:install'), task('demo-clock:install', { inherited: { run: '52373986001', attempt: 1 } })]
    expect(fetchesOf(ciEvents(attemptOn(leg('windows'), partly), facts), `${RUN}/windows/installs`)).toEqual({
      '@hyperfrontend/features': [1, 1],
      '@hyperfrontend/logging': [1, 1],
    })
  })

  it('does not time the event by an inherited install', () => {
    const partly = [
      task('docs-site:install', { endedAt: ENDED + 60_000 }),
      task('demo-clock:install', { inherited: { run: '52373986001', attempt: 1 } }),
    ]
    expect(ciEvents(attemptOn(leg('windows'), partly), facts)[1].at).toBe('2026-12-08T03:54:14.308Z')
  })

  it('is left out when every install was inherited', () => {
    const inherited = both.map((ran) => ({ ...ran, inherited: { run: '52373986001', attempt: 1 } }))
    expect(ciEvents(attemptOn(leg('windows'), inherited), facts).map((event) => event.id)).toEqual([`${RUN}/windows/root`])
  })

  it('is left out while the install is still running', () => {
    const running = [task('docs-site:install', { state: 'running', outcome: null, endedAt: null })]
    expect(ciEvents(attemptOn(leg('windows'), running), facts).map((event) => event.id)).toEqual([`${RUN}/windows/root`])
  })

  it('is left out for an install that ended without ever running', () => {
    const skipped = [task('docs-site:install', { outcome: 'skipped', endedAt: null })]
    expect(ciEvents(attemptOn(leg('windows'), skipped), facts).map((event) => event.id)).toEqual([`${RUN}/windows/root`])
  })

  it('is left out when no task that ran is an install the repository declares', () => {
    const others = [task('lib-features:build'), task('docs-site:test')]
    expect(ciEvents(attemptOn(leg('windows'), others), facts).map((event) => event.id)).toEqual([`${RUN}/windows/root`])
  })

  it('is left out for a leg with no tasks on record', () => {
    expect(ciEvents({ ...attemptOn(leg('windows')), tasks: {} }, facts).map((event) => event.id)).toEqual([`${RUN}/windows/root`])
  })

  it('takes only the tasks of the leg itself', () => {
    const elsewhere = { ...attemptOn(leg('windows')), tasks: { linux: both } }
    expect(ciEvents(elsewhere, facts).map((event) => event.id)).toEqual([`${RUN}/windows/root`])
  })

  it('is still recorded when the root lockfile takes nothing from the registry', () => {
    expect(ciEvents(attemptOn(leg('windows'), both), { ...facts, root: [] }).map((event) => event.id)).toEqual([`${RUN}/windows/installs`])
  })
})

describe('ciEvents for an end-to-end task', () => {
  const suite = `${RUN}/windows/lib-features-e2e:e2e`

  it('adds one event named after the task', () => {
    expect(ciEvents(attemptOn(leg('windows'), [task('lib-features-e2e:e2e')]), facts).map((event) => event.id)).toEqual([
      `${RUN}/windows/root`,
      suite,
    ])
  })

  it('happens when the task ended', () => {
    expect(ciEvents(attemptOn(leg('windows'), [task('lib-features-e2e:e2e', { endedAt: ENDED + 60_000 })]), facts)[1].at).toBe(
      '2026-12-08T03:54:14.308Z'
    )
  })

  it('is an inferred record of the pipeline', () => {
    expect(ciEvents(attemptOn(leg('windows'), [task('lib-features-e2e:e2e')]), facts)[1]).toMatchObject({
      source: 'ci',
      evidence: 'inferred',
    })
  })

  it('counts each version its suites pin, and at most each mention of one', () => {
    expect(fetchesOf(ciEvents(attemptOn(leg('windows'), [task('lib-features-e2e:e2e')]), facts), suite)).toEqual({
      '@hyperfrontend/server': [2, 3],
    })
  })

  it('fetches on Linux, whose restored cache holds no nested install', () => {
    const events = ciEvents(attemptOn(leg('linux'), [task('lib-features-e2e:e2e')]), facts)
    expect(fetchesOf(events, `${RUN}/linux/lib-features-e2e:e2e`)).toEqual({ '@hyperfrontend/server': [2, 3] })
  })

  it('adds to the ceiling alone on macOS, whose cache is restored', () => {
    const events = ciEvents(attemptOn(leg('macos'), [task('lib-features-e2e:e2e')]), facts)
    expect(fetchesOf(events, `${RUN}/macos/lib-features-e2e:e2e`)).toEqual({ '@hyperfrontend/server': [0, 3] })
  })

  it('adds a task that failed to the ceiling alone, since it may have stopped before it installed', () => {
    const failed = [task('lib-features-e2e:e2e', { outcome: 'failure' })]
    expect(fetchesOf(ciEvents(attemptOn(leg('windows'), failed), facts), suite)).toEqual({ '@hyperfrontend/server': [0, 3] })
  })

  it('adds a task that was cancelled after it started to the ceiling alone', () => {
    const cancelled = [task('lib-features-e2e:e2e', { outcome: 'cancelled' })]
    expect(fetchesOf(ciEvents(attemptOn(leg('windows'), cancelled), facts), suite)).toEqual({ '@hyperfrontend/server': [0, 3] })
  })

  it('is left out for a task whose result was inherited from an earlier run', () => {
    const inherited = [task('lib-features-e2e:e2e', { inherited: { run: '52373986001', attempt: 1 } })]
    expect(fetchesOf(ciEvents(attemptOn(leg('windows'), inherited), facts), suite)).toBeUndefined()
  })

  it('is left out while the task is still running', () => {
    const running = [task('lib-features-e2e:e2e', { state: 'running', outcome: null, endedAt: null })]
    expect(fetchesOf(ciEvents(attemptOn(leg('windows'), running), facts), suite)).toBeUndefined()
  })

  it('is left out for a task that ended without ever running', () => {
    const skipped = [task('lib-features-e2e:e2e', { outcome: 'skipped', endedAt: null })]
    expect(fetchesOf(ciEvents(attemptOn(leg('windows'), skipped), facts), suite)).toBeUndefined()
  })

  it('is left out for a task whose suites pin no released package', () => {
    const none = { ...facts, peers: new Map([['lib-features-e2e:e2e', {}]]) }
    expect(fetchesOf(ciEvents(attemptOn(leg('windows'), [task('lib-features-e2e:e2e')]), none), suite)).toBeUndefined()
  })

  it('comes after the root install and the installs of its leg', () => {
    const all = [task('lib-features-e2e:e2e'), task('docs-site:install')]
    expect(ciEvents(attemptOn(leg('windows'), all), facts).map((event) => event.id)).toEqual([
      `${RUN}/windows/root`,
      `${RUN}/windows/installs`,
      suite,
    ])
  })
})

describe('railwayEvents', () => {
  it('names the deployment in the id', () => {
    expect(railwayEvents([deployment('SUCCESS')]).map((event) => event.id)).toEqual(['railway:0bce9215-e6db-4753-8a3a-b5bf854551f8'])
  })

  it('happens when the deployment was created', () => {
    expect(railwayEvents([deployment('SUCCESS')])[0].at).toBe('2026-08-15T10:59:27.195Z')
  })

  it('writes a time the host gave without milliseconds the way every other time is written', () => {
    expect(railwayEvents([{ ...deployment('SUCCESS'), createdAt: '2026-12-25T00:47:05Z' }])[0].at).toBe('2026-12-25T00:47:05.000Z')
  })

  it('is an inferred record of the host', () => {
    expect(railwayEvents([deployment('SUCCESS')])[0]).toMatchObject({ source: 'railway', evidence: 'inferred' })
  })

  it('counts one fetch for the deployment that is running', () => {
    expect(railwayEvents([deployment('SUCCESS')])[0].fetches).toEqual({ '@hyperfrontend/features': [1, 1] })
  })

  it('counts one fetch for a deployment that ran and was replaced', () => {
    expect(railwayEvents([deployment('REMOVED')])[0].fetches).toEqual({ '@hyperfrontend/features': [1, 1] })
  })

  it('adds a deployment that failed to the ceiling alone', () => {
    expect(railwayEvents([deployment('FAILED')])[0].fetches).toEqual({ '@hyperfrontend/features': [0, 1] })
  })

  it('adds a deployment that crashed to the ceiling alone', () => {
    expect(railwayEvents([deployment('CRASHED')])[0].fetches).toEqual({ '@hyperfrontend/features': [0, 1] })
  })

  it('yields nothing for a deployment in any other state', () => {
    const states = ['BUILDING', 'DEPLOYING', 'INITIALIZING', 'QUEUED', 'WAITING', 'SKIPPED', 'SLEEPING', 'REMOVING', 'success']
    expect(railwayEvents(states.map((status) => deployment(status)))).toEqual([])
  })

  it('yields nothing for a start command that installs no published package', () => {
    expect(railwayEvents([deployment('SUCCESS', 'node dist/apps/statistics/main.js')])).toEqual([])
  })

  it('yields nothing for a deployment with no start command on record', () => {
    expect(railwayEvents([deployment('SUCCESS', null)])).toEqual([])
  })

  it('yields nothing for a package named without a version', () => {
    expect(railwayEvents([deployment('SUCCESS', 'npx -y @hyperfrontend/features serve')])).toEqual([])
  })

  it('yields nothing for a package named by a tag', () => {
    expect(railwayEvents([deployment('SUCCESS', 'npx -y @hyperfrontend/features@latest serve')])).toEqual([])
  })

  it('yields nothing for a pinned package of another scope', () => {
    expect(railwayEvents([deployment('SUCCESS', 'npx -y @example/features@0.15.3 serve')])).toEqual([])
  })

  it('names every package the start command pins', () => {
    const command = 'npx -y -p @hyperfrontend/features@0.15.3 -p @hyperfrontend/immutable-api-utils@0.3.0 hf serve'
    expect(railwayEvents([deployment('SUCCESS', command)])[0].fetches).toEqual({
      '@hyperfrontend/features': [1, 1],
      '@hyperfrontend/immutable-api-utils': [1, 1],
    })
  })

  it('counts a package the start command pins twice once', () => {
    const command = 'npx -y @hyperfrontend/features@0.15.3 build && npx -y @hyperfrontend/features@0.15.3 serve'
    expect(railwayEvents([deployment('SUCCESS', command)])[0].fetches).toEqual({ '@hyperfrontend/features': [1, 1] })
  })

  it('keeps the deployments that fetched among the ones that did not', () => {
    const list = [deployment('BUILDING'), { ...deployment('REMOVED'), id: 'second' }, { ...deployment('SUCCESS', null), id: 'third' }]
    expect(railwayEvents(list).map((event) => event.id)).toEqual(['railway:second'])
  })
})

describe('sizeEventId', () => {
  it('names the package and the version', () => {
    expect(sizeEventId('@hyperfrontend/forge', '0.13.1')).toBe('size:@hyperfrontend/forge@0.13.1')
  })
})

describe('sizeEvents', () => {
  const since = '2026-12-08T00:00:00.000Z'
  const measured: MeasuredVersion = { package: '@hyperfrontend/forge', version: '0.13.1', publishedAt: '2026-12-21T16:02:11.482Z' }

  it('names the version measured in the id', () => {
    expect(sizeEvents([measured], since).map((event) => event.id)).toEqual(['size:@hyperfrontend/forge@0.13.1'])
  })

  it('shares its id with sizeEventId', () => {
    expect(sizeEvents([measured], since)[0].id).toBe(sizeEventId(measured.package, measured.version))
  })

  it('happens when the version was published', () => {
    expect(sizeEvents([measured], since)[0].at).toBe('2026-12-21T16:02:11.482Z')
  })

  it('writes a publication time that came without milliseconds the way every other time is written', () => {
    expect(sizeEvents([{ ...measured, publishedAt: '2026-12-21T16:02:11Z' }], since)[0].at).toBe('2026-12-21T16:02:11.000Z')
  })

  it('is an inferred record of the size measurement', () => {
    expect(sizeEvents([measured], since)[0]).toMatchObject({ source: 'size', evidence: 'inferred' })
  })

  it('counts one fetch of the package measured', () => {
    expect(sizeEvents([measured], since)[0].fetches).toEqual({ '@hyperfrontend/forge': [1, 1] })
  })

  it('leaves out a version published before the measurement began', () => {
    expect(sizeEvents([{ ...measured, publishedAt: '2026-12-07T23:59:59.999Z' }], since)).toEqual([])
  })

  it('takes a version published at the moment the measurement began', () => {
    expect(sizeEvents([{ ...measured, publishedAt: since }], since)).toHaveLength(1)
  })

  it('keeps the versions in the order they are given', () => {
    const later = { ...measured, version: '0.13.2', publishedAt: '2026-12-22T09:00:00.000Z' }
    const earlier = { ...measured, version: '0.12.0', publishedAt: '2026-11-30T09:00:00.000Z' }
    expect(sizeEvents([later, earlier, measured], since).map((event) => event.id)).toEqual([
      'size:@hyperfrontend/forge@0.13.2',
      'size:@hyperfrontend/forge@0.13.1',
    ])
  })
})

describe('cacheEvents', () => {
  const tarball = { url: 'https://registry.npmjs.org/@hyperfrontend/logging/-/logging-1.0.6.tgz', time: 1798057092760 }

  it('names the machine, the package, the version and the time in the id', () => {
    expect(cacheEvents([tarball], 'devcontainer').map((event) => event.id)).toEqual([
      'local:devcontainer/@hyperfrontend/logging@1.0.6/1798057092760',
    ])
  })

  it('happens when the cache stored the tarball', () => {
    expect(cacheEvents([tarball], 'devcontainer')[0].at).toBe('2026-12-23T20:18:12.760Z')
  })

  it('is an observed record of the machine', () => {
    expect(cacheEvents([tarball], 'devcontainer')[0]).toMatchObject({ source: 'local', evidence: 'observed' })
  })

  it('counts one fetch of the package stored', () => {
    expect(cacheEvents([tarball], 'devcontainer')[0].fetches).toEqual({ '@hyperfrontend/logging': [1, 1] })
  })

  it('reads a package name with hyphens in it', () => {
    const hyphened = { url: 'https://registry.npmjs.org/@hyperfrontend/immutable-api-utils/-/immutable-api-utils-0.3.0.tgz', time: 1 }
    expect(cacheEvents([hyphened], 'devcontainer')[0].id).toBe('local:devcontainer/@hyperfrontend/immutable-api-utils@0.3.0/1')
  })

  it('reads a prerelease version whole', () => {
    const prerelease = { url: 'https://registry.npmjs.org/@hyperfrontend/logging/-/logging-2.0.0-beta.1.tgz', time: 1 }
    expect(cacheEvents([prerelease], 'devcontainer')[0].id).toBe('local:devcontainer/@hyperfrontend/logging@2.0.0-beta.1/1')
  })

  it('keeps two machines that stored the same tarball at the same time apart', () => {
    expect(cacheEvents([tarball], 'laptop')[0].id).not.toBe(cacheEvents([tarball], 'devcontainer')[0].id)
  })

  it('keeps two times the same tarball was stored apart', () => {
    expect(cacheEvents([tarball, { ...tarball, time: tarball.time + 1 }], 'devcontainer')).toHaveLength(2)
  })

  it('passes over a tarball of another scope', () => {
    expect(cacheEvents([{ url: 'https://registry.npmjs.org/@example/logging/-/logging-1.0.6.tgz', time: 1 }], 'devcontainer')).toEqual([])
  })

  it('passes over a tarball with no scope', () => {
    expect(cacheEvents([{ url: 'https://registry.npmjs.org/typescript/-/typescript-6.0.2.tgz', time: 1 }], 'devcontainer')).toEqual([])
  })

  it('passes over a tarball from another registry', () => {
    expect(
      cacheEvents([{ url: 'https://npm.pkg.github.com/@hyperfrontend/logging/-/logging-1.0.6.tgz', time: 1 }], 'devcontainer')
    ).toEqual([])
  })

  it('passes over a tarball whose file is not named after its package', () => {
    expect(
      cacheEvents([{ url: 'https://registry.npmjs.org/@hyperfrontend/logging/-/features-1.0.6.tgz', time: 1 }], 'devcontainer')
    ).toEqual([])
  })

  it('passes over a tarball with no version in its name', () => {
    expect(
      cacheEvents([{ url: 'https://registry.npmjs.org/@hyperfrontend/logging/-/logging-latest.tgz', time: 1 }], 'devcontainer')
    ).toEqual([])
  })

  it('passes over an address that is a package and not a tarball', () => {
    expect(cacheEvents([{ url: 'https://registry.npmjs.org/@hyperfrontend%2flogging', time: 1 }], 'devcontainer')).toEqual([])
  })

  it('passes over an address that is not one', () => {
    expect(cacheEvents([{ url: '', time: 1 }], 'devcontainer')).toEqual([])
  })

  it('keeps the tarballs of the scope among the others', () => {
    const mixed = [{ url: 'https://registry.npmjs.org/typescript/-/typescript-6.0.2.tgz', time: 1 }, tarball]
    expect(cacheEvents(mixed, 'devcontainer').map((event) => event.id)).toEqual([
      'local:devcontainer/@hyperfrontend/logging@1.0.6/1798057092760',
    ])
  })
})
