import type { Revision, WebAddresses } from '../address/types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { baseOf, parseRemote } from '../address/remote'
import { hostOf, HOSTNAMES, isKnownHost } from './registry'
import { addressesOf, repositoryAt, repositoryOfPage } from './resolve'
import { fromPackageShorthand } from './shorthand'

/** What versioning answers for a remote: a platform and a home address. */
interface Parsed {
  /** The platform's key, or `unknown`. */
  readonly platform: string
  /** The address of the repository's home page. */
  readonly baseUrl: string
}

/** One answer the model gives differently on purpose: what versioning 0.11.0 answered, and what the model answers. */
interface Difference<Input, Answer> {
  /** What both were asked. */
  readonly input: Input
  /** What versioning 0.11.0 answered. */
  readonly versioning: Answer
  /** What the forge model answers. */
  readonly forge: Answer
}

/** One of the four hosts versioning 0.11.0 knew. */
type HostThen = 'github' | 'gitlab' | 'bitbucket' | 'azure-devops'

// note: Every table named `..._THEN` holds what the functions of @hyperfrontend/versioning 0.11.0 answered, recorded by running them before that package adopted this model.

// note: The four hosts versioning knew, each with a home address its own parser answered.
const BASES: Readonly<Record<HostThen, string>> = {
  github: 'https://github.com/acme/app',
  gitlab: 'https://gitlab.com/group/team/app',
  bitbucket: 'https://bitbucket.org/acme/app',
  'azure-devops': 'https://dev.azure.com/acme/shop/_git/app',
}

// note: `PLATFORM_HOSTNAMES`, entry by entry.
const HOSTNAMES_THEN: readonly (readonly [string, HostThen])[] = [
  ['github.com', 'github'],
  ['gitlab.com', 'gitlab'],
  ['bitbucket.org', 'bitbucket'],
  ['dev.azure.com', 'azure-devops'],
  ['visualstudio.com', 'azure-devops'],
]

// note: `detectPlatformFromHostname`, for the four hosts, their self-managed names and names nobody knows.
const DETECTED_THEN: readonly (readonly [string, HostThen | 'unknown'])[] = [
  ['github.com', 'github'],
  ['GitHub.com', 'github'],
  ['gitlab.com', 'gitlab'],
  ['bitbucket.org', 'bitbucket'],
  ['dev.azure.com', 'azure-devops'],
  ['visualstudio.com', 'azure-devops'],
  ['myorg.visualstudio.com', 'azure-devops'],
  ['ssh.dev.azure.com', 'azure-devops'],
  ['something.azure.com', 'azure-devops'],
  ['github.mycompany.com', 'github'],
  ['gitlab.mycompany.com', 'gitlab'],
  ['bitbucket.mycompany.com', 'bitbucket'],
  ['my-github-server.internal', 'github'],
  ['gitlab.github.example.com', 'github'],
  ['bitbucket.gitlab.example.com', 'gitlab'],
  ['custom-git.internal', 'unknown'],
  ['git.example.com', 'unknown'],
  ['localhost', 'unknown'],
  ['', 'unknown'],
]

// note: `isKnownPlatform`, for every platform versioning named.
const KNOWN_THEN: readonly (readonly [string, boolean])[] = [
  ['github', true],
  ['gitlab', true],
  ['bitbucket', true],
  ['azure-devops', true],
  ['custom', false],
  ['unknown', false],
]

