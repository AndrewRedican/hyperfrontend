/**
 * ESM (ES Modules) E2E tests for `@hyperfrontend/forge`.
 *
 * The packed tarball is installed into a consumer outside the workspace and every test runs under plain Node
 * with no loader hooks, so the entries resolve and behave as a consumer's `import` sees them: the capability rule
 * and the error of the main entry, a remote taken apart, an address written for a known host, a run-state
 * document checked, and the run-state client reading and writing over a service it can reach.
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

  it('reads a change request from each host over the API of its repository', () => {
    const read = consumer.run(async () => {
      const { forgejoChangeRequests } = await import('@hyperfrontend/forge/forgejo')
      const { githubChangeRequests } = await import('@hyperfrontend/forge/github')
      const { gitlabChangeRequests } = await import('@hyperfrontend/forge/gitlab')
      const { repositoryAt } = await import('@hyperfrontend/forge/hosts')
      const side = { ref: 'feature/login', sha: '4f2a9c1', repo: { id: 1 } }
      const pull = { number: 42, title: 'Add a login page', state: 'open', merged_at: null, head: side, base: { ...side, ref: 'main' } }
      const merge = {
        iid: 42,
        title: 'Add a login page',
        state: 'opened',
        sha: '4f2a9c1',
        source_branch: 'feature/login',
        target_branch: 'main',
        source_project_id: 1,
        target_project_id: 1,
        web_url: 'https://gitlab.com/acme/app/-/merge_requests/42',
      }
      const asked = []
      const changesOn = (factory, remote, record) =>
        factory({
          repository: repositoryAt(remote),
          token: 'a-token',
          fetch: async (address) => {
            asked.push(address)
            return new Response(JSON.stringify(record))
          },
        }).value
      const answers = [
        await changesOn(githubChangeRequests, 'git@github.com:acme/app.git', {
          ...pull,
          html_url: 'https://github.com/acme/app/pull/42',
          labels: [{ name: 'feature' }],
        }).get('42'),
        await changesOn(gitlabChangeRequests, 'git@gitlab.com:acme/app.git', { ...merge, labels: ['feature'] }).get('42'),
        await changesOn(forgejoChangeRequests, 'https://codeberg.org/acme/app.git', {
          ...pull,
          html_url: 'https://codeberg.org/acme/app/pulls/42',
          labels: [{ name: 'feature' }],
        }).get('42'),
      ]
      return { asked, answers }
    })
    const answer = {
      id: '42',
      title: 'Add a login page',
      state: 'open',
      head: { branch: 'feature/login', commit: '4f2a9c1', fork: false },
      base: { branch: 'main' },
      labels: ['feature'],
    }
    expect(read).toEqual({
      asked: [
        'https://api.github.com/repos/acme/app/pulls/42',
        'https://gitlab.com/api/v4/projects/acme%2Fapp/merge_requests/42',
        'https://codeberg.org/api/v1/repos/acme/app/pulls/42',
      ],
      answers: [
        { ...answer, url: 'https://github.com/acme/app/pull/42' },
        { ...answer, url: 'https://gitlab.com/acme/app/-/merge_requests/42' },
        { ...answer, url: 'https://codeberg.org/acme/app/pulls/42' },
      ],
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

  it("checks an ended test task's coverage and writes the coverage badges' addresses from the runs entry", () => {
    const checked = consumer.run(async () => {
      const { badgeAddress, checkWire, runStatePaths } = await import('@hyperfrontend/forge/runs')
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
      const count = { covered: 9, total: 10 }
      return {
        holds: checkWire('tasks', { schema: 1, tasks: [{ ...ended, coverage: { lines: count, branches: count, functions: count } }] }),
        fails: checkWire('tasks', {
          schema: 1,
          tasks: [{ ...ended, coverage: { lines: { covered: 11, total: 10 }, branches: count, functions: count } }],
        }),
        path: runStatePaths('acme-app').coverageBadge,
        project: badgeAddress('https://runs.example.com', 'acme-app', 'lib-app', { kind: 'coverage' }),
        repository: badgeAddress('https://runs.example.com', 'acme-app', null, { theme: 'dark' }),
      }
    })
    expect(checked).toEqual({
      holds: null,
      fails: { code: 'invalid', member: 'tasks[0].coverage.lines.covered' },
      path: '/v1/acme-app/coverage.svg',
      project: 'https://runs.example.com/v1/acme-app/coverage.svg?project=lib-app',
      repository: 'https://runs.example.com/v1/acme-app/badge.svg?theme=dark',
    })
  })

  it('reads through the global fetch from the runs client entry, a missing document as null', () => {
    const read = consumer.run(async () => {
      const { createServer } = await import('node:http')
      const { runStateClient } = await import('@hyperfrontend/forge/runs/client')
      const asked: string[] = []
      const server = createServer((request, response) => {
        asked.push(`${request.method} ${request.url}`)
        response.statusCode = 404
        response.end()
      })
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
      const { port } = server.address() as { port: number }
      try {
        const client = runStateClient({
          service: `http://127.0.0.1:${port}/`,
          tenant: 'acme-app',
          host: 'ci',
          audience: 'acme-run-state',
          ciHost: null,
        })
        return { graph: await client.graph(), legs: await client.legs({ host: 'ci', run: '8127', attempt: 1 }), write: client.write, asked }
      } finally {
        server.close()
      }
    })
    expect(read).toEqual({
      graph: null,
      legs: [],
      write: null,
      asked: ['GET /v1/acme-app/graph', 'GET /v1/acme-app/runs/ci/8127/attempts/1/legs'],
    })
  })

  it('writes an attempt with a service key and settles it from the runs client entry', () => {
    const written = consumer.run(async () => {
      const { runStateClient } = await import('@hyperfrontend/forge/runs/client')
      const sent: string[] = []
      const fetch = async (address: string, init: { method: string; headers: Readonly<Record<string, string>> }) => {
        sent.push(`${init.method} ${address.slice('https://runs.example.com'.length)} ${init.headers['X-Api-Key']}`)
        return {
          status: sent.length === 1 ? 201 : 200,
          headers: { get: () => null },
          text: async () => '{"schema":1,"applied":true,"conflicts":[]}',
        }
      }
      const ciHost = { workloadToken: null } as never
      const client = runStateClient(
        { service: 'https://runs.example.com', tenant: 'acme-app', host: 'ci', audience: 'acme-run-state', ciHost, serviceKey: 'ci-key' },
        { fetch }
      )
      const ref = { host: 'ci', run: '8127', attempt: 1 }
      await client.write?.open(ref, {
        schema: 1,
        commit: '4f2a9c1e5b7d3a6f8c0e1d2b3a4f5c6d7e8f9a0b',
        ref: null,
        trigger: 'change',
        change: { id: '218', title: null },
        merges: null,
        actor: null,
        title: null,
        url: null,
        sequence: null,
        startedAt: 1765000000000,
      })
      await client.write?.close(ref, { schema: 1, outcome: 'success', legs: null })
      return { undelivered: await client.write?.settle(), sent }
    })
    expect(written).toEqual({
      undelivered: [],
      sent: ['PUT /v1/acme-app/runs/ci/8127/attempts/1 ci-key', 'PUT /v1/acme-app/runs/ci/8127/attempts/1/end ci-key'],
    })
  })

  it("verifies GitHub's published test delivery from the any-host entry", () => {
    const verified = consumer.run(async () => {
      const { verifyWebhook } = await import('@hyperfrontend/forge/any-host')
      const headers = { 'X-Hub-Signature-256': 'sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17' }
      return verifyWebhook('github', headers, 'Hello, World!', "It's a Secret to Everybody")
    })
    expect(verified).toBe(true)
  })

  it('verifies a signed GitLab delivery from the gitlab entry', () => {
    const verified = consumer.run(async () => {
      const { verifyGitlabWebhook } = await import('@hyperfrontend/forge/gitlab')
      const headers = {
        'webhook-id': 'msg_p5jXN8AQM9LWM0D4loKWxJek',
        'webhook-timestamp': '1614265330',
        'webhook-signature': 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=',
      }
      return verifyGitlabWebhook(headers, '{"test": 2432232314}', 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw', { now: 1614265330000 })
    })
    expect(verified).toBe(true)
  })

  it('reads a Forgejo Actions job from the any-host entry', () => {
    const id = consumer.run(async () => {
      const { ciHostOf } = await import('@hyperfrontend/forge/any-host')
      const variables = {
        FORGEJO_ACTIONS: 'true',
        GITHUB_ACTIONS: 'true',
        FORGEJO_RUN_ID: '9001',
        FORGEJO_EVENT_NAME: 'push',
        FORGEJO_SHA: '4f2a9c1',
        FORGEJO_REF: 'refs/heads/main',
      }
      const texts = new Map<string, string>()
      const files = {
        readText: (path: string): string => texts.get(path) ?? '',
        append: (path: string, text: string): void => void texts.set(path, (texts.get(path) ?? '') + text),
      }
      return ciHostOf(variables, { files }).value?.run.id ?? null
    })
    expect(id).toBe('9001')
  })

  it('turns a Forgejo Actions job away from the github entry', () => {
    const reason = consumer.run(async () => {
      const { githubActionsHost } = await import('@hyperfrontend/forge/github')
      const variables = {
        FORGEJO_ACTIONS: 'true',
        GITHUB_ACTIONS: 'true',
        FORGEJO_RUN_ID: '9001',
        FORGEJO_EVENT_NAME: 'push',
        FORGEJO_SHA: '4f2a9c1',
        FORGEJO_REF: 'refs/heads/main',
      }
      const files = { readText: (): string => '', append: (): void => undefined }
      return githubActionsHost(variables, { files }).reason
    })
    expect(reason).toBe('a Forgejo Actions job, which forgejoActionsHost reads')
  })

  it("reads GitHub's published test delivery as another event from the any-host entry", () => {
    const reading = consumer.run(async () => {
      const { readWebhook } = await import('@hyperfrontend/forge/any-host')
      const headers = { 'X-Hub-Signature-256': 'sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17' }
      return readWebhook('github', headers, 'Hello, World!', "It's a Secret to Everybody")
    })
    expect(reading).toEqual({
      event: { kind: 'github', name: null, delivery: '3_1gIbsr1bCvZ2KQgJ7DpTGR3YHH9wpLKGiKNiGCmG8', type: 'other' },
      problem: null,
      member: null,
    })
  })

  it("reaches a Forgejo Actions job's change requests from the any-host entry", () => {
    const answered = consumer.run(async () => {
      const { changeRequestsOf, ciHostOf } = await import('@hyperfrontend/forge/any-host')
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
      const files = { readText: (): string => '', append: (): void => undefined }
      const ci = ciHostOf(variables, { files }).value
      return ci === null ? null : { kind: ci.kind, reason: changeRequestsOf(ci, variables).reason }
    })
    expect(answered).toEqual({ kind: 'forgejo', reason: null })
  })

  it("reaches a tag job's releases from the any-host entry, and each host's own from its entry", () => {
    const answered = consumer.run(async () => {
      const { ciHostOf, releasesOf } = await import('@hyperfrontend/forge/any-host')
      const { forgejoReleases } = await import('@hyperfrontend/forge/forgejo')
      const { gitlabReleases } = await import('@hyperfrontend/forge/gitlab')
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
      const files = { readText: (): string => '', append: (): void => undefined }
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
    })
    expect(answered).toEqual({
      reason: null,
      members: ['find', 'create', 'attach'],
      attaches: 'function',
      forgejo: 'No repository was given, so Forgejo has no releases to answer for.',
      gitlab: 'No repository was given, so GitLab has no releases to answer for.',
    })
  })
})
