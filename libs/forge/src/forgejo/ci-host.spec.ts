import type { CiHost, CiHostOptions } from '../ci-host'
import { describe, expect, it } from '@hyperfrontend/testing'
import { answer, fakeFetch, memoryFiles } from '../rest/__test-utils__/ci'
import { FORGEJO_CHANGE, FORGEJO_CHANGE_PAYLOAD, FORGEJO_PUSH } from '../rest/__test-utils__/recorded/ci-forgejo'
import { forgejoActionsHost, forgejoCiHostOf } from './ci-host'

type Variables = Readonly<Record<string, string | undefined>>

const EVENT_PATH = FORGEJO_PUSH['FORGEJO_EVENT_PATH'] as string

// how: The host of a job, which the case expects there to be.
function hostOf(variables: Variables, options: Partial<CiHostOptions> = {}): CiHost {
  const { value, reason } = forgejoActionsHost(variables, { files: memoryFiles({ [EVENT_PATH]: FORGEJO_CHANGE_PAYLOAD }), ...options })
  if (value === null) throw new Error(reason)
  return value
}

describe('forgejoActionsHost', () => {
  it('answers why there is no host outside a Forgejo Actions job', () => {
    expect(forgejoActionsHost({ GITHUB_ACTIONS: 'true' }, { files: memoryFiles() })).toEqual({
      value: null,
      reason: 'not a Forgejo Actions job',
    })
  })

  it.each([
    ['no run', { FORGEJO_RUN_ID: undefined }, 'the job names no run'],
    ['no commit', { FORGEJO_SHA: '' }, 'the job names no commit'],
    [
      'an unreadable event',
      { FORGEJO_EVENT_NAME: 'pull_request', FORGEJO_EVENT_PATH: '/missing.json' },
      "the pull request's event could not be read",
    ],
  ])('answers why there is no host with %s', (_case, variables, reason) => {
    expect(forgejoActionsHost({ ...FORGEJO_PUSH, ...variables }, { files: memoryFiles() })).toEqual({ value: null, reason })
  })

  it("answers why there is no host when a pull request's event lacks a member", () => {
    const files = memoryFiles({ [EVENT_PATH]: '{"pull_request":{"number":5,"head":{"sha":"def"}}}' })
    expect(forgejoActionsHost(FORGEJO_CHANGE, { files }).reason).toBe("the pull request's event could not be read")
  })

  it('reads only the variables named FORGEJO_', () => {
    expect(forgejoActionsHost({ ...FORGEJO_PUSH, FORGEJO_RUN_ID: undefined }, { files: memoryFiles() }).reason).toBe('the job names no run')
  })

  it('throws for a bad option, even outside a Forgejo Actions job', () => {
    expect(() => forgejoActionsHost({}, { files: memoryFiles(), now: 0 } as unknown as CiHostOptions)).toThrow(
      'Invalid CI host options:\n  - "now" must be a function.'
    )
  })

  it('reads the run of a push', () => {
    expect(hostOf(FORGEJO_PUSH).run).toEqual({
      id: '9001',
      attempt: 1,
      sequence: 7,
      url: 'https://codeberg.org/acme/app/actions/runs/7',
      jobUrl: null,
      commit: 'abc',
      ref: 'refs/heads/main',
      trigger: 'push',
      actor: 'someone',
      change: null,
    })
  })

  it('reads the run of a pull request from its event, the head checked out', () => {
    expect(hostOf(FORGEJO_CHANGE).run).toEqual(
      expect.objectContaining({
        commit: 'def',
        ref: null,
        trigger: 'change',
        change: {
          id: '5',
          head: 'def',
          headBranch: 'topic',
          baseBranch: 'main',
          fork: false,
          labels: ['docs'],
          checkout: 'head',
          title: 'Add a login page',
        },
      })
    )
  })

  it.each([
    ['workflow_dispatch', 'manual'],
    ['schedule', 'schedule'],
    ['pull_request_target', 'other'],
  ])('reads the event %s as the trigger %s', (event, trigger) => {
    expect(hostOf({ ...FORGEJO_PUSH, FORGEJO_EVENT_NAME: event }).run.trigger).toBe(trigger)
  })

  it('reads a later attempt of a run', () => {
    expect(hostOf({ ...FORGEJO_PUSH, FORGEJO_RUN_ATTEMPT: '2' }).run.attempt).toBe(2)
  })

  it('reads a run without an attempt, a number, a ref or an actor', () => {
    const { run } = hostOf({
      ...FORGEJO_PUSH,
      FORGEJO_RUN_ATTEMPT: undefined,
      FORGEJO_RUN_NUMBER: undefined,
      FORGEJO_REF: undefined,
      FORGEJO_ACTOR: undefined,
    })
    expect({ attempt: run.attempt, sequence: run.sequence, url: run.url, ref: run.ref, actor: run.actor }).toEqual({
      attempt: 1,
      sequence: null,
      url: null,
      ref: null,
      actor: null,
    })
  })

  it.each([
    ['the server', { FORGEJO_SERVER_URL: undefined }],
    ['the repository', { FORGEJO_REPOSITORY: '' }],
  ])('reads no run page without %s', (_case, variables) => {
    expect(hostOf({ ...FORGEJO_PUSH, ...variables }).run.url).toBeNull()
  })

  it('folds a block with the markers Forgejo documents', () => {
    expect(hostOf(FORGEJO_PUSH).log.group('Coverage', ['lines 93.4%'])).toEqual(['##[group]Coverage', 'lines 93.4%', '##[endgroup]'])
  })

  it('lists no annotations', () => {
    expect(hostOf(FORGEJO_PUSH).log.annotation).toBeNull()
  })

  it('hands values to later jobs in one append to the output file', () => {
    const files = memoryFiles()
    const host = hostOf({ ...FORGEJO_PUSH, FORGEJO_OUTPUT: 'output.txt' }, { files })
    host.handOff({ digest: 'd' })
    host.fanOut(['linux'])
    expect(files.textOf('output.txt')).toBe('digest=d\nlegs=["linux"]\n')
  })

  it('refuses a value that spans lines', () => {
    expect(() => hostOf({ ...FORGEJO_PUSH, FORGEJO_OUTPUT: 'output.txt' }).handOff({ title: 'one\r\ntwo' })).toThrow(
      'the value of title spans lines, which an output file reads as more outputs'
    )
  })

  it('hands nothing on without an output file', () => {
    const files = memoryFiles()
    hostOf(FORGEJO_PUSH, { files }).handOff({ digest: 'd' })
    expect(files.appends()).toBe(0)
  })

  it('appends the summary as it is given', () => {
    const files = memoryFiles()
    hostOf({ ...FORGEJO_PUSH, FORGEJO_STEP_SUMMARY: 'summary.md' }, { files }).summary?.('## Coverage\n')
    expect(files.textOf('summary.md')).toBe('## Coverage\n')
  })

  it('shows no summary without a summary file', () => {
    expect(hostOf(FORGEJO_PUSH).summary).toBeNull()
  })

  it('names the variables that hold the credentials of the job, under both prefixes', () => {
    expect(hostOf(FORGEJO_PUSH).credentialVariables).toEqual([
      'FORGEJO_TOKEN',
      'GITHUB_TOKEN',
      'ACTIONS_ID_TOKEN_REQUEST_URL',
      'ACTIONS_ID_TOKEN_REQUEST_TOKEN',
      'ACTIONS_RUNTIME_TOKEN',
      'ACTIONS_RUNTIME_URL',
      'ACTIONS_RESULTS_URL',
      'ACTIONS_CACHE_URL',
    ])
  })

  it('can neither start a run, list its jobs nor ask for a token without the token and the request variables', () => {
    const host = hostOf(FORGEJO_PUSH)
    expect({ startRun: host.startRun, jobs: host.jobs, workloadToken: host.workloadToken }).toEqual({
      startRun: null,
      jobs: null,
      workloadToken: null,
    })
  })

  it('lists the jobs of the run through the fetch it is given', async () => {
    const { fetch, sent } = fakeFetch(() => answer(200, []))
    await hostOf({ ...FORGEJO_PUSH, FORGEJO_TOKEN: 'a-token' }, { fetch }).jobs?.()
    expect(sent.map((request) => request.address)).toEqual(['https://codeberg.org/api/v1/repos/acme/app/actions/runs/9001/jobs'])
  })

  it('names the host in a failure of the token request', async () => {
    const variables = {
      ...FORGEJO_PUSH,
      ACTIONS_ID_TOKEN_REQUEST_URL: 'https://codeberg.org/oidc?v=1',
      ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'b',
    }
    const fetch = async (): Promise<Response> => {
      throw new TypeError('fetch failed')
    }
    await expect(hostOf(variables, { fetch }).workloadToken?.('aud')).rejects.toThrow('Forgejo did not answer the token request')
  })
})