// note: `parseRepositoryUrl`, for every spelling of a remote versioning's own specs held.
const REMOTES_THEN: readonly (readonly [string, Parsed | null])[] = [
  ['https://github.com/owner/repo', { platform: 'github', baseUrl: 'https://github.com/owner/repo' }],
  ['https://github.com/owner/repo.git', { platform: 'github', baseUrl: 'https://github.com/owner/repo' }],
  ['git+https://github.com/owner/repo.git', { platform: 'github', baseUrl: 'https://github.com/owner/repo' }],
  ['git://github.com/owner/repo.git', { platform: 'github', baseUrl: 'https://github.com/owner/repo' }],
  ['git@github.com:owner/repo.git', { platform: 'github', baseUrl: 'https://github.com/owner/repo' }],
  ['git@github.com:owner/repo', { platform: 'github', baseUrl: 'https://github.com/owner/repo' }],
  ['ssh://git@github.com/owner/repo.git', { platform: 'github', baseUrl: 'https://github.com/owner/repo' }],
  ['https://github.com/owner/repo/', { platform: 'github', baseUrl: 'https://github.com/owner/repo' }],
  [
    'https://github.com/owner/repo/tree/main/libs/core',
    { platform: 'github', baseUrl: 'https://github.com/owner/repo/tree/main/libs/core' },
  ],
  ['  https://github.com/owner/repo  ', { platform: 'github', baseUrl: 'https://github.com/owner/repo' }],
  ['http://github.com/owner/repo', { platform: 'github', baseUrl: 'http://github.com/owner/repo' }],
  ['https://gist.github.com/11081aaa281', { platform: 'github', baseUrl: 'https://gist.github.com/11081aaa281' }],
  ['https://gitlab.com/group/project', { platform: 'gitlab', baseUrl: 'https://gitlab.com/group/project' }],
  ['https://gitlab.com/group/subgroup/project', { platform: 'gitlab', baseUrl: 'https://gitlab.com/group/subgroup/project' }],
  ['git@gitlab.com:group/project.git', { platform: 'gitlab', baseUrl: 'https://gitlab.com/group/project' }],
  ['git+https://gitlab.com/group/project.git', { platform: 'gitlab', baseUrl: 'https://gitlab.com/group/project' }],
  ['https://bitbucket.org/team/repo', { platform: 'bitbucket', baseUrl: 'https://bitbucket.org/team/repo' }],
  ['git@bitbucket.org:team/repo.git', { platform: 'bitbucket', baseUrl: 'https://bitbucket.org/team/repo' }],
  ['git+https://bitbucket.org/team/repo.git', { platform: 'bitbucket', baseUrl: 'https://bitbucket.org/team/repo' }],
  ['https://dev.azure.com/org/project/_git/repo', { platform: 'azure-devops', baseUrl: 'https://dev.azure.com/org/project/_git/repo' }],
  ['https://org.visualstudio.com/project/_git/repo', { platform: 'azure-devops', baseUrl: 'https://dev.azure.com/org/project/_git/repo' }],
  [
    'https://org.visualstudio.com/collection/project/_git/repo',
    { platform: 'azure-devops', baseUrl: 'https://dev.azure.com/org/collection/project/_git/repo' },
  ],
  ['git@ssh.dev.azure.com:v3/org/project/repo', { platform: 'azure-devops', baseUrl: 'https://dev.azure.com/org/project/_git/repo' }],
  ['https://dev.azure.com/org/project', null],
  ['https://dev.azure.com/org/project/other/repo', null],
  ['https://org.visualstudio.com/project/repo', null],
  ['git@ssh.dev.azure.com:v3/org', null],
  ['https://dev.azure.com/_git/repo/extra/path', null],
  ['https://visualstudio.com/project/_git/repo', null],
  ['https://github.mycompany.com/team/project', { platform: 'github', baseUrl: 'https://github.mycompany.com/team/project' }],
  ['https://gitlab.internal.com/group/project', { platform: 'gitlab', baseUrl: 'https://gitlab.internal.com/group/project' }],
  ['https://bitbucket.mycompany.com/team/repo', { platform: 'bitbucket', baseUrl: 'https://bitbucket.mycompany.com/team/repo' }],
  ['git@github.enterprise.com:team/project.git', { platform: 'github', baseUrl: 'https://github.enterprise.com/team/project' }],
  ['http://gitlab.internal.com/group/project.git', { platform: 'gitlab', baseUrl: 'http://gitlab.internal.com/group/project' }],
  ['https://custom-git.example.com/owner/repo', { platform: 'unknown', baseUrl: 'https://custom-git.example.com/owner/repo' }],
  ['https://git.example.com/owner/repo', { platform: 'unknown', baseUrl: 'https://git.example.com/owner/repo' }],
  ['git@git.example.com:owner/repo.git', { platform: 'unknown', baseUrl: 'https://git.example.com/owner/repo' }],
  ['', null],
  ['   ', null],
  ['not-a-url', null],
  ['https://github.com', null],
  ['https://github.com/', null],
  ['file:///path/to/repo', null],
  ['ftp://github.com/owner/repo', null],
  ['git@github.com:', null],
  ['git@github.com:.git', null],
  ['git@github.com', null],
  ['ssh://deploy@github.com/owner/repo.git', null],
  ['git+ssh://git@github.com/owner/repo.git', null],
]

