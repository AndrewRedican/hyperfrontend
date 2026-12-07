import { describe, expect, it } from '@hyperfrontend/testing'
import { hostOf, HOSTNAMES, isKnownHost, KNOWN_HOSTS, SCHEMES } from './registry'

describe('KNOWN_HOSTS', () => {
  it('lists every provider the package knows, in a fixed order', () => {
    expect(KNOWN_HOSTS).toEqual(['github', 'gitlab', 'bitbucket', 'azure-devops', 'forgejo', 'forge'])
  })

  it('is frozen', () => {
    expect(Object.isFrozen(KNOWN_HOSTS)).toBe(true)
  })
})

describe('SCHEMES', () => {
  it('holds one scheme per known host, each registered under its own kind', () => {
    expect(Object.entries(SCHEMES).map(([key, scheme]) => [key, scheme.kind])).toEqual(KNOWN_HOSTS.map((kind) => [kind, kind]))
  })

  it('is frozen', () => {
    expect(Object.isFrozen(SCHEMES)).toBe(true)
  })
})

describe('HOSTNAMES', () => {
  it('maps every hostname a scheme claims exactly to its kind', () => {
    expect([...HOSTNAMES]).toEqual([
      ['github.com', 'github'],
      ['gitlab.com', 'gitlab'],
      ['bitbucket.org', 'bitbucket'],
      ['dev.azure.com', 'azure-devops'],
      ['visualstudio.com', 'azure-devops'],
      ['codeberg.org', 'forgejo'],
    ])
  })

  it('holds only hostnames their scheme claims exactly', () => {
    expect([...HOSTNAMES].filter(([hostname, kind]) => SCHEMES[kind].claims(hostname) !== 'exact')).toEqual([])
  })
})

describe('isKnownHost', () => {
  it('accepts every known host', () => {
    expect(KNOWN_HOSTS.filter((kind) => !isKnownHost(kind))).toEqual([])
  })

  it.each(['custom', 'unknown', '', 'GitHub', 'toString', 'constructor'])('refuses %s', (kind) => {
    expect(isKnownHost(kind)).toBe(false)
  })
})

describe('hostOf', () => {
  it.each([
    ['github.com', 'github'],
    ['GitHub.com', 'github'],
    ['gitlab.com', 'gitlab'],
    ['bitbucket.org', 'bitbucket'],
    ['dev.azure.com', 'azure-devops'],
    ['visualstudio.com', 'azure-devops'],
    ['codeberg.org', 'forgejo'],
    ['acme.visualstudio.com', 'azure-devops'],
    ['ssh.dev.azure.com', 'azure-devops'],
    ['github.example.com', 'github'],
    ['gitlab.example.com', 'gitlab'],
    ['bitbucket.example.com', 'bitbucket'],
    ['forgejo.example.com', 'forgejo'],
    ['gitea.example.com', 'forgejo'],
  ])('answers the provider of %s', (hostname, expected) => {
    expect(hostOf(hostname)).toBe(expected)
  })

  it.each([
    ['github.gitlab.example.com', 'github'],
    ['gitlab.bitbucket.example.com', 'gitlab'],
    ['bitbucket.gitea.example.com', 'bitbucket'],
    ['github.azure.com', 'azure-devops'],
  ])('gives %s, which carries two naming habits, to the earlier one', (hostname, expected) => {
    expect(hostOf(hostname)).toBe(expected)
  })

  it.each(['code.example.com', 'forge.example.com', ''])('answers null for %s, which nobody claims', (hostname) => {
    expect(hostOf(hostname)).toBeNull()
  })

  it('answers a declared host before anything its name says', () => {
    expect(hostOf('GitHub.example.com', { 'github.example.com': { kind: 'forge' } })).toBe('forge')
  })

  it('answers by name for a host the declared ones do not hold', () => {
    expect(hostOf('gitlab.example.com', { 'code.example.com': { kind: 'forge' } })).toBe('gitlab')
  })

  it('reads no declared host from a member every object inherits', () => {
    expect(hostOf('constructor', {})).toBeNull()
  })
})
