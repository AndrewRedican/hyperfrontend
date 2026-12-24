import type { CiHost } from '../ci-host'
import type { ChangeRequestsOfOptions } from './change-requests-of'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { forgejoActionsHost } from '../forgejo/ci-host'
import { githubActionsHost } from '../github/ci-host'
import { gitlabCiHost } from '../gitlab/ci-host'
import { answer, fakeFetch, memoryFiles } from '../rest/__test-utils__/ci'
import { FORGEJO_PUSH } from '../rest/__test-utils__/recorded/ci-forgejo'
import { GITHUB_PUSH } from '../rest/__test-utils__/recorded/ci-github'
import { GITLAB_PUSH } from '../rest/__test-utils__/recorded/ci-gitlab'
import { changeRequestsOf } from './change-requests-of'

type Variables = Readonly<Record<string, string | undefined>>

// how: The CI host of a job, which the case expects there to be.
function ciOf(factory: typeof githubActionsHost, variables: Variables): CiHost {
  const { value, reason } = factory(variables, { files: memoryFiles() })
  if (value === null) throw new Error(reason)
  return value
}

const GITHUB_JOB = { ...GITHUB_PUSH, GITHUB_TOKEN: 'a-token' }
const GITLAB_JOB = { ...GITLAB_PUSH, GITLAB_TOKEN: 'a-token' }
const FORGEJO_JOB = { ...FORGEJO_PUSH, FORGEJO_TOKEN: 'a-token' }

// note: A CI host built elsewhere, which says neither its host nor its repository.
const SILENT: CiHost = { ...ciOf(githubActionsHost, GITHUB_JOB), kind: undefined, repository: undefined }

// how: The address of the first request `find` makes, through a fake fetch that answers an empty list to everything; what `find` answers is not this case's.
async function firstAsked(ci: CiHost, variables: Variables): Promise<string | undefined> {
  const { fetch, sent } = fakeFetch(() => answer(200, []))
  await changeRequestsOf(ci, variables, { fetch })
    .value?.find('topic', 'main')
    .catch(() => null)
  return sent[0]?.address
}

