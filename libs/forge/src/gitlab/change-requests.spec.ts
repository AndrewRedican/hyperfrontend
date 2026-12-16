import type { ChangeRequests } from '../change-requests'
import { describe, expect, it } from '@hyperfrontend/testing'
import { GITLAB_MERGED, GITLAB_NOTE, GITLAB_OPEN } from '../rest/__test-utils__/recorded/gitlab'
import { gitlabChangeRequests } from './change-requests'

const SQUASH = GITLAB_MERGED['squash_commit_sha'] as string
const HEAD = GITLAB_MERGED['sha'] as string

// how: The merge requests of a project whose host answers one body to everything.
function answering(body: unknown, asked: string[] = []): ChangeRequests {
  const origin = 'https://gitlab.com'
  const { value, reason } = gitlabChangeRequests({
    repository: { host: { kind: 'gitlab', origin, numbering: 'separate' }, path: 'acme/team/app', base: `${origin}/acme/team/app` },
    token: 'a-token',
    fetch: async (address, { method }) => {
      asked.push(`${method} ${address}`)
      if (address.endsWith('/user')) return Response.json({ id: 7 })
      return Response.json(address.endsWith('/projects/acme%2Fteam%2Fapp') ? { id: 34675721 } : body)
    },
  })
  if (value === null) throw new Error(reason)
  return value
}

describe('gitlabChangeRequests', () => {
  it('names the project by its whole path, as one segment', async () => {
    const asked: string[] = []
    await answering(GITLAB_OPEN, asked).get('4746')
    expect(asked).toEqual(['GET https://gitlab.com/api/v4/projects/acme%2Fteam%2Fapp/merge_requests/4746'])
  })

  it('reads one that is being merged as open', async () => {
    expect((await answering({ ...GITLAB_OPEN, state: 'locked' }).get('4746'))?.state).toBe('open')
  })

  it('reads a source project that was deleted as a fork', async () => {
    expect((await answering({ ...GITLAB_OPEN, source_project_id: null }).get('4746'))?.head.fork).toBe(true)
  })

  it('answers the one a squashed commit came from', async () => {
    expect((await answering([GITLAB_MERGED]).forCommit(SQUASH))?.id).toBe('4733')
  })

  it('answers the one whose merge only moved the branch to its last commit', async () => {
    const forward = { ...GITLAB_MERGED, merge_commit_sha: null, squash_commit_sha: null }
    expect((await answering([forward]).forCommit(HEAD))?.id).toBe('4733')
  })

  it('answers null for the last commit of one that was merged by a commit of its own', async () => {
    expect(await answering([GITLAB_MERGED]).forCommit(HEAD)).toBeNull()
  })

  it('answers null for the last commit of a squashed one', async () => {
    expect(await answering([{ ...GITLAB_MERGED, merge_commit_sha: null }]).forCommit(HEAD)).toBeNull()
  })

  it('passes over a note GitLab wrote itself', async () => {
    const asked: string[] = []
    const system = { ...GITLAB_NOTE, author: { id: 7 }, body: '<!-- hyperfrontend-version-check -->', system: true }
    await answering([system], asked).setNote('4746', 'version-check', null)
    expect(asked).toEqual([
      'GET https://gitlab.com/api/v4/projects/acme%2Fteam%2Fapp/merge_requests/4746/notes?sort=asc&order_by=created_at&per_page=100&page=1',
      'GET https://gitlab.com/api/v4/user',
    ])
  })
})