// note: `parseRepositoryUrl`, for the remotes the model reads differently on purpose.
const REMOTE_DIFFERENCES: readonly Difference<string, Parsed>[] = [
  {
    input: 'https://gitlab.example.com:8443/a/b',
    versioning: { platform: 'gitlab', baseUrl: 'https://gitlab.example.com/a/b' },
    forge: { platform: 'gitlab', baseUrl: 'https://gitlab.example.com:8443/a/b' },
  },
  {
    input: 'ssh://git@gitlab.example.com:2222/a/b',
    versioning: { platform: 'gitlab', baseUrl: 'https://gitlab.example.com/2222/a/b' },
    forge: { platform: 'gitlab', baseUrl: 'https://gitlab.example.com/a/b' },
  },
  {
    input: 'git@GitHub.com:owner/repo.git',
    versioning: { platform: 'github', baseUrl: 'https://GitHub.com/owner/repo' },
    forge: { platform: 'github', baseUrl: 'https://github.com/owner/repo' },
  },
  {
    input: 'https://codeberg.org/acme/app.git',
    versioning: { platform: 'unknown', baseUrl: 'https://codeberg.org/acme/app' },
    forge: { platform: 'forgejo', baseUrl: 'https://codeberg.org/acme/app' },
  },
]

// note: `inferRepositoryFromPackageJsonObject`, for every form of a manifest's `repository` text versioning's own specs held.
const MANIFEST_THEN: readonly (readonly [string, Parsed | null])[] = [
  ['github:owner/repo', { platform: 'github', baseUrl: 'https://github.com/owner/repo' }],
  ['gitlab:group/project', { platform: 'gitlab', baseUrl: 'https://gitlab.com/group/project' }],
  ['bitbucket:team/repo', { platform: 'bitbucket', baseUrl: 'https://bitbucket.org/team/repo' }],
  ['gist:11081aaa281', { platform: 'github', baseUrl: 'https://gist.github.com/11081aaa281' }],
  ['GitHub:owner/repo', { platform: 'github', baseUrl: 'https://github.com/owner/repo' }],
  ['owner/repo', { platform: 'github', baseUrl: 'https://github.com/owner/repo' }],
  ['my-org/my-repo', { platform: 'github', baseUrl: 'https://github.com/my-org/my-repo' }],
  ['https://github.com/owner/repo', { platform: 'github', baseUrl: 'https://github.com/owner/repo' }],
  ['git+https://github.com/owner/repo.git', { platform: 'github', baseUrl: 'https://github.com/owner/repo' }],
  ['git@github.com:owner/repo.git', { platform: 'github', baseUrl: 'https://github.com/owner/repo' }],
  ['https://gitlab.com/group/project', { platform: 'gitlab', baseUrl: 'https://gitlab.com/group/project' }],
  ['unknown:owner/repo', null],
  ['github:', null],
  ['just-a-name', null],
  ['a/b/c', null],
  ['  owner/repo  ', { platform: 'github', baseUrl: 'https://github.com/owner/repo' }],
  ['', null],
]

