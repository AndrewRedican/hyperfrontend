import type { HostEnvironment } from '../host-environment'
import type { HostProfile } from './open-host'
import { describe, expect, it } from '@hyperfrontend/testing'
import { openHost } from './open-host'

const PROFILE: HostProfile = {
  kind: 'a-host',
  name: 'A host',
  tokenSource: 'A_TOKEN holds one',
  nested: false,
  limitPhrase: null,
  rootOf: (origin) => `${origin}/api`,
  baseOf: (path) => `/repos/${path}`,
  headersOf: (token) => ({ authorization: token }),
}

// how: The environment of a repository with a path, at an origin.
function at(path = 'acme/app', origin = 'https://git.example.com'): HostEnvironment {
  return { repository: { host: { kind: 'a-host', origin, numbering: 'shared' }, path, base: `${origin}/${path}` }, token: 'a-token' }
}

// how: The address the first call goes to.
async function askedAt(environment: HostEnvironment): Promise<string | null> {
  let asked: string | null = null
  const { value } = openHost(
    {
      ...environment,
      fetch: async (address) => {
        asked = address
        return new Response('')
      },
    },
    PROFILE,
    'change requests'
  )
  await value?.({ method: 'GET', path: '/pulls' })
  return asked
}

describe('openHost', () => {
  it('derives the root from the web origin of the repository', async () => {
    expect(await askedAt(at())).toBe('https://git.example.com/api/repos/acme/app/pulls')
  })

  it('takes a root it is given, with or without a slash at its end', async () => {
    const asked = [
      await askedAt({ ...at(), apiRoot: 'https://api.example.com/git/' }),
      await askedAt({ ...at(), apiRoot: 'https://api.example.com/git' }),
    ]
    expect(asked).toEqual(['https://api.example.com/git/repos/acme/app/pulls', 'https://api.example.com/git/repos/acme/app/pulls'])
  })

  for (const path of ['acme', 'acme/app/more', 'acme/..', './app', 'acme/a b', 'acme/a%2Fb', 'acme/']) {
    it(`is absent for the path ${path}`, () => {
      expect(openHost(at(path), PROFILE, 'change requests').reason).toBe(
        `https://git.example.com/${path} does not name a repository the way A host does.`
      )
    })
  }

  for (const path of ['git/acme/app', 'git/acme']) {
    it(`is absent for ${path} on an instance mounted at git, which the path already holds`, () => {
      const environment = { ...at(path), apiRoot: 'https://git.example.com/git/api/' }
      expect(openHost(environment, { ...PROFILE, nested: true }, 'change requests').reason).toBe(
        `https://git.example.com/${path} holds the path its instance is mounted at: give the repository's path as it is below https://git.example.com/git.`
      )
    })
  }

  for (const path of ['acme/app', 'github/app']) {
    it(`takes ${path} on an instance mounted at git`, async () => {
      expect(await askedAt({ ...at(path), apiRoot: 'https://git.example.com/git/api' })).toBe(
        `https://git.example.com/git/api/repos/${path}/pulls`
      )
    })
  }

  it('takes a deeper path where the host nests them', () => {
    expect(openHost(at('acme/team/app'), { ...PROFILE, nested: true }, 'change requests').reason).toBeNull()
  })

  it('reads an empty token as none', () => {
    expect(openHost({ ...at(), token: '' }, PROFILE, 'change requests').reason).toBe(
      'There is no token for https://git.example.com: A_TOKEN holds one.'
    )
  })

  it('never shows a token no header can carry', () => {
    expect(openHost({ ...at(), token: 'a-token\n' }, PROFILE, 'change requests').reason).toBe(
      'The token for https://git.example.com holds a character no header can carry.'
    )
  })

  for (const apiRoot of [
    '',
    'ftp://example.com',
    'https://user@example.com',
    'https://:pass@example.com',
    'https://example.com/?a',
    'https://example.com/#a',
  ]) {
    // how: a lone question mark or number sign leaves an empty query or fragment, so each carries a letter
    it(`is absent for the API root ${JSON.stringify(apiRoot)}`, () => {
      expect(openHost({ ...at(), apiRoot }, PROFILE, 'change requests').reason).toBe(
        'The API root given for https://git.example.com is not a plain web address.'
      )
    })
  }

  for (const origin of ['http://git.example.com', 'http://10.0.0.1', 'http://127.0.0.1.example.com', 'http://localhost.example.com']) {
    it(`is absent over plain HTTP at ${origin}`, () => {
      expect(openHost(at('acme/app', origin), PROFILE, 'change requests').reason).toBe(
        `The API at ${origin} is plain HTTP, which would show the token to everyone on the way.`
      )
    })
  }

  for (const origin of ['http://localhost:3000', 'http://127.0.0.1:3000', 'http://[::1]:3000']) {
    it(`is there over plain HTTP at ${origin}`, () => {
      expect(openHost(at('acme/app', origin), PROFILE, 'change requests').reason).toBeNull()
    })
  }
})
