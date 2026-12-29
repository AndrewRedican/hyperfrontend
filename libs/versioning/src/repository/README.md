# repository

Builds the links a changelog carries, to a comparison, a commit, an issue or a file, for a repository read from package.json or the git remote.

## Platforms

Links are built in for GitHub, GitLab, Bitbucket, Azure DevOps, Forgejo (Codeberg is an instance) and Forge, the Git host that [`@hyperfrontend/forge`](https://www.hyperfrontend.dev/docs/libraries/forge/) runs. [`createCompareUrl`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/url/#api-createCompareUrl), [`createCommitUrl`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/url/#api-createCommitUrl), [`createIssueUrl`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/url/#api-createIssueUrl) and [`createFileUrl`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/url/#api-createFileUrl) answer `null` where a platform has no built-in page:

| Platform     | Compare | Commit | Issue | File                   |
| ------------ | :-----: | :----: | :---: | ---------------------- |
| GitHub       |   ✅    |   ✅   |  ✅   | ✅                     |
| GitLab       |   ✅    |   ✅   |  ✅   | ✅                     |
| Bitbucket    |   ✅    |   ✅   | null  | ✅                     |
| Azure DevOps |   ✅    |  null  | null  | null                   |
| Forgejo      |   ✅    |   ✅   |  ✅   | Not the default branch |
| Forge        |   ✅    |   ✅   | null  | ✅                     |

## How a platform is recognised

A URL's platform is read from its hostname. The hostnames in [`PLATFORM_HOSTNAMES`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/#api-PLATFORM_HOSTNAMES) are known outright: those of GitHub, GitLab, Bitbucket, Azure DevOps and Codeberg. A self-hosted instance is recognised by the platform's word in its hostname: a hostname with gitlab in it is GitLab, and one with forgejo, gitea or codeberg in it is Forgejo. A Forge instance has no hostname of its own, so only an explicit configuration or a declared host names it.

A host whose name says nothing, such as a Forge instance or a Forgejo on a neutral hostname, is declared by its hostname in lower case: a [`DeclaredHosts`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/#api-DeclaredHosts) record gives each its platform, and its web origin where that is not `https` on the default port. The parse and inference functions take it as their last argument, and the flow takes it as the [`hosts`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/models/#api-RepositoryResolution-prop-hosts) of an inferred resolution.

A URL on any other host still parses, with the platform `unknown`, which has no built-in URLs. Give such a repository a [`custom`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/#api-RepositoryPlatform) configuration with a [`formatCompareUrl`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/models/#api-RepositoryConfig) function.

## Examples

```typescript
import { parseRepositoryUrl } from '@hyperfrontend/versioning/repository/parse'

parseRepositoryUrl('git@github.com:owner/repo.git')
// → { platform: 'github', baseUrl: 'https://github.com/owner/repo' }

parseRepositoryUrl('https://git.mycompany.com/team/project')
// → { platform: 'unknown', baseUrl: 'https://git.mycompany.com/team/project' }

parseRepositoryUrl('https://git.mycompany.com/team/project', { 'git.mycompany.com': { kind: 'forgejo' } })
// → { platform: 'forgejo', baseUrl: 'https://git.mycompany.com/team/project' }
```

```typescript
import { createCompareUrl, createFileUrl } from '@hyperfrontend/versioning/repository/url'

const repository = { platform: 'gitlab', baseUrl: 'https://gitlab.com/group/project' } as const

createCompareUrl({ repository, fromCommit: 'abc1234', toCommit: 'def5678' })
// → 'https://gitlab.com/group/project/-/compare/abc1234...def5678'

createFileUrl(repository, {
  revision: { kind: 'tag', name: 'v1.2.0' },
  path: 'src/index.ts',
  lines: { from: 3, to: 9 },
})
// → 'https://gitlab.com/group/project/-/blob/v1.2.0/src/index.ts#L3-9'
```

A file is read at a [`Revision`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/url/#api-Revision) that carries its kind (the default branch, a branch, a tag or a commit), because platforms write each kind into a URL differently. A character a URL cannot hold, such as a space or a `#`, is percent-encoded.

## In a release flow

The flow's [`repository`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowConfig-prop-repository) option turns compare links on. `'inferred'` reads package.json and then the git remote, a resolution with `mode: 'explicit'` names the repository, and `'disabled'` is the default. A host only a declaration names is passed with the inferred resolution:

```typescript
import { createVersionFlow } from '@hyperfrontend/versioning/flow'

const flow = createVersionFlow('conventional', {
  repository: { mode: 'inferred', hosts: { 'git.mycompany.com': { kind: 'forge' } } },
})
```