// note: `createCompareUrl`, for the texts its writer was handed: ids, and the names versioning's own specs passed in their place.
const COMPARED_THEN: readonly (readonly [HostThen, string, string, string])[] = [
  ['github', 'abc1234', 'def5678', 'https://github.com/acme/app/compare/abc1234...def5678'],
  ['github', 'v1.0.0', 'v1.1.0', 'https://github.com/acme/app/compare/v1.0.0...v1.1.0'],
  [
    'github',
    'lib-versioning@0.0.4',
    'lib-versioning@0.1.0',
    'https://github.com/acme/app/compare/lib-versioning@0.0.4...lib-versioning@0.1.0',
  ],
  ['github', 'release/1.0.0', 'release/1.1.0', 'https://github.com/acme/app/compare/release/1.0.0...release/1.1.0'],
  [
    'github',
    '4b825dc642cb6eb9a060e54bf8d69288fbee4904',
    'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391',
    'https://github.com/acme/app/compare/4b825dc642cb6eb9a060e54bf8d69288fbee4904...e69de29bb2d1d6434b8b29ae775ad8c2e48c5391',
  ],
  ['gitlab', 'abc1234', 'def5678', 'https://gitlab.com/group/team/app/-/compare/abc1234...def5678'],
  ['gitlab', 'v1.0.0', 'v1.1.0', 'https://gitlab.com/group/team/app/-/compare/v1.0.0...v1.1.0'],
  [
    'gitlab',
    'lib-versioning@0.0.4',
    'lib-versioning@0.1.0',
    'https://gitlab.com/group/team/app/-/compare/lib-versioning@0.0.4...lib-versioning@0.1.0',
  ],
  ['gitlab', 'release/1.0.0', 'release/1.1.0', 'https://gitlab.com/group/team/app/-/compare/release/1.0.0...release/1.1.0'],
  [
    'gitlab',
    '4b825dc642cb6eb9a060e54bf8d69288fbee4904',
    'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391',
    'https://gitlab.com/group/team/app/-/compare/4b825dc642cb6eb9a060e54bf8d69288fbee4904...e69de29bb2d1d6434b8b29ae775ad8c2e48c5391',
  ],
  ['bitbucket', 'abc1234', 'def5678', 'https://bitbucket.org/acme/app/compare/def5678..abc1234'],
  ['bitbucket', 'v1.0.0', 'v1.1.0', 'https://bitbucket.org/acme/app/compare/v1.1.0..v1.0.0'],
  [
    'bitbucket',
    'lib-versioning@0.0.4',
    'lib-versioning@0.1.0',
    'https://bitbucket.org/acme/app/compare/lib-versioning@0.1.0..lib-versioning@0.0.4',
  ],
  ['bitbucket', 'release/1.0.0', 'release/1.1.0', 'https://bitbucket.org/acme/app/compare/release/1.1.0..release/1.0.0'],
  [
    'bitbucket',
    '4b825dc642cb6eb9a060e54bf8d69288fbee4904',
    'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391',
    'https://bitbucket.org/acme/app/compare/e69de29bb2d1d6434b8b29ae775ad8c2e48c5391..4b825dc642cb6eb9a060e54bf8d69288fbee4904',
  ],
  ['azure-devops', 'abc1234', 'def5678', 'https://dev.azure.com/acme/shop/_git/app/compare?version=GTdef5678&compareVersion=GTabc1234'],
  ['azure-devops', 'v1.0.0', 'v1.1.0', 'https://dev.azure.com/acme/shop/_git/app/compare?version=GTv1.1.0&compareVersion=GTv1.0.0'],
  [
    'azure-devops',
    'lib-versioning@0.0.4',
    'lib-versioning@0.1.0',
    'https://dev.azure.com/acme/shop/_git/app/compare?version=GTlib-versioning%400.1.0&compareVersion=GTlib-versioning%400.0.4',
  ],
  [
    'azure-devops',
    'release/1.0.0',
    'release/1.1.0',
    'https://dev.azure.com/acme/shop/_git/app/compare?version=GTrelease%2F1.1.0&compareVersion=GTrelease%2F1.0.0',
  ],
  [
    'azure-devops',
    '4b825dc642cb6eb9a060e54bf8d69288fbee4904',
    'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391',
    'https://dev.azure.com/acme/shop/_git/app/compare?version=GTe69de29bb2d1d6434b8b29ae775ad8c2e48c5391&compareVersion=GT4b825dc642cb6eb9a060e54bf8d69288fbee4904',
  ],
]

// note: `parseCommitRefs` on GitHub: an id, and the address it was linked to.
const COMMITS_THEN: readonly (readonly [string, string])[] = [
  ['abc1234', 'https://github.com/acme/app/commit/abc1234'],
  ['4b825dc642cb6eb9a060e54bf8d69288fbee4904', 'https://github.com/acme/app/commit/4b825dc642cb6eb9a060e54bf8d69288fbee4904'],
]

// note: `parseIssueRefs` on GitHub, for `closes #42` and `PR #123`: the number read, and the address it was linked to.
const REFERENCES_THEN: readonly (readonly [string, string])[] = [
  ['42', 'https://github.com/acme/app/issues/42'],
  ['123', 'https://github.com/acme/app/issues/123'],
]

// note: `parseChangelog`, for a link in a header: the repository it named, or `undefined` for none.
const HEADER_THEN: readonly (readonly [string, string | undefined])[] = [
  ['https://github.com/acme/app', 'https://github.com/acme/app'],
  ['https://github.com/acme/app/compare/v1.0.0...v1.1.0', 'https://github.com/acme/app'],
  ['https://github.com/acme/app/releases/tag/v1.1.0', 'https://github.com/acme/app'],
  ['https://example.com/acme/app', undefined],
  ['https://example.com/github.com/acme/app', undefined],
]

