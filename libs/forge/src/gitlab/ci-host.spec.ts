import type { CiHost, CiHostOptions } from '../ci-host'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { describe, expect, it } from '@hyperfrontend/testing'
import { isForgeError } from '../error'
import { memoryFiles } from '../rest/__test-utils__/ci'
import { GITLAB_CHANGE, GITLAB_FORK_CHANGE, GITLAB_MERGED, GITLAB_PUSH } from '../rest/__test-utils__/recorded/ci-gitlab'
import { gitlabCiHost, gitlabCiHostOf } from './ci-host'

type Variables = Readonly<Record<string, string | undefined>>

// how: The host of a job, which the case expects there to be.
function hostOf(variables: Variables, options: Partial<CiHostOptions> = {}): CiHost {
  const { value, reason } = gitlabCiHost(variables, { files: memoryFiles(), ...options })
  if (value === null) throw new Error(reason)
  return value
}

// how: What asking a host for a token rejects with, as kind, message and detail, or the token it resolves.
async function tokenOutcome(host: CiHost, audience: string): Promise<unknown> {
  try {
    return await host.workloadToken?.(audience)
  } catch (error) {
    return isForgeError(error) ? { kind: error.kind, message: error.message, detail: error.detail } : error
  }
}

const AUDIENCES = { 'https://runs.example.com': 'RUNS_TOKEN', 'https://other.example.com': 'OTHER_TOKEN' }

