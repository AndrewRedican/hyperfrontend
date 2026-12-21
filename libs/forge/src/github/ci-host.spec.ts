import type { CiHost, CiHostOptions } from '../ci-host'
import type { MemoryFiles } from '../rest/__test-utils__/ci'
import { describe, expect, it } from '@hyperfrontend/testing'
import { answer, fakeFetch, memoryFiles } from '../rest/__test-utils__/ci'
import { GITHUB_CHANGE, GITHUB_CHANGE_PAYLOAD, GITHUB_PUSH } from '../rest/__test-utils__/recorded/ci-github'
import { githubActionsHost, githubCiHostOf } from './ci-host'

type Variables = Readonly<Record<string, string | undefined>>

const EVENT_PATH = GITHUB_PUSH['GITHUB_EVENT_PATH'] as string

// how: The host of a job, which the case expects there to be.
function hostOf(variables: Variables, options: Partial<CiHostOptions> = {}): CiHost {
  const { value, reason } = githubActionsHost(variables, { files: memoryFiles({ [EVENT_PATH]: GITHUB_CHANGE_PAYLOAD }), ...options })
  if (value === null) throw new Error(reason)
  return value
}

// how: The host of a job with an output file, and the files.
function withOutput(variables: Variables = {}): { host: CiHost; files: MemoryFiles } {
  const files = memoryFiles()
  return { host: hostOf({ ...GITHUB_PUSH, GITHUB_OUTPUT: 'output.txt', ...variables }, { files }), files }
}

