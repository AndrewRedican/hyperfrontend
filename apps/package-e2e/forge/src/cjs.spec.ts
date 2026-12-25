/**
 * CJS (CommonJS) E2E tests for `@hyperfrontend/forge`.
 *
 * The packed tarball is installed into a consumer outside the workspace and every test runs under plain Node
 * with no loader hooks, so the entries resolve and behave as a consumer's `require` sees them: the capability rule
 * and the error of the main entry, a remote taken apart, an address written for a known host, a run-state
 * document checked, and the run-state client reading and writing over a service it can reach.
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

  it("answers each host's change requests for the repository its variables are for", () => {
    const answers = consumer.run(
      () => {
        const { forgejoChangeRequests, forgejoEnvironment } = require('@hyperfrontend/forge/forgejo')
        const { githubChangeRequests, githubEnvironment } = require('@hyperfrontend/forge/github')
        const { gitlabChangeRequests, gitlabEnvironment } = require('@hyperfrontend/forge/gitlab')
        const { repositoryAt } = require('@hyperfrontend/forge/hosts')
        const variables = {
          GITHUB_TOKEN: 'a-token',
          GITLAB_TOKEN: 'a-token',
          FORGEJO_TOKEN: 'a-token',
          FORGEJO_SERVER_URL: 'https://codeberg.org',
        }
        const reasons = (github, gitlab, forgejo) => ({
          github: githubChangeRequests(githubEnvironment(repositoryAt(github), variables)).reason,
          gitlab: gitlabChangeRequests(gitlabEnvironment(repositoryAt(gitlab), variables)).reason,
          forgejo: forgejoChangeRequests(forgejoEnvironment(repositoryAt(forgejo), variables)).reason,
        })
        return {
          own: reasons('git@github.com:acme/app.git', 'git@gitlab.com:acme/app.git', 'https://codeberg.org/acme/app.git'),
          other: reasons('git@github.example.com:a/b.git', 'git@gitlab.example.com:a/b.git', 'git@forgejo.example.com:a/b.git'),
        }
      },
      { kind: 'require' }
    )
    expect(answers).toEqual({
      own: { github: null, gitlab: null, forgejo: null },
      other: {
        github: expect.stringContaining('There is no token for https://github.example.com'),
        gitlab: expect.stringContaining('There is no token for https://gitlab.example.com'),
        forgejo: expect.stringContaining('There is no token for https://forgejo.example.com'),
      },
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

  it("checks an ended test task's coverage and writes the coverage badges' addresses from the runs entry", () => {
    const checked = consumer.run(
      () => {
        const { badgeAddress, checkWire } = require('@hyperfrontend/forge/runs')
        const ended = {
          id: 'lib-app:test',
          state: 'ended',
          outcome: 'success',
          exitCode: 0,
          detail: null,
          startedAt: 1765000000000,
          endedAt: 1765000001000,
          inherited: null,
        }
        return {
          holds: checkWire('tasks', { schema: 1, tasks: [{ ...ended, coverage: null }] }),
          fails: checkWire('tasks', { schema: 1, tasks: [{ ...ended, coverage: { lines: { covered: 1, total: 1 } } }] }),
          address: badgeAddress('https://runs.example.com', 'acme-app', null, { kind: 'coverage', theme: 'dark' }),
        }
      },
      { kind: 'require' }
    )
    expect(checked).toEqual({
      holds: null,
      fails: { code: 'invalid', member: 'tasks[0].coverage.branches' },
      address: 'https://runs.example.com/v1/acme-app/coverage.svg?theme=dark',
    })
  })

  it('reads a document and loses a refused write from the runs client entry', () => {
    const seen = consumer.run(
      async () => {
        const { runStateClient } = require('@hyperfrontend/forge/runs/client')
        const fetch = async (address, init) =>
          init.method === 'GET'
            ? {
                status: 200,
                headers: { get: () => null },
                text: async () => '{"schema":1,"planned":["4f2a9c1e5b7d3a6f8c0e1d2b3a4f5c6d7e8f9a0b"]}',
              }
            : { status: 422, headers: { get: () => null }, text: async () => '{"schema":1,"code":"invalid","member":"phase"}' }
        const notices = []
        const client = runStateClient(
          {
            service: 'https://runs.example.com',
            tenant: 'acme-app',
            host: 'ci',
            audience: 'acme-run-state',
            ciHost: { workloadToken: async () => 'opaque' },
            notice: (message) => notices.push(message),
          },
          { fetch }
        )
        const planned = await client.planned(['4f2a9c1e5b7d3a6f8c0e1d2b3a4f5c6d7e8f9a0b'])
        const ref = { host: 'ci', run: '8127', attempt: 1 }
        await client.write.phase(ref, { schema: 1, phase: 'unknown', state: 'running', startedAt: 1765000000000 })
        const undelivered = await client.write.settle()
        return { planned, lost: undelivered.map((write) => `${write.write} ${write.why} ${write.detail}`), notices: notices.length }
      },
      { kind: 'require' }
    )
    expect(seen).toEqual({
      planned: ['4f2a9c1e5b7d3a6f8c0e1d2b3a4f5c6d7e8f9a0b'],
      lost: ['phase refused invalid'],
      notices: 1,
    })
  })

  it("verifies GitHub's published test delivery from the any-host entry", () => {
    const verified = consumer.run(
      () => {
        const { verifyWebhook } = require('@hyperfrontend/forge/any-host')
        const headers = { 'X-Hub-Signature-256': 'sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17' }
        return verifyWebhook('github', headers, 'Hello, World!', "It's a Secret to Everybody")
      },
      { kind: 'require' }
    )
    expect(verified).toBe(true)
  })

  it('verifies a signed GitLab delivery from the gitlab entry', () => {
    const verified = consumer.run(
      () => {
        const { verifyGitlabWebhook } = require('@hyperfrontend/forge/gitlab')
        const headers = {
          'webhook-id': 'msg_p5jXN8AQM9LWM0D4loKWxJek',
          'webhook-timestamp': '1614265330',
          'webhook-signature': 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=',
        }
        return verifyGitlabWebhook(headers, '{"test": 2432232314}', 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw', { now: 1614265330000 })
      },
      { kind: 'require' }
    )
    expect(verified).toBe(true)
  })

  it('reads a Forgejo Actions job from the any-host entry', () => {
    const id = consumer.run(
      () => {
        const { ciHostOf } = require('@hyperfrontend/forge/any-host')
        const variables = {
          FORGEJO_ACTIONS: 'true',
          GITHUB_ACTIONS: 'true',
          FORGEJO_RUN_ID: '9001',
          FORGEJO_EVENT_NAME: 'push',
          FORGEJO_SHA: '4f2a9c1',
          FORGEJO_REF: 'refs/heads/main',
        }
        const texts = new Map()
        const files = {
          readText: (path) => texts.get(path) ?? '',
          append: (path, text) => void texts.set(path, (texts.get(path) ?? '') + text),
        }
        return ciHostOf(variables, { files }).value?.run.id ?? null
      },
      { kind: 'require' }
    )
    expect(id).toBe('9001')
  })

  it('turns a Forgejo Actions job away from the github entry', () => {
    const reason = consumer.run(
      () => {
        const { githubActionsHost } = require('@hyperfrontend/forge/github')
        const variables = {
          FORGEJO_ACTIONS: 'true',
          GITHUB_ACTIONS: 'true',
          FORGEJO_RUN_ID: '9001',
          FORGEJO_EVENT_NAME: 'push',
          FORGEJO_SHA: '4f2a9c1',
          FORGEJO_REF: 'refs/heads/main',
        }
        const files = { readText: () => '', append: () => undefined }
        return githubActionsHost(variables, { files }).reason
      },
      { kind: 'require' }
    )
    expect(reason).toBe('a Forgejo Actions job, which forgejoActionsHost reads')
  })

  it("reads GitHub's published test delivery as another event from the any-host entry", () => {
    const reading = consumer.run(
      () => {
        const { readWebhook } = require('@hyperfrontend/forge/any-host')
        const headers = { 'X-Hub-Signature-256': 'sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17' }
        return readWebhook('github', headers, 'Hello, World!', "It's a Secret to Everybody")
      },
      { kind: 'require' }
    )
    expect(reading).toEqual({
      event: { kind: 'github', name: null, delivery: '3_1gIbsr1bCvZ2KQgJ7DpTGR3YHH9wpLKGiKNiGCmG8', type: 'other' },
      problem: null,
      member: null,
    })
  })

  it("reaches a Forgejo Actions job's change requests from the any-host entry", () => {
    const answered = consumer.run(
      () => {
        const { changeRequestsOf, ciHostOf } = require('@hyperfrontend/forge/any-host')
        const variables = {
          FORGEJO_ACTIONS: 'true',
          GITHUB_ACTIONS: 'true',
          FORGEJO_SERVER_URL: 'https://codeberg.org',
          FORGEJO_API_URL: 'https://codeberg.org/api/v1',
          FORGEJO_REPOSITORY: 'acme/app',
          FORGEJO_RUN_ID: '9001',
          FORGEJO_EVENT_NAME: 'push',
          FORGEJO_SHA: '4f2a9c1',
          FORGEJO_REF: 'refs/heads/main',
          FORGEJO_TOKEN: 'a-token',
        }
        const files = { readText: () => '', append: () => undefined }
        const ci = ciHostOf(variables, { files }).value
        return ci === null ? null : { kind: ci.kind, reason: changeRequestsOf(ci, variables).reason }
      },
      { kind: 'require' }
    )
    expect(answered).toEqual({ kind: 'forgejo', reason: null })
  })

  it("reaches a tag job's releases from the any-host entry, and each host's own from its entry", () => {
    const answered = consumer.run(
      () => {
        const { ciHostOf, releasesOf } = require('@hyperfrontend/forge/any-host')
        const { forgejoReleases } = require('@hyperfrontend/forge/forgejo')
        const { gitlabReleases } = require('@hyperfrontend/forge/gitlab')
        const variables = {
          FORGEJO_ACTIONS: 'true',
          GITHUB_ACTIONS: 'true',
          FORGEJO_SERVER_URL: 'https://codeberg.org',
          FORGEJO_API_URL: 'https://codeberg.org/api/v1',
          FORGEJO_REPOSITORY: 'acme/app',
          FORGEJO_RUN_ID: '9001',
          FORGEJO_EVENT_NAME: 'push',
          FORGEJO_SHA: '4f2a9c1',
          FORGEJO_REF: 'refs/tags/v1.4.0',
          FORGEJO_TOKEN: 'a-token',
        }
        const files = { readText: () => '', append: () => undefined }
        const ci = ciHostOf(variables, { files }).value
        if (ci === null) return null
        const { value: releases, reason } = releasesOf(ci, variables)
        return {
          reason,
          members: releases === null ? [] : Object.keys(releases),
          attaches: typeof releases?.attach,
          forgejo: forgejoReleases({ repository: null, token: null }).reason,
          gitlab: gitlabReleases({ repository: null, token: null }).reason,
        }
      },
      { kind: 'require' }
    )
    expect(answered).toEqual({
      reason: null,
      members: ['find', 'create', 'attach'],
      attaches: 'function',
      forgejo: 'No repository was given, so Forgejo has no releases to answer for.',
      gitlab: 'No repository was given, so GitLab has no releases to answer for.',
    })
  })
})