describe('gitlabCiHost', () => {
  it('answers why there is no host outside a GitLab CI job', () => {
    expect(gitlabCiHost({ GITHUB_ACTIONS: 'true' }, { files: memoryFiles() })).toEqual({ value: null, reason: 'not a GitLab CI job' })
  })

  it.each([
    ['no pipeline', GITLAB_PUSH, { CI_PIPELINE_ID: undefined }, 'the job names no pipeline'],
    ['no commit', GITLAB_PUSH, { CI_COMMIT_SHA: '' }, 'the job names no commit'],
    ['no merge request', GITLAB_CHANGE, { CI_MERGE_REQUEST_IID: undefined }, "the merge request's variables could not be read"],
    [
      'no source branch',
      GITLAB_CHANGE,
      { CI_MERGE_REQUEST_SOURCE_BRANCH_NAME: undefined },
      "the merge request's variables could not be read",
    ],
    ['no target branch', GITLAB_CHANGE, { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' }, "the merge request's variables could not be read"],
    [
      'no source project',
      GITLAB_CHANGE,
      { CI_MERGE_REQUEST_SOURCE_PROJECT_ID: undefined },
      "the merge request's variables could not be read",
    ],
    ['no target project', GITLAB_CHANGE, { CI_MERGE_REQUEST_PROJECT_ID: undefined }, "the merge request's variables could not be read"],
    [
      'no commit in a merge request pipeline',
      GITLAB_CHANGE,
      { CI_COMMIT_SHA: undefined },
      "the merge request's variables could not be read",
    ],
    [
      'an empty source commit in a merged results pipeline',
      GITLAB_MERGED,
      { CI_MERGE_REQUEST_SOURCE_BRANCH_SHA: '' },
      "the merge request's variables could not be read",
    ],
  ])('answers why there is no host with %s', (_case, base, variables, reason) => {
    expect(gitlabCiHost({ ...base, ...variables }, { files: memoryFiles() })).toEqual({ value: null, reason })
  })

  it('throws for a bad option, even outside a GitLab CI job', () => {
    expect(() => gitlabCiHost({}, { files: memoryFiles(), handOffFile: '' })).toThrow(
      'Invalid CI host options:\n  - "handOffFile" must be a path.'
    )
  })

  it('reads the pipeline of a push', () => {
    expect(hostOf(GITLAB_PUSH).run).toEqual({
      id: '1500000001',
      attempt: 1,
      sequence: 12,
      url: 'https://gitlab.com/acme/app/-/pipelines/1500000001',
      jobUrl: 'https://gitlab.com/acme/app/-/jobs/9000000001',
      commit: 'abc',
      ref: 'refs/heads/main',
      trigger: 'push',
      actor: 'someone',
      change: null,
    })
  })

  it('reads a merge request pipeline, which runs on the source commit', () => {
    expect(hostOf(GITLAB_CHANGE).run).toEqual(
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
          labels: ['pipeline-run-all', 'docs'],
          checkout: 'head',
          title: 'Add a login page',
        },
      })
    )
  })

  it.each([
    ['merged results', 'merged_result'],
    ['merge train', 'merge_train'],
  ])('reads a %s pipeline as the merge, its head the source commit', (_case, type) => {
    const { change, commit } = hostOf({ ...GITLAB_MERGED, CI_MERGE_REQUEST_EVENT_TYPE: type }).run
    expect({ commit, checkout: change?.checkout, head: change?.head }).toEqual({ commit: 'def', checkout: 'merged', head: 'def' })
  })

  it('reads a merge request pipeline without an event type as one on the source commit', () => {
    expect(hostOf({ ...GITLAB_CHANGE, CI_MERGE_REQUEST_EVENT_TYPE: undefined }).run.change?.checkout).toBe('head')
  })

  it('reads a merge request from another project as a fork', () => {
    expect(hostOf({ ...GITLAB_CHANGE, CI_MERGE_REQUEST_SOURCE_PROJECT_ID: '1' }).run.change?.fork).toBe(true)
  })

  it('reads a merge request without labels or a title', () => {
    const { change } = hostOf({ ...GITLAB_CHANGE, CI_MERGE_REQUEST_LABELS: undefined, CI_MERGE_REQUEST_TITLE: '' }).run
    expect({ labels: change?.labels, title: change?.title }).toEqual({ labels: [], title: null })
  })

  it.each([
    ['web', 'manual'],
    ['schedule', 'schedule'],
    ['api', 'other'],
    ['parent_pipeline', 'other'],
    ['hasOwnProperty', 'other'],
  ])('reads the source %s as the trigger %s', (source, trigger) => {
    expect(hostOf({ ...GITLAB_PUSH, CI_PIPELINE_SOURCE: source }).run.trigger).toBe(trigger)
  })

  it.each([
    ['0', 1],
    ['2', 3],
    ['-1', 1],
    ['x', 1],
    ['', 1],
  ])('reads the retry count %j as the attempt %i', (count, attempt) => {
    expect(hostOf({ ...GITLAB_PUSH, CI_JOB_RETRY_COUNT: count }).run.attempt).toBe(attempt)
  })

  it('reads the ref of a tag', () => {
    expect(hostOf({ ...GITLAB_PUSH, CI_COMMIT_BRANCH: undefined, CI_COMMIT_TAG: 'v1.2.0' }).run.ref).toBe('refs/tags/v1.2.0')
  })

  it('reads a pipeline without a ref, a number, pages or an actor', () => {
    const { run } = hostOf({
      ...GITLAB_PUSH,
      CI_COMMIT_BRANCH: undefined,
      CI_PIPELINE_IID: 'x',
      CI_PIPELINE_URL: undefined,
      CI_JOB_URL: '',
      GITLAB_USER_LOGIN: undefined,
    })
    expect({ ref: run.ref, sequence: run.sequence, url: run.url, jobUrl: run.jobUrl, actor: run.actor }).toEqual({
      ref: null,
      sequence: null,
      url: null,
      jobUrl: null,
      actor: null,
    })
  })

  it('folds a block into a collapsed section stamped with the clock in seconds', () => {
    expect(hostOf(GITLAB_PUSH, { now: () => 1_797_760_800_999 }).log.group('Coverage', ['lines 93.4%'])).toEqual([
      '\x1b[0Ksection_start:1797760800:forge_section_1[collapsed=true]\r\x1b[0KCoverage',
      'lines 93.4%',
      '\x1b[0Ksection_end:1797760800:forge_section_1\r\x1b[0K',
    ])
  })

  it('names each section afresh', () => {
    const { log } = hostOf(GITLAB_PUSH, { now: () => 0 })
    expect([log.group('one', [])[1], log.group('two', [])[1]]).toEqual([
      '\x1b[0Ksection_end:0:forge_section_1\r\x1b[0K',
      '\x1b[0Ksection_end:0:forge_section_2\r\x1b[0K',
    ])
  })

  it('writes a line break of a heading as a space', () => {
    expect(hostOf(GITLAB_PUSH, { now: () => 0 }).log.group('one\r\ntwo', [])[0]).toBe(
      '\x1b[0Ksection_start:0:forge_section_1[collapsed=true]\r\x1b[0Kone  two'
    )
  })

  it('stamps a section with the time it is written where no clock is given', () => {
    const before = dateNow()
    const stamp = +((hostOf(GITLAB_PUSH).log.group('one', [])[0] as string).split(':')[1] as string)
    const after = dateNow()
    expect(stamp >= floor(before / 1000) && stamp <= floor(after / 1000)).toBe(true)
  })

  it('lists no annotations, shows no summary, and neither lists jobs nor starts a run', () => {
    const host = hostOf(GITLAB_PUSH)
    expect({ annotation: host.log.annotation, summary: host.summary, jobs: host.jobs, startRun: host.startRun }).toEqual({
      annotation: null,
      summary: null,
      jobs: null,
      startRun: null,
    })
  })

  it('hands values to later jobs in one append to the dotenv report', () => {
    const files = memoryFiles()
    hostOf(GITLAB_PUSH, { files, handOffFile: 'handoff.env' }).handOff({ COVERAGE: '93.4', legs: '["linux","macos"]' })
    expect({ text: files.textOf('handoff.env'), appends: files.appends() }).toEqual({
      text: 'COVERAGE=93.4\nlegs=["linux","macos"]\n',
      appends: 1,
    })
  })

  it('hands the legs on as a list', () => {
    const files = memoryFiles()
    hostOf(GITLAB_PUSH, { files, handOffFile: 'handoff.env' }).fanOut(['linux'])
    expect(files.textOf('handoff.env')).toBe('legs=["linux"]\n')
  })

  it('writes nothing for an empty batch, which a dotenv report refuses as an empty line', () => {
    const files = memoryFiles()
    hostOf(GITLAB_PUSH, { files, handOffFile: 'handoff.env' }).handOff({})
    expect(files.appends()).toBe(0)
  })

  it.each([
    ['a name with a hyphen', { COVERAGE: '93.4', 'has-work': 'true' }, 'has-work is no dotenv variable name'],
    ['a value that spans lines', { COVERAGE: '93.4', TITLE: 'one\ntwo' }, 'the value of TITLE spans lines, which a dotenv report refuses'],
  ])('refuses %s', (_case, values, message) => {
    expect(() => hostOf(GITLAB_PUSH, { handOffFile: 'handoff.env' }).handOff(values)).toThrow(message)
  })

  it('writes nothing of a batch it refuses', () => {
    const files = memoryFiles()
    try {
      hostOf(GITLAB_PUSH, { files, handOffFile: 'handoff.env' }).handOff({ COVERAGE: '93.4', TITLE: 'one\ntwo' })
    } catch {
      // why: the refusal is the case above; this one reads the file it leaves
    }
    expect(files.appends()).toBe(0)
  })

  it('refuses to hand off without the file the job declares', () => {
    expect(() => hostOf(GITLAB_PUSH).handOff({ COVERAGE: '93.4' })).toThrow(
      'gitlabCiHost was given no handOffFile: name the file the job declares under artifacts:reports:dotenv'
    )
  })

  it.each([
    ['without declared audiences', {}, {}],
    ['when no declared variable is set', { RUNS_TOKEN: '' }, { idTokenVariables: AUDIENCES }],
  ])('asks for no token %s', (_case, variables, options) => {
    expect(hostOf({ ...GITLAB_PUSH, ...variables }, options).workloadToken).toBeNull()
  })

  it('resolves the ID token declared for an audience', async () => {
    const host = hostOf({ ...GITLAB_PUSH, RUNS_TOKEN: 'eyJ.runs' }, { idTokenVariables: AUDIENCES })
    expect(await tokenOutcome(host, 'https://runs.example.com')).toBe('eyJ.runs')
  })

  it.each([
    ['an audience no token is declared for', 'https://elsewhere.example.com'],
    ['a declared audience whose variable is unset', 'https://other.example.com'],
    ['a built-in member', 'constructor'],
  ])('rejects %s', async (_case, audience) => {
    const host = hostOf({ ...GITLAB_PUSH, RUNS_TOKEN: 'eyJ.runs' }, { idTokenVariables: AUDIENCES })
    expect(await tokenOutcome(host, audience)).toEqual({
      kind: 'refused',
      message: `no ID token is declared for the audience ${audience}`,
      detail: 'no-id-token',
    })
  })

  it('names the variables that hold the credentials of the job, the declared ID tokens last', () => {
    expect(hostOf(GITLAB_PUSH, { idTokenVariables: AUDIENCES }).credentialVariables).toEqual([
      'CI_JOB_TOKEN',
      'CI_REPOSITORY_URL',
      'CI_REGISTRY_PASSWORD',
      'CI_DEPENDENCY_PROXY_PASSWORD',
      'CI_DEPLOY_PASSWORD',
      'RUNS_TOKEN',
      'OTHER_TOKEN',
    ])
  })
})