describe('changeRequestsOf', () => {
  describe('checks the options before anything else', () => {
    it.each([
      ['a member that is no option', { colour: 'blue' }, '"colour" is no option.'],
      [
        'a prefix of the wrong form',
        { notePrefix: 'Tool' },
        '"notePrefix" must be 1 to 32 lower-case letters, digits, hyphens and colons, the first a letter or a digit.',
      ],
      ['a fetch that is not a function', { fetch: 'https://proxy.example' }, '"fetch" must be a function.'],
      ['options that are a text', 'tool:', 'The options must be an object.'],
    ])('throws for %s', (_case, options, problem) => {
      expect(() => changeRequestsOf(SILENT, {}, options as ChangeRequestsOfOptions)).toThrow(
        `Invalid change request options:\n  - ${problem}`
      )
    })

    it('names every problem in one error', () => {
      expect(() => changeRequestsOf(SILENT, {}, { fetch: 1, notePrefix: '' } as unknown as ChangeRequestsOfOptions)).toThrow(
        'Invalid change request options:\n  - "fetch" must be a function.\n' +
          '  - "notePrefix" must be 1 to 32 lower-case letters, digits, hyphens and colons, the first a letter or a digit.'
      )
    })

    it('takes null as no options', () => {
      expect(changeRequestsOf(SILENT, {}, null as unknown as ChangeRequestsOfOptions).reason).toBe(
        'The CI host does not say which host it runs on.'
      )
    })
  })

  it('answers why there are none for a CI host that does not say its host', () => {
    expect(changeRequestsOf(SILENT, GITHUB_JOB).reason).toBe('The CI host does not say which host it runs on.')
  })

  it("answers Forge's own reason for a CI host on Forge", () => {
    expect(changeRequestsOf({ ...SILENT, kind: 'forge' }, {}).reason).toBe("Forge v0 has no change requests; they are on the mirror's host")
  })

  it('quotes a kind it has no adapter for', () => {
    expect(changeRequestsOf({ ...SILENT, kind: 'bitbucket' }, {}).reason).toBe('No change-request adapter for "bitbucket".')
  })

  it('cuts a long kind before it quotes it, so no line of its own reaches a log', () => {
    expect(changeRequestsOf({ ...SILENT, kind: `${'a'.repeat(60)}\n${'b'.repeat(39)}` }, {}).reason).toBe(
      `No change-request adapter for "${'a'.repeat(60)}\\nbbb".`
    )
  })

  it('quotes a kind that is no text without throwing', () => {
    expect(changeRequestsOf({ ...SILENT, kind: Symbol('github') as unknown as string }, {}).reason).toBe(
      'No change-request adapter for "Symbol(github)".'
    )
  })

  it.each([
    ['GitHub', 'github'],
    ['GitLab', 'gitlab'],
    ['Forgejo', 'forgejo'],
  ])("sends a job that names no repository to the %s adapter's page", (name, kind) => {
    expect(changeRequestsOf({ ...SILENT, kind, repository: null }, {}).reason).toBe(
      `The CI job names no repository, or no server it is on: see the ${name} adapter's page.`
    )
  })

  it.each([
    ['github.com', githubActionsHost, GITHUB_JOB, 'https://api.github.com/repos/o/r'],
    [
      'a GitHub Enterprise Server, at the API root its job names',
      githubActionsHost,
      { ...GITHUB_JOB, GITHUB_SERVER_URL: 'https://code.acme.example', GITHUB_API_URL: 'https://code.acme.example/api/v3' },
      'https://code.acme.example/api/v3/repos/o/r',
    ],
    ['GitLab', gitlabCiHost, GITLAB_JOB, 'https://gitlab.com/api/v4/projects/acme%2Fapp/merge_requests'],
    ['Forgejo', forgejoActionsHost, FORGEJO_JOB, 'https://codeberg.org/api/v1/repos/acme/app/pulls'],
  ])('reaches the change requests of a job on %s', async (_case, factory, variables, address) => {
    expect(await firstAsked(ciOf(factory, variables), variables)).toEqual(expect.stringContaining(address))
  })

  it("never borrows a GitLab job's own token, which may not write a note", () => {
    const variables = { ...GITLAB_PUSH, CI_JOB_TOKEN: 'the-job-token' }
    expect(changeRequestsOf(ciOf(gitlabCiHost, variables), variables).reason).toBe(
      'There is no token for https://gitlab.com: GITLAB_TOKEN holds one for gitlab.com, or for the server CI_SERVER_URL names.'
    )
  })

  it('never sends the token of github.com to an Enterprise Server', () => {
    const variables = { ...GITHUB_PUSH, GITHUB_SERVER_URL: 'https://code.acme.example', GH_TOKEN: 'the-token-of-github-com' }
    expect(changeRequestsOf(ciOf(githubActionsHost, variables), variables).reason).toBe(
      'There is no token for https://code.acme.example: GH_TOKEN or GITHUB_TOKEN holds one for github.com, or for the server GITHUB_SERVER_URL names.'
    )
  })

  it('hands the prefix of the notes to the adapter', async () => {
    const { fetch, sent } = fakeFetch(() => answer(200, []))
    await changeRequestsOf(ciOf(githubActionsHost, GITHUB_JOB), GITHUB_JOB, { fetch, notePrefix: 'tool:' }).value?.setNote(
      '5',
      'checks',
      'ok'
    )
    const posted = sent.find((request) => request.init.method === 'POST')
    expect((parse((posted?.init.body as string | undefined) ?? '{}') as { body?: string }).body).toBe('<!-- tool:checks -->\nok')
  })

  it('asks the host nothing until a member is called', () => {
    const { fetch, sent } = fakeFetch(() => answer(200, []))
    changeRequestsOf(ciOf(forgejoActionsHost, FORGEJO_JOB), FORGEJO_JOB, { fetch })
    expect(sent).toEqual([])
  })
})
