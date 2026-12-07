import type { ParsedRemote } from './types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { baseOf, originOf, parseRemote } from './remote'

describe('parseRemote', () => {
  it.each([
    ['https://github.com/acme/app', { protocol: 'https', hostname: 'github.com', port: null, path: 'acme/app' }],
    ['https://github.com/acme/app.git', { protocol: 'https', hostname: 'github.com', port: null, path: 'acme/app' }],
    ['  https://github.com/acme/app  ', { protocol: 'https', hostname: 'github.com', port: null, path: 'acme/app' }],
    ['https://github.com//acme/app.git//', { protocol: 'https', hostname: 'github.com', port: null, path: 'acme/app' }],
    ['https://GitHub.com/acme/app', { protocol: 'https', hostname: 'github.com', port: null, path: 'acme/app' }],
    ['https://user:secret@github.com/acme/app?tab=readme#top', { protocol: 'https', hostname: 'github.com', port: null, path: 'acme/app' }],
    ['http://git.example.com/acme/app', { protocol: 'http', hostname: 'git.example.com', port: null, path: 'acme/app' }],
    ['git+https://github.com/acme/app.git', { protocol: 'https', hostname: 'github.com', port: null, path: 'acme/app' }],
    ['git://github.com/acme/app.git', { protocol: 'https', hostname: 'github.com', port: null, path: 'acme/app' }],
    ['https://gitlab.com/group/team/app', { protocol: 'https', hostname: 'gitlab.com', port: null, path: 'group/team/app' }],
    ['https://git.example.com:8443/acme/app', { protocol: 'https', hostname: 'git.example.com', port: 8443, path: 'acme/app' }],
    ['https://git.example.com:443/acme/app', { protocol: 'https', hostname: 'git.example.com', port: null, path: 'acme/app' }],
    ['git://git.example.com:9418/acme/app.git', { protocol: 'https', hostname: 'git.example.com', port: null, path: 'acme/app' }],
    ['git@github.com:acme/app.git', { protocol: 'ssh', hostname: 'github.com', port: null, path: 'acme/app' }],
    ['git@GitHub.com:acme/app', { protocol: 'ssh', hostname: 'github.com', port: null, path: 'acme/app' }],
    ['git@github.com/acme/app.git', { protocol: 'ssh', hostname: 'github.com', port: null, path: 'acme/app' }],
    ['ssh://git@github.com/acme/app.git', { protocol: 'ssh', hostname: 'github.com', port: null, path: 'acme/app' }],
    ['ssh://git@github.com:acme/app.git', { protocol: 'ssh', hostname: 'github.com', port: null, path: 'acme/app' }],
    ['ssh://git@git.example.com:2222/acme/app.git', { protocol: 'ssh', hostname: 'git.example.com', port: 2222, path: 'acme/app' }],
    ['ssh://git@git.example.com:2222', { protocol: 'ssh', hostname: 'git.example.com', port: null, path: '2222' }],
    ['git@git.example.com:2222/acme/app.git', { protocol: 'ssh', hostname: 'git.example.com', port: null, path: '2222/acme/app' }],
    ['git@ssh.dev.azure.com:v3/acme/shop/app', { protocol: 'ssh', hostname: 'ssh.dev.azure.com', port: null, path: 'v3/acme/shop/app' }],
  ] as [string, ParsedRemote][])('reads %s', (url, expected) => {
    expect(parseRemote(url)).toEqual(expected)
  })

  it.each([
    ['an empty text', ''],
    ['white space', '   '],
    ['text that is no address', 'not a url'],
    ['an address with no path', 'https://github.com'],
    ['an address whose path is a slash', 'https://github.com/'],
    ['an address whose path is only the suffix', 'https://github.com/.git'],
    ['a file address', 'file:///srv/git/app.git'],
    ['an FTP address', 'ftp://github.com/acme/app'],
    ['an SSH remote with no path', 'git@github.com'],
    ['an SSH remote with an empty path', 'git@github.com:'],
    ['an SSH remote whose path is only the suffix', 'git@github.com:.git'],
    ['an SSH remote with no host', 'git@:acme/app'],
    ['an SSH address for another user', 'ssh://deploy@github.com/acme/app.git'],
    ['an SSH address behind a prefix', 'git+ssh://git@github.com/acme/app.git'],
  ])('answers null for %s', (_title, url) => {
    expect(parseRemote(url)).toBeNull()
  })

  it('answers a frozen value', () => {
    expect(Object.isFrozen(parseRemote('git@github.com:acme/app.git'))).toBe(true)
  })
})

describe('originOf', () => {
  it.each([
    ['https://github.com/acme/app', 'https://github.com'],
    ['http://git.example.com/acme/app', 'http://git.example.com'],
    ['http://git.example.com:8080/acme/app', 'http://git.example.com:8080'],
    ['https://git.example.com:8443/acme/app', 'https://git.example.com:8443'],
    ['git@git.example.com:acme/app.git', 'https://git.example.com'],
    ['ssh://git@git.example.com:2222/acme/app.git', 'https://git.example.com'],
  ])('answers the web origin of %s', (url, expected) => {
    expect(originOf(parseRemote(url) as ParsedRemote)).toBe(expected)
  })
})

describe('baseOf', () => {
  it.each([
    ['https://git.example.com:8443/acme/app.git', 'https://git.example.com:8443/acme/app'],
    ['git@git.example.com:group/team/app.git', 'https://git.example.com/group/team/app'],
    ['http://git.example.com/acme/app/', 'http://git.example.com/acme/app'],
  ])('answers the home address %s stands for', (url, expected) => {
    expect(baseOf(parseRemote(url) as ParsedRemote)).toBe(expected)
  })
})