describe('forgejoCiHostOf', () => {
  it('answers null outside a Forgejo Actions job, for whoever asks next', () => {
    expect(forgejoCiHostOf({ GITHUB_ACTIONS: 'true' }, { files: memoryFiles() })).toBeNull()
  })
})

describe('the repository of a Forgejo Actions job', () => {
  it('names the host by the scheme of its addresses', () => {
    expect(hostOf(FORGEJO_PUSH).kind).toBe('forgejo')
  })

  it('reads the repository on the server the job names', () => {
    expect(hostOf(FORGEJO_PUSH).repository).toEqual({
      host: { kind: 'forgejo', origin: 'https://codeberg.org', numbering: 'shared' },
      path: 'acme/app',
      base: 'https://codeberg.org/acme/app',
    })
  })

  it('reads a repository on an instance at any origin', () => {
    expect(hostOf({ ...FORGEJO_PUSH, FORGEJO_SERVER_URL: 'https://git.acme.example:3000' }).repository?.base).toBe(
      'https://git.acme.example:3000/acme/app'
    )
  })

  it('reads an instance mounted below its origin without the mount', () => {
    expect(hostOf({ ...FORGEJO_PUSH, FORGEJO_SERVER_URL: 'https://example.com/forgejo' }).repository?.base).toBe(
      'https://example.com/acme/app'
    )
  })

  it("keeps the mount in the run's page", () => {
    expect(hostOf({ ...FORGEJO_PUSH, FORGEJO_SERVER_URL: 'https://example.com/forgejo' }).run.url).toBe(
      'https://example.com/forgejo/acme/app/actions/runs/7'
    )
  })

  it.each([
    ['without the server', { FORGEJO_SERVER_URL: undefined }],
    ['without the repository', { FORGEJO_REPOSITORY: undefined }],
    ['with an empty repository', { FORGEJO_REPOSITORY: '' }],
    ['with a server that is no address', { FORGEJO_SERVER_URL: 'codeberg.org' }],
  ])('names no repository %s', (_case, variables) => {
    expect(hostOf({ ...FORGEJO_PUSH, ...variables }).repository).toBeNull()
  })
})
