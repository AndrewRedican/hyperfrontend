/**
 * CJS (CommonJS) E2E tests for `@hyperfrontend/forge`.
 *
 * The packed tarball is installed into a consumer outside the workspace and every test runs under plain Node
 * with no loader hooks, so the entries resolve and behave as a consumer's `require` sees them: the capability rule
 * and the error of the main entry, a remote taken apart, an address written for a known host, and a run-state
 * document checked.
 */

'use strict'

const { describe, it, expect } = require('@hyperfrontend/testing')
const { usePackedConsumer } = require('@hyperfrontend/testing/consumer')

const consumer = usePackedConsumer({ tarball: process.env.HF_E2E_TARBALL })

describe('@hyperfrontend/forge CJS', () => {
  it('requires every export entry', () => {
    expect(consumer.entries('require').filter((entry) => !entry.ok)).toEqual([])
  })

  it('exports the capability rule and the error from the main entry', () => {
    const names = consumer.run(
      () => {
        const entry = require('@hyperfrontend/forge')
        return Object.keys(entry)
          .filter((name) => typeof entry[name] === 'function')
          .sort()
      },
      { kind: 'require' }
    )
    expect(names).toEqual(['absent', 'forgeError', 'isForgeError', 'present'])
  })

  it('answers a capability a host has and one it lacks', () => {
    const answers = consumer.run(
      () => {
        const { absent, present } = require('@hyperfrontend/forge')
        return [present('releases'), absent('This host has no release pages.')]
      },
      { kind: 'require' }
    )
    expect(answers).toEqual([
      { value: 'releases', reason: null },
      { value: null, reason: 'This host has no release pages.' },
    ])
  })

  it('recognises its own error and no other', () => {
    const seen = consumer.run(
      () => {
        const { forgeError, isForgeError } = require('@hyperfrontend/forge')
        const error = forgeError('refused', 'The host said no.', { detail: '403' })
        return { own: isForgeError(error), other: isForgeError(new Error('other')), kind: error.kind, detail: error.detail }
      },
      { kind: 'require' }
    )
    expect(seen).toEqual({ own: true, other: false, kind: 'refused', detail: '403' })
  })

  it('takes a remote apart from the address entry', () => {
    const parsed = consumer.run(
      () => {
        const { originOf, parseRemote } = require('@hyperfrontend/forge/address')
        const remote = parseRemote('https://git.example.com:8443/team/app.git')
        return remote === null ? null : { remote, origin: originOf(remote) }
      },
      { kind: 'require' }
    )
    expect(parsed).toEqual({
      remote: { protocol: 'https', hostname: 'git.example.com', port: 8443, path: 'team/app' },
      origin: 'https://git.example.com:8443',
    })
  })

  it('writes the addresses of a repository on a known host from the hosts entry', () => {
    const written = consumer.run(
      () => {
        const { addressesOf, repositoryAt, repositoryOfPage } = require('@hyperfrontend/forge/hosts')
        const repository = repositoryAt('https://github.com/acme/app.git')
        if (repository === null) return null
        const addresses = addressesOf(repository)
        const file = addresses.file({ revision: { kind: 'branch', name: 'main' }, path: 'src/index.ts', lines: { from: 12, to: null } })
        return { file, read: addresses.read(file), page: repositoryOfPage(file).base }
      },
      { kind: 'require' }
    )
    expect(written).toEqual({
      file: 'https://github.com/acme/app/blob/main/src/index.ts#L12',
      read: { kind: 'file', path: 'src/index.ts' },
      page: 'https://github.com/acme/app',
    })
  })

  it('checks a run-state document and writes its path from the runs entry', () => {
    const checked = consumer.run(
      () => {
        const { checkWire, isRunStateName, RUN_BOUNDS, runStatePaths } = require('@hyperfrontend/forge/runs')
        return {
          problem: checkWire('end', { schema: 2, outcome: 'success', legs: null }),
          holds: checkWire('end', { schema: 1, outcome: 'success', legs: { linux: 'success' } }),
          name: isRunStateName('project', '@acme/app-core'),
          reports: RUN_BOUNDS.taskReports,
          path: runStatePaths('acme-app').results({ host: 'ci', run: '8127', attempt: 2 }, 'linux'),
        }
      },
      { kind: 'require' }
    )
    expect(checked).toEqual({
      problem: { code: 'schema-unknown', member: 'schema' },
      holds: null,
      name: true,
      reports: 500,
      path: '/v1/acme-app/runs/ci/8127/attempts/2/legs/linux/results',
    })
  })
})
