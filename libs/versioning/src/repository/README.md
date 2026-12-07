# repository/

Repository detection and URL generation for a repository's pages: a comparison, a commit, an issue, a file.

## Overview

This module handles repository configuration for generating compare URLs in changelog entries, and the links a changelog's commit and issue references point at. It supports automatic detection from package.json or git remotes, with built-in formatters for GitHub, GitLab, Bitbucket, Azure DevOps, Forgejo (Codeberg is an instance) and Forge.

```mermaid
flowchart TB
    subgraph Input
        PKG[package.json]
        GIT[git remote]
        URL[Repository URL]
    end

    subgraph Detection
        PARSE[parseRepositoryUrl]
        INFER_PKG[inferRepositoryFromPackageJson]
        DETECT[detectPlatformFromHostname]
    end

    subgraph Configuration
        CONFIG[RepositoryConfig]
        RES[RepositoryResolution]
    end

    subgraph Output
        COMPARE[createCompareUrl]
        FMT[Platform Formatters]
    end

    PKG --> INFER_PKG --> CONFIG
    GIT --> PARSE --> CONFIG
    URL --> PARSE --> DETECT --> CONFIG
    CONFIG --> COMPARE --> FMT
    RES --> CONFIG
```

## Supported Platforms

| Platform     | Compare URL Format                                                     |
| ------------ | ---------------------------------------------------------------------- |
| GitHub       | `{baseUrl}/compare/{fromCommit}...{toCommit}`                          |
| GitLab       | `{baseUrl}/-/compare/{fromCommit}...{toCommit}`                        |
| Bitbucket    | `{baseUrl}/compare/{toCommit}..{fromCommit}` (reversed)                |
| Azure DevOps | `{baseUrl}/compare?version=GT{toCommit}&compareVersion=GT{fromCommit}` |
| Forgejo      | `{baseUrl}/compare/{fromCommit}...{toCommit}`                          |
| Forge        | `{baseUrl}/compare/{fromCommit}...{toCommit}`                          |