// note: The links in a header versioning read no repository from, since it read `github.com` alone.
const HEADER_DIFFERENCES: readonly Difference<string, string | undefined>[] = [
  { input: 'https://gitlab.com/group/team/app/-/compare/v1.0.0...v1.1.0', versioning: undefined, forge: BASES.gitlab },
  { input: 'https://bitbucket.org/acme/app/commits/abc1234', versioning: undefined, forge: BASES.bitbucket },
  { input: 'https://dev.azure.com/acme/shop/_git/app/commit/abc1234', versioning: undefined, forge: BASES['azure-devops'] },
]

// note: `parseCommitRefs` off GitHub: versioning wrote GitHub's shape on every host.
const COMMIT_DIFFERENCES: readonly Difference<HostThen, string>[] = [
  {
    input: 'gitlab',
    versioning: 'https://gitlab.com/group/team/app/commit/abc1234',
    forge: 'https://gitlab.com/group/team/app/-/commit/abc1234',
  },
  {
    input: 'bitbucket',
    versioning: 'https://bitbucket.org/acme/app/commit/abc1234',
    forge: 'https://bitbucket.org/acme/app/commits/abc1234',
  },
]

/**
 * Answers a remote the way versioning did, through the forge model alone.
 *
 * @param url - A Git remote.
 * @returns The platform and the home address, `unknown` for a host no scheme claims, or `null`.
 */
function parsedByForge(url: string): Parsed | null {
  const repository = repositoryAt(url)
  if (repository !== null) {
    return { platform: repository.host.kind, baseUrl: repository.base }
  }
  const remote = parseRemote(url)
  // why: a claimed host whose scheme refuses the path stays unanswered, as an Azure DevOps remote without a repository was to versioning
  return remote === null || hostOf(remote.hostname) !== null ? null : { platform: 'unknown', baseUrl: baseOf(remote) }
}

/**
 * Answers a manifest's `repository` text the way versioning did, through the forge model alone.
 *
 * @param text - The text of a manifest's `repository`.
 * @returns The platform and the home address, or `null` where versioning built no configuration.
 */
function manifestByForge(text: string): Parsed | null {
  const repository = repositoryAt(fromPackageShorthand(text) ?? text)
  return repository === null ? null : { platform: repository.host.kind, baseUrl: repository.base }
}

/**
 * Writes a comparison through the forge model, each side of one kind.
 *
 * @param host - One of the four hosts versioning knew.
 * @param kind - Whether both sides are written as commits or as tags.
 * @param sides - The older and the newer side, as text.
 * @returns The address of the comparison.
 */
function comparedByForge(host: HostThen, kind: 'commit' | 'tag', sides: readonly [string, string]): string | null {
  const [from, to] = sides.map((text): Revision => (kind === 'commit' ? { kind, id: text } : { kind, name: text })) as [Revision, Revision]
  return addressesAt(host).compare(from, to)
}

/**
 * Answers the addresses of the repository at one of the four home addresses.
 *
 * @param host - One of the four hosts versioning knew.
 * @returns The addresses the forge model writes for it.
 */
function addressesAt(host: HostThen): WebAddresses {
  const repository = repositoryAt(BASES[host])
  if (repository === null) {
    throw new Error(`The home address of ${host} names no repository.`)
  }
  return addressesOf(repository)
}

/**
 * Writes the address of a licence file the way the builder does, through the forge model alone.
 *
 * @param url - The repository URL of a manifest.
 * @param fileName - What the licence file is called.
 * @returns The address of the file on the default branch, or `null`.
 */
function licenceByForge(url: string, fileName: string): string | null {
  const repository = repositoryAt(url)
  return repository === null ? null : addressesOf(repository).file({ revision: { kind: 'default' }, path: fileName })
}

describe('the forge model against the hosts versioning knew', () => {
  it.each(HOSTNAMES_THEN)('names %s as %s, as versioning did', (hostname, platform) => {
    expect(HOSTNAMES.get(hostname)).toBe(platform)
  })

  it.each(DETECTED_THEN)('detects the platform of %j as %s, as versioning did', (hostname, platform) => {
    expect(hostOf(hostname) ?? 'unknown').toBe(platform)
  })

  it.each(KNOWN_THEN)('answers whether %s is a known platform with %s, as versioning did', (platform, known) => {
    expect(isKnownHost(platform)).toBe(known)
  })

  it.each(['codeberg.org', 'forgejo.example.com', 'gitea.example.com'])(
    'deliberately differs (six hosts, Forgejo among them): %s was unknown to versioning and is forgejo to the forge model',
    (hostname) => {
      expect(hostOf(hostname)).toBe('forgejo')
    }
  )
})

