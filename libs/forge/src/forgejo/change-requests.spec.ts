import type { ChangeRequests } from '../change-requests'
import { describe, expect, it } from '@hyperfrontend/testing'
import { FORGEJO_BRANCHLESS, FORGEJO_COMMENT, FORGEJO_MERGED } from '../rest/__test-utils__/recorded/forgejo'
import { forgejoChangeRequests } from './change-requests'

// how: The pull requests of a repository whose host answers one body to everything.
function answering(body: unknown, asked: string[] = []): ChangeRequests {
  const origin = 'https://codeberg.org'
  const { value, reason } = forgejoChangeRequests({
    repository: { host: { kind: 'forgejo', origin, numbering: 'shared' }, path: 'acme/app', base: `${origin}/acme/app` },
    token: 'a-token',
    fetch: async (address, { method }) => {
      asked.push(`${method} ${address}`)
      if (address.endsWith('/user')) return Response.json({ id: 7 })
      return Response.json(address.endsWith('/repos/acme/app') ? { id: 73144 } : body)
    },
  })
  if (value === null) throw new Error(reason)
  return value
}

describe('forgejoChangeRequests', () => {
  it('names the branch by its label where the ref is no branch', async () => {
    expect((await answering(FORGEJO_BRANCHLESS).get('15669'))?.head).toEqual({
      branch: 'a-person/is-bot-signup',
      commit: (FORGEJO_BRANCHLESS['head'] as { readonly sha: string }).sha,
      fork: false,
    })
  })

  it('does not find one that was pushed without a branch by the name it was given', async () => {
    expect(await answering([FORGEJO_BRANCHLESS]).find('a-person/is-bot-signup')).toBeNull()
  })

  it('answers null where the host names one whose merge made another commit', async () => {
    expect(await answering(FORGEJO_MERGED).forCommit((FORGEJO_MERGED['head'] as { readonly sha: string }).sha)).toBeNull()
  })

  it('reads the comments once, since the route has no pages', async () => {
    const asked: string[] = []
    await answering(
      Array.from({ length: 60 }, () => FORGEJO_COMMENT),
      asked
    ).setNote('15664', 'version-check', null)
    expect(asked).toEqual(['GET https://codeberg.org/api/v1/repos/acme/app/issues/15664/comments', 'GET https://codeberg.org/api/v1/user'])
  })
})