describe('githubActionsHost', () => {
  it('answers why there is no host outside a workflow job', () => {
    expect(githubActionsHost({}, { files: memoryFiles() })).toEqual({ value: null, reason: 'not a GitHub Actions job' })
  })

  it('reads the markers of other hosts only in a workflow job', () => {
    expect(githubActionsHost({ FORGEJO_ACTIONS: 'true', GITEA_ACTIONS: 'true' }, { files: memoryFiles() }).reason).toBe(
      'not a GitHub Actions job'
    )
  })

  it('turns a Forgejo Actions job away', () => {
    expect(githubActionsHost({ ...GITHUB_PUSH, FORGEJO_ACTIONS: 'true', GITEA_ACTIONS: 'true' }, { files: memoryFiles() })).toEqual({
      value: null,
      reason: 'a Forgejo Actions job, which forgejoActionsHost reads',
    })
  })

  it('turns a Gitea Actions job away', () => {
    expect(githubActionsHost({ ...GITHUB_PUSH, GITEA_ACTIONS: 'true' }, { files: memoryFiles() }).reason).toBe(
      'a Gitea Actions job, or a Forgejo Actions job on a runner before v7, which no adapter of this package reads'
    )
  })

  it.each([
    ['no run', { GITHUB_RUN_ID: undefined }, 'the job names no run'],
    ['an empty run', { GITHUB_RUN_ID: '' }, 'the job names no run'],
    ['no commit', { GITHUB_SHA: undefined }, 'the job names no commit'],
    [
      'an unreadable event',
      { GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: '/missing.json' },
      "the pull request's event could not be read",
    ],
    ['no event file', { GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: undefined }, "the pull request's event could not be read"],
  ])('answers why there is no host with %s', (_case, variables, reason) => {
    expect(githubActionsHost({ ...GITHUB_PUSH, ...variables }, { files: memoryFiles() })).toEqual({ value: null, reason })
  })

  it("answers why there is no host when a pull request's event lacks a member", () => {
    const files = memoryFiles({ [EVENT_PATH]: '{"pull_request":{"number":5}}' })
    expect(githubActionsHost(GITHUB_CHANGE, { files }).reason).toBe("the pull request's event could not be read")
  })

  it('throws for a bad option, even outside a workflow job', () => {
    expect(() => githubActionsHost({}, { files: memoryFiles(), legs: 'linux' } as unknown as CiHostOptions)).toThrow(
      'Invalid CI host options:\n  - "legs" must be a list of names.'
    )
  })

  it('reads the run of a push', () => {
    expect(hostOf(GITHUB_PUSH).run).toEqual({
      id: '42',
      attempt: 2,
      sequence: 7,
      url: 'https://github.com/o/r/actions/runs/42',
      jobUrl: null,
      commit: 'abc',
      ref: 'refs/heads/main',
      trigger: 'push',
      actor: 'someone',
      change: null,
    })
  })

  it('reads the run of a pull request from its event, whose head is the commit', () => {
    expect(hostOf(GITHUB_CHANGE).run).toEqual(
      expect.objectContaining({
        commit: 'def',
        ref: null,
        trigger: 'change',
        actor: 'other',
        change: {
          id: '5',
          head: 'def',
          headBranch: 'topic',
          baseBranch: 'main',
          fork: false,
          labels: ['pipeline-run-all'],
          checkout: 'merged',
          title: 'Forge service and webhook entries',
        },
      })
    )
  })

  it('reads the payload once, when the factory is called', () => {
    let reads = 0
    const files = memoryFiles({ [EVENT_PATH]: GITHUB_CHANGE_PAYLOAD })
    const host = hostOf(GITHUB_CHANGE, {
      files: {
        ...files,
        readText: (path: string) => {
          reads += 1
          return files.readText(path)
        },
      },
    })
    expect({ reads, title: host.run.change?.title }).toEqual({ reads: 1, title: 'Forge service and webhook entries' })
  })

  it.each([
    ['workflow_dispatch', 'manual'],
    ['schedule', 'schedule'],
    ['pull_request_target', 'other'],
    ['constructor', 'other'],
    [undefined, 'other'],
  ])('reads the event %s as the trigger %s', (event, trigger) => {
    expect(hostOf({ ...GITHUB_PUSH, GITHUB_EVENT_NAME: event }).run.trigger).toBe(trigger)
  })

  it('reads a run without a number, an attempt, a ref or an actor', () => {
    const { run } = hostOf({
      ...GITHUB_PUSH,
      GITHUB_RUN_NUMBER: 'x',
      GITHUB_RUN_ATTEMPT: undefined,
      GITHUB_REF: undefined,
      GITHUB_ACTOR: undefined,
      GITHUB_TRIGGERING_ACTOR: '',
    })
    expect({ sequence: run.sequence, attempt: run.attempt, ref: run.ref, actor: run.actor }).toEqual({
      sequence: null,
      attempt: 1,
      ref: null,
      actor: null,
    })
  })

  it.each(['', '0', 'NaN', 'x'])('reads the attempt %j as 1', (attempt) => {
    expect(hostOf({ ...GITHUB_PUSH, GITHUB_RUN_ATTEMPT: attempt }).run.attempt).toBe(1)
  })

  it('reads the run page on the server the job names', () => {
    expect(hostOf({ ...GITHUB_PUSH, GITHUB_SERVER_URL: 'https://ghe.example' }).run.url).toBe('https://ghe.example/o/r/actions/runs/42')
  })

  it('reads the run page on github.com where the server is empty', () => {
    expect(hostOf({ ...GITHUB_PUSH, GITHUB_SERVER_URL: '' }).run.url).toBe('https://github.com/o/r/actions/runs/42')
  })

  it('reads no run page without the repository', () => {
    expect(hostOf({ ...GITHUB_PUSH, GITHUB_REPOSITORY: undefined }).run.url).toBeNull()
  })

  it('reads the page of the job from the check run id the workflow hands the step', () => {
    expect(hostOf({ ...GITHUB_PUSH, JOB_CHECK_RUN_ID: '9001' }, { checkRunVariable: 'JOB_CHECK_RUN_ID' }).run.jobUrl).toBe(
      'https://github.com/o/r/actions/runs/42/job/9001'
    )
  })

  it.each([
    ['no variable is named', { JOB_CHECK_RUN_ID: '9001' }, {}],
    ['the variable is unset', {}, { checkRunVariable: 'JOB_CHECK_RUN_ID' }],
    ['the variable is empty', { JOB_CHECK_RUN_ID: '' }, { checkRunVariable: 'JOB_CHECK_RUN_ID' }],
    ['there is no run page', { JOB_CHECK_RUN_ID: '9001', GITHUB_REPOSITORY: undefined }, { checkRunVariable: 'JOB_CHECK_RUN_ID' }],
  ])('reads no page of the job where %s', (_case, variables, options) => {
    expect(hostOf({ ...GITHUB_PUSH, ...variables }, options).run.jobUrl).toBeNull()
  })

  it('folds a block with the workflow commands', () => {
    expect(hostOf(GITHUB_PUSH).log.group('lib-a:build (success, 3s)', ['one', 'two'])).toEqual([
      '::group::lib-a:build (success, 3s)',
      'one',
      'two',
      '::endgroup::',
    ])
  })

  it('escapes the title of an annotation as a property and the message as data', () => {
    expect(hostOf(GITHUB_PUSH).log.annotation?.('error', '100% broke,\r\nhere', 'lib-a:test failed')).toBe(
      '::error title=lib-a%3Atest failed::100%25 broke,%0D%0Ahere'
    )
  })

  it('escapes a comma in the title of an annotation', () => {
    expect(hostOf(GITHUB_PUSH).log.annotation?.('error', 'x', 'a,b failed')).toBe('::error title=a%2Cb failed::x')
  })

  it('writes a notice without a title', () => {
    expect(hostOf(GITHUB_PUSH).log.annotation?.('notice', 'check runs are off')).toBe('::notice::check runs are off')
  })

  it('hands values to later jobs in one append to the output file', () => {
    const { host, files } = withOutput()
    host.handOff({ 'has-work': 'true', digest: 'd' })
    expect({ text: files.textOf('output.txt'), appends: files.appends() }).toEqual({ text: 'has-work=true\ndigest=d\n', appends: 1 })
  })

  it('creates the output file for an empty batch', () => {
    const { host, files } = withOutput()
    host.handOff({})
    expect(files.textOf('output.txt')).toBe('')
  })

  it('hands the legs on as a list', () => {
    const { host, files } = withOutput()
    host.fanOut(['linux', 'macos'])
    expect(files.textOf('output.txt')).toBe('legs=["linux","macos"]\n')
  })

  it.each([
    ['a name that is no output name', { digest: 'd', 'has work': 'true' }, 'has work is no output name'],
    [
      'a value that spans lines',
      { digest: 'd', title: 'one\ntwo' },
      'the value of title spans lines, which an output file reads as more outputs',
    ],
  ])('refuses %s', (_case, values, message) => {
    expect(() => withOutput().host.handOff(values)).toThrow(message)
  })

  it('writes nothing of a batch it refuses', () => {
    const { host, files } = withOutput()
    try {
      host.handOff({ digest: 'd', title: 'one\ntwo' })
    } catch {
      // why: the refusal is the case above; this one reads the file it leaves
    }
    expect(files.textOf('output.txt')).toBeUndefined()
  })

  it.each([
    ['no output file', {}],
    ['an empty output file', { GITHUB_OUTPUT: '' }],
  ])('hands nothing on with %s', (_case, variables) => {
    const files = memoryFiles()
    hostOf({ ...GITHUB_PUSH, ...variables }, { files }).handOff({ 'has-work': 'true' })
    expect(files.appends()).toBe(0)
  })

  it('appends the summary as it is given', () => {
    const files = memoryFiles({ 'summary.md': '# before\n' })
    hostOf({ ...GITHUB_PUSH, GITHUB_STEP_SUMMARY: 'summary.md' }, { files }).summary?.('## after\n\n')
    expect(files.textOf('summary.md')).toBe('# before\n## after\n\n')
  })

  it.each([
    ['no summary file', {}],
    ['an empty summary file', { GITHUB_STEP_SUMMARY: '' }],
  ])('shows no summary with %s', (_case, variables) => {
    expect(hostOf({ ...GITHUB_PUSH, ...variables }).summary).toBeNull()
  })

  it('names the variables that hold the credentials of the job', () => {
    expect(hostOf(GITHUB_PUSH).credentialVariables).toEqual([
      'GITHUB_TOKEN',
      'ACTIONS_ID_TOKEN_REQUEST_URL',
      'ACTIONS_ID_TOKEN_REQUEST_TOKEN',
      'ACTIONS_RUNTIME_TOKEN',
      'ACTIONS_RUNTIME_URL',
      'ACTIONS_RESULTS_URL',
      'ACTIONS_CACHE_URL',
    ])
  })

  it.each([
    ['no token', {}],
    ['an empty token', { GITHUB_TOKEN: '' }],
  ])('can neither start a run, list its jobs nor ask for a token with %s', (_case, variables) => {
    const host = hostOf({ ...GITHUB_PUSH, ...variables })
    expect({ startRun: host.startRun, jobs: host.jobs, workloadToken: host.workloadToken }).toEqual({
      startRun: null,
      jobs: null,
      workloadToken: null,
    })
  })

  it('asks the identity provider for a token through the fetch it is given', async () => {
    const { fetch } = fakeFetch(() => answer(200, { value: 'jwt' }))
    const variables = { ...GITHUB_PUSH, ACTIONS_ID_TOKEN_REQUEST_URL: 'https://id.example/token?v=1', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'b' }
    expect(await hostOf(variables, { fetch }).workloadToken?.('https://run-state.example')).toBe('jwt')
  })

  it('names the host in a failure of the token request', async () => {
    const variables = { ...GITHUB_PUSH, ACTIONS_ID_TOKEN_REQUEST_URL: 'https://id.example/token?v=1', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'b' }
    const fetch = async (): Promise<Response> => {
      throw new TypeError('fetch failed')
    }
    await expect(hostOf(variables, { fetch }).workloadToken?.('aud')).rejects.toThrow('GitHub did not answer the token request')
  })
})