describe('the forge model against versioning reading a remote', () => {
  it.each(REMOTES_THEN)('reads %j byte for byte as versioning did', (url, parsed) => {
    expect(parsedByForge(url)).toEqual(parsed)
  })

  it.each(REMOTE_DIFFERENCES)(
    "deliberately differs (a port is kept where it is the web's, a hostname is lower case, Forgejo is known): %j",
    (difference) => {
      expect(parsedByForge(difference.input)).toEqual(difference.forge)
    }
  )
})

describe("the forge model against versioning reading a manifest's repository", () => {
  it.each(MANIFEST_THEN)('reads %j byte for byte as versioning did', (text, parsed) => {
    expect(manifestByForge(text)).toEqual(parsed)
  })
})

describe('the forge model against versioning writing a comparison', () => {
  it.each(COMPARED_THEN.filter(([host]) => host !== 'azure-devops'))(
    'writes the comparison on %s from %s to %s byte for byte as versioning did',
    (host, from, to, address) => {
      expect(comparedByForge(host, 'commit', [from, to])).toBe(address)
    }
  )

  it.each(COMPARED_THEN.filter(([host]) => host === 'azure-devops'))(
    'writes the comparison on %s between the tags %s and %s byte for byte as versioning did',
    (host, from, to, address) => {
      expect(comparedByForge(host, 'tag', [from, to])).toBe(address)
    }
  )

  it('deliberately differs (a compare address on Azure DevOps): versioning marked a commit as a tag and the forge model marks it as a commit', () => {
    expect(comparedByForge('azure-devops', 'commit', ['abc1234', 'def5678'])).toBe(
      `${BASES['azure-devops']}/compare?version=GCdef5678&compareVersion=GCabc1234`
    )
  })
})

describe('the forge model against the changelog parser', () => {
  it.each(COMMITS_THEN)('writes the address of the commit %s on GitHub byte for byte as the parser did', (hash, address) => {
    expect(addressesAt('github').commit(hash)).toBe(address)
  })

  it.each(REFERENCES_THEN)(
    'writes the address of the reference #%s on GitHub, where one count is shared, byte for byte as the parser did',
    (number, address) => {
      expect(addressesAt('github').issue(number)).toBe(address)
    }
  )

  it.each(HEADER_THEN)('reads the repository a header links to at %s as the parser did', (link, base) => {
    expect(repositoryOfPage(link)?.base).toBe(base)
  })

  it.each(HEADER_DIFFERENCES)(
    'deliberately differs (the changelog parser reads any known host): a header link off GitHub named no repository to the parser: %j',
    (difference) => {
      expect(repositoryOfPage(difference.input)?.base).toBe(difference.forge)
    }
  )

  it.each(COMMIT_DIFFERENCES)(
    "deliberately differs (the changelog parser reads any known host): a commit is written in the host's own shape, not GitHub's: %j",
    (difference) => {
      expect(addressesAt(difference.input).commit('abc1234')).toBe(difference.forge)
    }
  )
})

describe("the forge model against the builder's licence links", () => {
  it.each([
    ['https://github.com/x/y.git', 'https://github.com/x/y/blob/HEAD/LICENSE'],
    ['git+https://github.com/x/y.git', 'https://github.com/x/y/blob/HEAD/LICENSE'],
    ['git@github.com:x/y.git', 'https://github.com/x/y/blob/HEAD/LICENSE'],
    ['https://github.com/x/y/tree/main/packages/z', 'https://github.com/x/y/tree/main/packages/z/blob/HEAD/LICENSE'],
    ['https://gitlab.com/group/team/app.git', 'https://gitlab.com/group/team/app/-/blob/HEAD/LICENSE'],
    ['https://bitbucket.org/acme/app.git', 'https://bitbucket.org/acme/app/src/HEAD/LICENSE'],
    ['https://dev.azure.com/acme/shop/_git/app', null],
    ['https://git.example.com/acme/app.git', null],
    ['https://codeberg.org/acme/app.git', null],
    ['github:x/y', null],
    ['not a url', null],
  ])('writes the licence link of %s on the default branch as the builder writes it today', (url, expected) => {
    expect(licenceByForge(url, 'LICENSE')).toBe(expected)
  })

  it.each(['LICENSE.md', 'LICENSE-MIT.txt', 'COPYING'])('writes the file name %s into a licence link as it is', (fileName) => {
    expect(licenceByForge('https://github.com/x/y.git', fileName)).toBe(`https://github.com/x/y/blob/HEAD/${fileName}`)
  })
})