describe('gitlabCiHostOf', () => {
  it('answers null outside a GitLab CI job, for whoever asks next', () => {
    expect(gitlabCiHostOf({ CI: 'true' }, { files: memoryFiles() })).toBeNull()
  })
})

describe('the project of a GitLab CI job', () => {
  it('names the host by the scheme of its addresses', () => {
    expect(hostOf(GITLAB_PUSH).kind).toBe('gitlab')
  })

  it('reads the project on the server the job names', () => {
    expect(hostOf(GITLAB_PUSH).repository).toEqual({
      host: { kind: 'gitlab', origin: 'https://gitlab.com', numbering: 'separate' },
      path: 'acme/app',
      base: 'https://gitlab.com/acme/app',
    })
  })

  it('reads a project on gitlab.com where the job names no server', () => {
    expect(hostOf({ ...GITLAB_PUSH, CI_SERVER_URL: '' }).repository?.base).toBe('https://gitlab.com/acme/app')
  })

  it("reads the target project of a fork's merge request, not the fork the pipeline runs in", () => {
    expect(hostOf(GITLAB_FORK_CHANGE).repository?.path).toBe('acme/app')
  })

  it('reads an instance mounted below its origin as the origin and the path below the mount', () => {
    const variables = { ...GITLAB_PUSH, CI_SERVER_URL: 'https://example.com/gitlab' }
    expect(hostOf(variables).repository).toEqual({
      host: { kind: 'gitlab', origin: 'https://example.com', numbering: 'separate' },
      path: 'acme/app',
      base: 'https://example.com/acme/app',
    })
  })

  it.each([
    ['without the project', { CI_PROJECT_PATH: undefined }],
    ['with an empty project', { CI_PROJECT_PATH: '' }],
    ['with a server that is no address', { CI_SERVER_URL: 'gitlab' }],
  ])('names no project %s', (_case, variables) => {
    expect(hostOf({ ...GITLAB_PUSH, ...variables }).repository).toBeNull()
  })
})