describe('githubCiHostOf', () => {
  it('answers null outside a workflow job, for whoever asks next', () => {
    expect(githubCiHostOf({}, { files: memoryFiles() })).toBeNull()
  })
})

describe('the repository of a workflow job', () => {
  it('names the host by the scheme of its addresses', () => {
    expect(hostOf(GITHUB_PUSH).kind).toBe('github')
  })

  it('reads the repository on the server the job names', () => {
    expect(hostOf(GITHUB_PUSH).repository).toEqual({
      host: { kind: 'github', origin: 'https://github.com', numbering: 'shared' },
      path: 'o/r',
      base: 'https://github.com/o/r',
    })
  })

  it('reads a repository on github.com where the job names no server', () => {
    expect(hostOf({ ...GITHUB_PUSH, GITHUB_SERVER_URL: undefined }).repository?.base).toBe('https://github.com/o/r')
  })

  it('reads a repository on a GitHub Enterprise Server, whose name need not say GitHub', () => {
    expect(hostOf({ ...GITHUB_PUSH, GITHUB_SERVER_URL: 'https://code.acme.example' }).repository?.base).toBe(
      'https://code.acme.example/o/r'
    )
  })

  it.each([
    ['without the repository', { GITHUB_REPOSITORY: undefined }],
    ['with an empty repository', { GITHUB_REPOSITORY: '' }],
    ['with a server that is no address', { GITHUB_SERVER_URL: 'not an address' }],
    ['with a server that is no web address', { GITHUB_SERVER_URL: 'ftp://github.example' }],
  ])('names no repository %s', (_case, variables) => {
    expect(hostOf({ ...GITHUB_PUSH, ...variables }).repository).toBeNull()
  })
})
