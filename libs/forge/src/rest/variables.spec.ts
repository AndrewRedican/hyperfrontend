import type { RepositoryAddress } from '../address/types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { forgejoEnvironment } from '../forgejo/environment'
import { githubEnvironment } from '../github/environment'
import { gitlabEnvironment } from '../gitlab/environment'

// how: A repository at an origin.
function at(origin: string): RepositoryAddress {
  return { host: { kind: 'any', origin, numbering: 'shared' }, path: 'acme/app', base: `${origin}/acme/app` }
}

describe('githubEnvironment', () => {
  const repository = at('https://github.com')

  it('reads the token of github.com where no server is named', () => {
    expect(githubEnvironment(repository, { GITHUB_TOKEN: 'a-token' })).toEqual({ repository, token: 'a-token', apiRoot: null })
  })

  it('prefers the name the command line reads', () => {
    expect(githubEnvironment(repository, { GH_TOKEN: 'one', GITHUB_TOKEN: 'two' }).token).toBe('one')
  })

  it('passes over a name that holds nothing', () => {
    expect(githubEnvironment(repository, { GH_TOKEN: '', GITHUB_TOKEN: 'two' }).token).toBe('two')
  })

  it('reads the server and the API of a job on another server', () => {
    const enterprise = at('https://git.example.com')
    const variables = {
      GITHUB_TOKEN: 'a-token',
      GITHUB_SERVER_URL: 'https://git.example.com',
      GITHUB_API_URL: 'https://git.example.com/api/v3',
    }
    expect(githubEnvironment(enterprise, variables)).toEqual({
      repository: enterprise,
      token: 'a-token',
      apiRoot: 'https://git.example.com/api/v3',
    })
  })

  it("takes the job's own token on an enterprise server, and never the one for github.com", () => {
    const variables = { GH_TOKEN: 'public', GITHUB_TOKEN: 'job', GITHUB_SERVER_URL: 'https://git.example.com' }
    const tokens = [variables, { ...variables, GITHUB_TOKEN: '' }].map(
      (held) => githubEnvironment(at('https://git.example.com'), held).token
    )
    expect(tokens).toEqual(['job', null])
  })

  it('takes the token for github.com from a job on an enterprise server, without its API', () => {
    const variables = {
      GH_TOKEN: 'public',
      GITHUB_TOKEN: 'job',
      GITHUB_SERVER_URL: 'https://git.example.com',
      GITHUB_API_URL: 'https://git.example.com/api/v3',
    }
    expect(githubEnvironment(repository, variables)).toEqual({ repository, token: 'public', apiRoot: null })
  })

  for (const origin of ['https://github.evil.example', 'http://github.com', 'https://github.com:8443']) {
    it(`keeps the token of github.com from ${origin}`, () => {
      const elsewhere = at(origin)
      expect(githubEnvironment(elsewhere, { GITHUB_TOKEN: 'a-token' })).toEqual({ repository: elsewhere, token: null, apiRoot: null })
    })
  }

  it('keeps the token of a server from github.com', () => {
    expect(githubEnvironment(repository, { GITHUB_TOKEN: 'a-token', GITHUB_SERVER_URL: 'https://git.example.com' }).token).toBeNull()
  })

  it('reads no token where the server is no address', () => {
    expect(githubEnvironment(repository, { GITHUB_TOKEN: 'a-token', GITHUB_SERVER_URL: 'git.example.com' }).token).toBeNull()
  })

  it('hands on a repository that was not found', () => {
    expect(githubEnvironment(null, { GITHUB_TOKEN: 'a-token' })).toEqual({ repository: null, token: null, apiRoot: null })
  })

  it('answers no token where the variables hold none', () => {
    expect(githubEnvironment(repository, {}).token).toBeNull()
  })
})

describe('gitlabEnvironment', () => {
  it('reads the token of gitlab.com where no server is named', () => {
    expect(gitlabEnvironment(at('https://gitlab.com'), { GITLAB_TOKEN: 'a-token' }).token).toBe('a-token')
  })

  it('reads the server and the API of a job on another server', () => {
    const variables = { GITLAB_TOKEN: 'a-token', CI_SERVER_URL: 'https://git.example.com', CI_API_V4_URL: 'https://git.example.com/api/v4' }
    expect(gitlabEnvironment(at('https://git.example.com'), variables)).toMatchObject({
      token: 'a-token',
      apiRoot: 'https://git.example.com/api/v4',
    })
  })
})

describe('forgejoEnvironment', () => {
  it('reads no token where no server is named, the largest instance included', () => {
    expect(forgejoEnvironment(at('https://codeberg.org'), { FORGEJO_TOKEN: 'a-token' }).token).toBeNull()
  })

  it('reads the token and the API of the server that is named', () => {
    const variables = {
      FORGEJO_TOKEN: 'a-token',
      FORGEJO_SERVER_URL: 'https://codeberg.org',
      FORGEJO_API_URL: 'https://codeberg.org/api/v1',
    }
    expect(forgejoEnvironment(at('https://codeberg.org'), variables)).toMatchObject({
      token: 'a-token',
      apiRoot: 'https://codeberg.org/api/v1',
    })
  })
})
