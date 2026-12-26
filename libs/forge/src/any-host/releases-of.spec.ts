import type { CiHost } from '../ci-host'
import type { ReleasesOfOptions } from './releases-of'
import { describe, expect, it } from '@hyperfrontend/testing'
import { forgejoActionsHost } from '../forgejo/ci-host'
import { githubActionsHost } from '../github/ci-host'
import { gitlabCiHost } from '../gitlab/ci-host'
import { answer, fakeFetch, memoryFiles } from '../rest/__test-utils__/ci'
import { FORGEJO_PUSH } from '../rest/__test-utils__/recorded/ci-forgejo'
import { GITHUB_PUSH } from '../rest/__test-utils__/recorded/ci-github'
import { GITLAB_PUSH } from '../rest/__test-utils__/recorded/ci-gitlab'
import { releasesOf } from './releases-of'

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

// how: The address of the first request `find` makes, through a fake fetch that answers nothing found to everything; what `find` answers is not this case's.
async function firstAsked(ci: CiHost, variables: Variables): Promise<string | undefined> {
  const { fetch, sent } = fakeFetch(() => answer(404, {}))
  await releasesOf(ci, variables, { fetch })
    .value?.find('v1.4.0')
    .catch(() => null)
  return sent[0]?.address
}

describe('releasesOf', () => {
  describe('checks the options before anything else', () => {
    it.each([
      ['a member that is no option', { notePrefix: 'tool:' }, '"notePrefix" is no option.'],
      ['a fetch that is not a function', { fetch: 'https://proxy.example' }, '"fetch" must be a function.'],
      ['options that are a text', 'fetch', 'The options must be an object.'],
    ])('throws for %s', (_case, options, problem) => {
      expect(() => releasesOf(SILENT, {}, options as ReleasesOfOptions)).toThrow(`Invalid release options:\n  - ${problem}`)
    })

    it('names every problem in one error', () => {
      expect(() => releasesOf(SILENT, {}, { colour: 'blue', fetch: 1 } as unknown as ReleasesOfOptions)).toThrow(
        'Invalid release options:\n  - "colour" is no option.\n  - "fetch" must be a function.'
      )
    })

    it('takes null as no options', () => {
      expect(releasesOf(SILENT, {}, null as unknown as ReleasesOfOptions).reason).toBe('The CI host does not say which host it runs on.')
    })
  })

  it('answers why there are none for a CI host that does not say its host', () => {
    expect(releasesOf(SILENT, GITHUB_JOB).reason).toBe('The CI host does not say which host it runs on.')
  })

  it("answers Forge's own reason for a CI host on Forge", () => {
    expect(releasesOf({ ...SILENT, kind: 'forge' }, {}).reason).toBe(
      'Forge v0 has no release pages; the artifact host holds release manifests'
    )
  })

  it('quotes a kind it has no adapter for', () => {
    expect(releasesOf({ ...SILENT, kind: 'bitbucket' }, {}).reason).toBe('No releases adapter for "bitbucket".')
  })

  it('cuts a long kind before it quotes it, so no line of its own reaches a log', () => {
    expect(releasesOf({ ...SILENT, kind: `${'a'.repeat(60)}\n${'b'.repeat(39)}` }, {}).reason).toBe(
      `No releases adapter for "${'a'.repeat(60)}\\nbbb".`
    )
  })

  it('quotes a kind that is no text without throwing', () => {
    expect(releasesOf({ ...SILENT, kind: Symbol('github') as unknown as string }, {}).reason).toBe(
      'No releases adapter for "Symbol(github)".'
    )
  })

  it.each([
    ['GitHub', 'github'],
    ['GitLab', 'gitlab'],
    ['Forgejo', 'forgejo'],
  ])("sends a job that names no repository to the %s adapter's page", (name, kind) => {
    expect(releasesOf({ ...SILENT, kind, repository: null }, {}).reason).toBe(
      `The CI job names no repository, or no server it is on: see the ${name} adapter's page.`
    )
  })

  it.each([
    ['github.com', githubActionsHost, GITHUB_JOB, 'https://api.github.com/repos/o/r/releases/tags/v1.4.0'],
    [
      'a GitHub Enterprise Server, at the API root its job names',
      githubActionsHost,
      { ...GITHUB_JOB, GITHUB_SERVER_URL: 'https://code.acme.example', GITHUB_API_URL: 'https://code.acme.example/api/v3' },
      'https://code.acme.example/api/v3/repos/o/r/releases/tags/v1.4.0',
    ],
    ['GitLab', gitlabCiHost, GITLAB_JOB, 'https://gitlab.com/api/v4/projects/acme%2Fapp/releases/v1.4.0'],
    ['Forgejo', forgejoActionsHost, FORGEJO_JOB, 'https://codeberg.org/api/v1/repos/acme/app/releases/tags/v1.4.0'],
  ])('reaches the releases of a job on %s', async (_case, factory, variables, address) => {
    expect(await firstAsked(ciOf(factory, variables), variables)).toBe(address)
  })

  it('never sends the token of github.com to an Enterprise Server', () => {
    const variables = { ...GITHUB_PUSH, GITHUB_SERVER_URL: 'https://code.acme.example', GH_TOKEN: 'the-token-of-github-com' }
    expect(releasesOf(ciOf(githubActionsHost, variables), variables).reason).toBe(
      'There is no token for https://code.acme.example: GH_TOKEN or GITHUB_TOKEN holds one for github.com, or for the server GITHUB_SERVER_URL names.'
    )
  })

  it('attaches with the fetch it is given, whatever the global one does', () => {
    const { fetch } = fakeFetch(() => answer(404, {}))
    expect(releasesOf(ciOf(forgejoActionsHost, FORGEJO_JOB), FORGEJO_JOB, { fetch }).value?.attach).not.toBeNull()
  })

  it('asks the host nothing until a member is called', () => {
    const { fetch, sent } = fakeFetch(() => answer(200, []))
    releasesOf(ciOf(forgejoActionsHost, FORGEJO_JOB), FORGEJO_JOB, { fetch })
    expect(sent).toEqual([])
  })

  it('opens the releases with the global fetch where none is given', () => {
    expect(releasesOf(ciOf(gitlabCiHost, GITLAB_JOB), GITLAB_JOB).value).not.toBeNull()
  })
})
