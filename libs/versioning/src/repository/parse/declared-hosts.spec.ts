import type { DeclaredHosts } from '@hyperfrontend/forge/hosts'
import { describe, expect, it } from '@hyperfrontend/testing'
import { extractRepositoryUrl, inferRepositoryFromPackageJson, inferRepositoryFromPackageJsonObject } from './package-json'
import { createRepositoryConfigFromUrl, parseRepositoryUrl } from './url'

/** A Forge instance, which claims no hostname, served over HTTP on its own port. */
const FORGE: DeclaredHosts = { 'git.example.com': { kind: 'forge', origin: 'http://git.example.com:8080' } }

/** A self-managed Forgejo whose hostname carries none of the words it is known by. */
const FORGEJO: DeclaredHosts = { 'code.example.com': { kind: 'forgejo' } }

describe('parseRepositoryUrl with declared hosts', () => {
  it('reads a remote on a declared Forge host, at its declared origin', () => {
    expect(parseRepositoryUrl('git@git.example.com:team/project.git', FORGE)).toEqual({
      platform: 'forge',
      baseUrl: 'http://git.example.com:8080/team/project',
    })
  })

  it('reads a remote on a declared Forgejo host with a neutral hostname', () => {
    expect(parseRepositoryUrl('https://code.example.com/team/project.git', FORGEJO)).toEqual({
      platform: 'forgejo',
      baseUrl: 'https://code.example.com/team/project',
    })
  })

  it('leaves a host the declaration does not name unknown', () => {
    expect(parseRepositoryUrl('git@git.example.com:team/project.git', FORGEJO)).toEqual({
      platform: 'unknown',
      baseUrl: 'https://git.example.com/team/project',
    })
  })

  it('still knows a host by its name when other hosts are declared', () => {
    expect(parseRepositoryUrl('git@github.com:owner/repo.git', FORGE)).toEqual({
      platform: 'github',
      baseUrl: 'https://github.com/owner/repo',
    })
  })
})

describe('createRepositoryConfigFromUrl with declared hosts', () => {
  it('configures a repository on a declared Forge host', () => {
    expect(createRepositoryConfigFromUrl('ssh://git@git.example.com/team/project.git', FORGE)).toEqual({
      platform: 'forge',
      baseUrl: 'http://git.example.com:8080/team/project',
    })
  })

  it('configures nothing for the same remote when no host is declared', () => {
    expect(createRepositoryConfigFromUrl('ssh://git@git.example.com/team/project.git')).toBeNull()
  })
})

describe('manifest inference with declared hosts', () => {
  it('infers a repository on a declared Forge host from manifest content', () => {
    expect(inferRepositoryFromPackageJson('{"repository": "https://git.example.com/team/project.git"}', FORGE)).toEqual({
      platform: 'forge',
      baseUrl: 'http://git.example.com:8080/team/project',
    })
  })

  it('infers nothing from the same manifest when no host is declared', () => {
    expect(inferRepositoryFromPackageJson('{"repository": "https://git.example.com/team/project.git"}')).toBeNull()
  })

  it('infers a repository on a declared Forgejo host from a manifest object', () => {
    expect(
      inferRepositoryFromPackageJsonObject({ repository: { type: 'git', url: 'git+https://code.example.com/team/project.git' } }, FORGEJO)
    ).toEqual({ platform: 'forgejo', baseUrl: 'https://code.example.com/team/project' })
  })

  it('infers nothing from the same manifest object when no host is declared', () => {
    expect(
      inferRepositoryFromPackageJsonObject({ repository: { type: 'git', url: 'git+https://code.example.com/team/project.git' } })
    ).toBeNull()
  })

  it.each([
    ['a URL string', '{"repository": "git@code.example.com:team/project.git"}'],
    ['an object', '{"repository": {"type": "git", "url": "https://code.example.com/team/project.git"}}'],
  ])('extracts the URL of a repository on a declared host from %s', (_form, manifest) => {
    expect(extractRepositoryUrl(manifest, FORGEJO)).toBe('https://code.example.com/team/project')
  })

  it.each([
    ['a URL string', '{"repository": "git@code.example.com:team/project.git"}'],
    ['an object', '{"repository": {"type": "git", "url": "https://code.example.com/team/project.git"}}'],
  ])('extracts no URL from %s on a host nobody declared', (_form, manifest) => {
    expect(extractRepositoryUrl(manifest)).toBeNull()
  })
})
