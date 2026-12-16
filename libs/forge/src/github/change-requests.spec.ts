import type { HostEnvironment } from '../host-environment'
import type { HostRecord } from '../rest/record'
import { describe, expect, it } from '@hyperfrontend/testing'
import { GITHUB_COMMENT, GITHUB_FORK, GITHUB_OPEN } from '../rest/__test-utils__/recorded/github'
import { githubChangeRequests } from './change-requests'

// how: The repository at an origin, with a host that answers one body to everything and keeps what it was asked.
function answering(body: unknown, origin = 'https://github.com'): { readonly environment: HostEnvironment; readonly asked: unknown[] } {
  const asked: unknown[] = []
  const environment: HostEnvironment = {
    repository: { host: { kind: 'github', origin, numbering: 'shared' }, path: 'acme/app', base: `${origin}/acme/app` },
    token: 'a-token',
    fetch: async (address, { headers }) => {
      asked.push({ address, headers })
      return Response.json(body)
    },
  }
  return { environment, asked }
}

describe('githubChangeRequests', () => {
  it('calls the API of github.com at its own host, with the version it was written for', async () => {
    const { environment, asked } = answering(GITHUB_OPEN)
    await githubChangeRequests(environment).value?.get('15341')
    expect(asked).toEqual([
      {
        address: 'https://api.github.com/repos/acme/app/pulls/15341',
        headers: { accept: 'application/vnd.github+json', authorization: 'Bearer a-token', 'x-github-api-version': '2022-11-28' },
      },
    ])
  })

  it('calls the API of an enterprise server below its own origin', async () => {
    const { environment, asked } = answering(GITHUB_OPEN, 'https://github.example.com')
    await githubChangeRequests(environment).value?.get('15341')
    expect(asked).toEqual([expect.objectContaining({ address: 'https://github.example.com/api/v3/repos/acme/app/pulls/15341' })])
  })

  it('asks for a branch under the name the account has now', async () => {
    const asked: unknown[] = []
    const { environment } = answering([], 'https://github.com')
    const { value } = githubChangeRequests({
      ...environment,
      fetch: async (address) => {
        asked.push(address)
        return Response.json(address.endsWith('/repos/acme/app') ? { id: 1, owner: { login: 'renamed' } } : [])
      },
    })
    await value?.find('feature/login', 'main')
    expect(asked).toEqual([
      'https://api.github.com/repos/acme/app',
      'https://api.github.com/repos/acme/app/pulls?state=open&head=renamed%3Afeature%2Flogin&base=main&sort=created&direction=desc&per_page=100&page=1',
    ])
  })

  for (const [association, type, isOurs] of [
    ['OWNER', 'User', true],
    ['MEMBER', 'User', true],
    ['COLLABORATOR', 'User', true],
    ['NONE', 'Bot', true],
    ['CONTRIBUTOR', 'User', false],
    ['FIRST_TIME_CONTRIBUTOR', 'User', false],
    ['NONE', 'User', false],
  ] as const) {
    it(`${isOurs ? 'removes' : 'leaves'} a marked comment of a ${type} who is ${association}`, async () => {
      const comment = { ...GITHUB_COMMENT, author_association: association, user: { type }, body: '<!-- hyperfrontend-version-check -->' }
      const { environment } = answering([comment])
      const methods: string[] = []
      const { value } = githubChangeRequests({
        ...environment,
        fetch: async (_address, { method }) => {
          methods.push(method)
          return Response.json([comment])
        },
      })
      await value?.setNote('15341', 'version-check', null)
      expect(methods).toEqual(isOurs ? ['GET', 'DELETE'] : ['GET'])
    })
  }

  it('reads a head whose repository was deleted as a fork', async () => {
    const orphan = { ...GITHUB_FORK, head: { ...(GITHUB_FORK['head'] as HostRecord), repo: null } }
    const { environment } = answering(orphan)
    expect((await githubChangeRequests(environment).value?.get('15251'))?.head.fork).toBe(true)
  })
})
