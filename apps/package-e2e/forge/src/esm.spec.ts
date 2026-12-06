/**
 * ESM (ES Modules) E2E tests for `@hyperfrontend/forge`.
 *
 * The packed tarball is installed into a consumer outside the workspace and every test runs under plain Node
 * with no loader hooks, so the entries resolve and behave as a consumer's `import` sees them: the capability rule
 * and the error of the main entry, a remote taken apart, an address written for a known host, and a run-state
 * document checked.
 */

import { describe, expect, it } from '@hyperfrontend/testing'
import { usePackedConsumer } from '@hyperfrontend/testing/consumer'

const consumer = usePackedConsumer({ tarball: process.env.HF_E2E_TARBALL })

describe('@hyperfrontend/forge ESM', () => {
  it('imports every export entry', () => {
    expect(consumer.entries('import').filter((entry) => !entry.ok)).toEqual([])
  })

  it('exports the capability rule and the error from the main entry', () => {
    const names = consumer.run(async () => {
      const entry = await import('@hyperfrontend/forge')
      return Object.keys(entry)
        .filter((name) => typeof entry[name] === 'function')
        .sort()
    })
    expect(names).toEqual(['absent', 'forgeError', 'isForgeError', 'present'])
  })

  it('answers a capability a host has and one it lacks', () => {
    const answers = consumer.run(async () => {
      const { absent, present } = await import('@hyperfrontend/forge')
      return [present('releases'), absent('This host has no release pages.')]
    })
    expect(answers).toEqual([
      { value: 'releases', reason: null },
      { value: null, reason: 'This host has no release pages.' },
    ])
  })

  it('recognises its own error and no other', () => {
    const seen = consumer.run(async () => {
      const { forgeError, isForgeError } = await import('@hyperfrontend/forge')
      const error = forgeError('limited', 'The host asked to wait.', { retryAfterMs: 30000 })
      return { own: isForgeError(error), other: isForgeError(new Error('other')), kind: error.kind, wait: error.retryAfterMs }
    })
    expect(seen).toEqual({ own: true, other: false, kind: 'limited', wait: 30000 })
  })

  it('takes a remote apart from the address entry', () => {
    const parsed = consumer.run(async () => {
      const { baseOf, parseRemote } = await import('@hyperfrontend/forge/address')
      const remote = parseRemote('ssh://git@git.example.com:2222/team/app.git')
      return remote === null ? null : { remote, base: baseOf(remote) }
    })
    expect(parsed).toEqual({
      remote: { protocol: 'ssh', hostname: 'git.example.com', port: 2222, path: 'team/app' },
      base: 'https://git.example.com/team/app',
    })
  })

  it("writes addresses from a caller's own formatters from the address entry", () => {
    const answers = consumer.run(async () => {
      const { customAddresses } = await import('@hyperfrontend/forge/address')
      const base = 'https://code.example.com/team/app'
      const addresses = customAddresses({ base }, { commit: (id) => `${base}/changes/${id}` })
      return { commit: addresses.commit('4f2a9c1'), issue: addresses.issue('7'), host: addresses.repository.host }
    })
    expect(answers).toEqual({
      commit: 'https://code.example.com/team/app/changes/4f2a9c1',
      issue: null,
      host: { kind: 'custom', origin: 'https://code.example.com', numbering: 'none' },
    })
  })

  it('writes the addresses of a repository on a known host from the hosts entry', () => {
    const written = consumer.run(async () => {
      const { addressesOf, repositoryAt } = await import('@hyperfrontend/forge/hosts')
      const repository = repositoryAt('git@gitlab.com:group/team/app.git')
      if (repository === null) return null
      const addresses = addressesOf(repository)
      return {
        base: repository.base,
        compare: addresses.compare({ kind: 'tag', name: 'v1.0.0' }, { kind: 'tag', name: 'v1.1.0' }),
        changeRequest: addresses.changeRequest('42'),
      }
    })
    expect(written).toEqual({
      base: 'https://gitlab.com/group/team/app',
      compare: 'https://gitlab.com/group/team/app/-/compare/v1.0.0...v1.1.0',
      changeRequest: 'https://gitlab.com/group/team/app/-/merge_requests/42',
    })
  })

  it('lists the known hosts and reads a declared one from the hosts entry', () => {
    const known = consumer.run(async () => {
      const { hostOf, KNOWN_HOSTS, fromPackageShorthand } = await import('@hyperfrontend/forge/hosts')
      return {
        hosts: [...KNOWN_HOSTS],
        declared: hostOf('code.example.com', { 'code.example.com': { kind: 'forge' } }),
        shorthand: fromPackageShorthand('acme/app'),
      }
    })
    expect(known).toEqual({
      hosts: ['github', 'gitlab', 'bitbucket', 'azure-devops', 'forgejo', 'forge'],
      declared: 'forge',
      shorthand: 'https://github.com/acme/app',
    })
  })

  it('checks a run-state document and writes its path from the runs entry', () => {
    const checked = consumer.run(async () => {
      const { badgeAddress, canonicalJson, checkWire, runStatePaths } = await import('@hyperfrontend/forge/runs')
      const report = { id: 'lib-app:test', state: 'running', startedAt: 1765000000000 }
      return {
        holds: checkWire('tasks', { schema: 1, tasks: [report] }),
        fails: checkWire('tasks', { schema: 1, tasks: [{ id: 'lib-app:test', state: 'running' }] }),
        text: canonicalJson(report),
        path: runStatePaths('acme-app').plan({ host: 'ci', run: '8127', attempt: 1 }),
        badge: badgeAddress('https://runs.example.com', 'acme-app', '@acme/app-core'),
      }
    })
    expect(checked).toEqual({
      holds: null,
      fails: { code: 'invalid', member: 'tasks[0].startedAt' },
      text: '{"id":"lib-app:test","startedAt":1765000000000,"state":"running"}',
      path: '/v1/acme-app/runs/ci/8127/attempts/1/plan',
      badge: 'https://runs.example.com/v1/acme-app/badge.svg?project=%40acme%2Fapp-core',
    })
  })
})