A configuration names a platform by its key, one of [`KnownPlatform`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/#api-KnownPlatform): the platform's name in lower case, with a hyphen for the space in Azure DevOps.

A character a URL cannot hold, such as a space or a `#`, is percent-encoded.

The other pages are written by [`createCommitUrl`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/url/#api-createCommitUrl), [`createIssueUrl`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/url/#api-createIssueUrl) and [`createFileUrl`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/url/#api-createFileUrl). Each answers `null` where the platform has no built-in page:

| Platform     | Commit | Issue | File                   |
| ------------ | :----: | :---: | ---------------------- |
| GitHub       |   ✅   |  ✅   | ✅                     |
| GitLab       |   ✅   |  ✅   | ✅                     |
| Bitbucket    |   ✅   | null  | ✅                     |
| Azure DevOps |  null  | null  | null                   |
| Forgejo      |   ✅   |  ✅   | Not the default branch |
| Forge        |   ✅   | null  | ✅                     |

### How a Platform Is Recognised

A URL's platform is read from its hostname. The hostnames in [`PLATFORM_HOSTNAMES`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/#api-PLATFORM_HOSTNAMES) are known outright: those of GitHub, GitLab, Bitbucket, Azure DevOps and Codeberg. A self-hosted instance is recognised by the platform's word in its hostname: a hostname with gitlab in it is GitLab, and one with forgejo, gitea or codeberg in it is Forgejo. A Forge instance has no hostname of its own, so only an explicit configuration or a declared host names it.

A host whose name says nothing, such as a Forge instance or a Forgejo on a neutral hostname, is declared by its hostname in lower case: a [`DeclaredHosts`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/#api-DeclaredHosts) record gives each its platform, and its web origin where that is not `https` on the default port. The parse and inference functions take it as their last argument, and the flow takes it as the [`hosts`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/#api-RepositoryResolution-prop-hosts) of an inferred resolution.

A URL on any other host still parses, with the platform `unknown`, which has no built-in URLs. Give such a repository a [`custom`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/#api-RepositoryPlatform) configuration with a [`formatCompareUrl`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/models/#api-RepositoryConfig) function.

### Ports

A port is read for what it is. The port of an `https://` or `http://` URL is part of the base URL. The port of an `ssh://` URL is SSH's own, so the base URL is `https` on the default port. The short SSH form has no port: in `git@host:2222/team/project`, the digits are the first segment of the path.

## Usage Examples

### Parse Repository URL

```typescript
import { parseRepositoryUrl } from '@hyperfrontend/versioning/repository/parse'

// HTTPS URLs
parseRepositoryUrl('https://github.com/owner/repo')
// → { platform: 'github', baseUrl: 'https://github.com/owner/repo' }

// SSH URLs
parseRepositoryUrl('git@github.com:owner/repo.git')
// → { platform: 'github', baseUrl: 'https://github.com/owner/repo' }

// GitLab with subgroups
parseRepositoryUrl('https://gitlab.com/group/subgroup/project')
// → { platform: 'gitlab', baseUrl: 'https://gitlab.com/group/subgroup/project' }

// A host no platform claims
parseRepositoryUrl('https://git.mycompany.com/team/project')
// → { platform: 'unknown', baseUrl: 'https://git.mycompany.com/team/project' }

// The same host, declared as a Forgejo instance
parseRepositoryUrl('https://git.mycompany.com/team/project', { 'git.mycompany.com': { kind: 'forgejo' } })
// → { platform: 'forgejo', baseUrl: 'https://git.mycompany.com/team/project' }
```

### Generate Compare URL

```typescript
import { createRepositoryConfig } from '@hyperfrontend/versioning/repository'
import { createCompareUrl } from '@hyperfrontend/versioning/repository/url'

const repo = createRepositoryConfig({
  platform: 'github',
  baseUrl: 'https://github.com/owner/repo',
})

createCompareUrl({
  repository: repo,
  fromCommit: 'abc1234',
  toCommit: 'def5678',
})
// → 'https://github.com/owner/repo/compare/abc1234...def5678'
```

### Link a Commit, an Issue or a File

```typescript
import { createCommitUrl, createFileUrl, createIssueUrl } from '@hyperfrontend/versioning/repository/url'

const repo = { platform: 'gitlab', baseUrl: 'https://gitlab.com/group/project' } as const

createCommitUrl(repo, 'abc1234')
// → 'https://gitlab.com/group/project/-/commit/abc1234'

createIssueUrl(repo, 42)
// → 'https://gitlab.com/group/project/-/issues/42'

createFileUrl(repo, {
  revision: { kind: 'tag', name: 'v1.2.0' },
  path: 'src/index.ts',
  lines: { from: 3, to: 9 },
})
// → 'https://gitlab.com/group/project/-/blob/v1.2.0/src/index.ts#L3-9'
```

A file is read at a [`Revision`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/url/#api-Revision), which carries its kind (the default branch, a branch, a tag or a commit), because some platforms write each into a URL differently.

### Custom Platform Formatter

```typescript
import { createRepositoryConfig } from '@hyperfrontend/versioning/repository'

const repo = createRepositoryConfig({
  platform: 'custom',
  baseUrl: 'https://my-git.internal/repo',
  formatCompareUrl: (from, to) => `https://my-git.internal/diff/${from}/${to}`,
})
```

### Flow Integration

The repository module integrates with the versioning flow via the [`repository`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowConfig-prop-repository) config option:

```typescript
import { createVersionFlow } from '@hyperfrontend/versioning/flow'

// Auto-detect from package.json or git remote
const flow = createVersionFlow('conventional', {
  repository: 'inferred',
})

// Explicit configuration
const flow2 = createVersionFlow('conventional', {
  repository: {
    mode: 'explicit',
    repository: {
      platform: 'github',
      baseUrl: 'https://github.com/owner/repo',
    },
  },
})

// Auto-detect on a Forge instance, which only a declaration names
const flow3 = createVersionFlow('conventional', {
  repository: {
    mode: 'inferred',
    hosts: { 'git.mycompany.com': { kind: 'forge' } },
  },
})

// Disable compare URLs
const flow4 = createVersionFlow('conventional', {
  repository: 'disabled',
})
```

## Constants

| Export                                                                                                                       | Value                            | Description                     |
| ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ------------------------------- |
| [`PLATFORM_HOSTNAMES`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/#api-PLATFORM_HOSTNAMES)           | Map of hostnames to platforms    | Known platform hostname mapping |
| [`DEFAULT_INFERENCE_ORDER`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/#api-DEFAULT_INFERENCE_ORDER) | `['package-json', 'git-remote']` | Default inference source order  |
