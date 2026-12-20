import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { changeRequestsAt, UNCLAIMED } from './host'

/** What a remote reaches, with no variables and a helper that holds nothing. */
const NOTHING = { hosts: undefined, variables: {}, credential: async (): Promise<string | null> => null }

describe('changeRequestsAt', () => {
  it.each([
    ['GitHub', 'git@github.com:acme/app.git', 'There is no token for https://github.com: GH_TOKEN or GITHUB_TOKEN holds one'],
    ['GitLab', 'git@gitlab.com:acme/app.git', 'There is no token for https://gitlab.com: GITLAB_TOKEN holds one'],
    ['Forgejo', 'git@codeberg.org:acme/app.git', 'There is no token for https://codeberg.org: FORGEJO_TOKEN holds one'],
  ])("answers %s's change requests absent, with where a token comes from, without one", async (_, url, reason) => {
    expect((await changeRequestsAt(url, NOTHING)).reason).toContain(reason)
  })

  it('answers the change requests of a host the helper holds a token for', async () => {
    expect((await changeRequestsAt('git@github.com:acme/app.git', { ...NOTHING, credential: async () => 'a-token' })).value).not.toBeNull()
  })

  it("asks the helper for the host's web origin, never the remote's own address", async () => {
    const credential = jest.fn(async (): Promise<string | null> => null)
    await changeRequestsAt('ssh://git@gitlab.com:22/acme/app.git', { ...NOTHING, credential })
    expect(credential.mock.calls).toEqual([['https://gitlab.com']])
  })

  it('asks the helper nothing where the variables hold a token for the server', async () => {
    const credential = jest.fn(async (): Promise<string | null> => null)
    await changeRequestsAt('https://github.com/acme/app.git', { ...NOTHING, variables: { GITHUB_TOKEN: 'a-token' }, credential })
    expect(credential.mock.calls).toEqual([])
  })

  it('answers a remote on a host nobody claims absent, saying how to declare it', async () => {
    expect((await changeRequestsAt('git@code.example.com:acme/app.git', NOTHING)).reason).toBe(UNCLAIMED)
  })

  it('answers a remote that is no address absent, as a host nobody claims', async () => {
    expect((await changeRequestsAt('/srv/git/app.git', NOTHING)).reason).toBe(UNCLAIMED)
  })
})
