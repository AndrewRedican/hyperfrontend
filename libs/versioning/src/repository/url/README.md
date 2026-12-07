# url

URL generation for the pages of a repository on the supported platforms: a comparison, a commit, an issue, a file.

`createCompareUrl(options)` produces the platform-specific diff URL between two refs (tags, commits, or branches): `https://github.com/<owner>/<repo>/compare/<from>...<to>` for GitHub, the equivalent path for GitLab, Bitbucket, Azure DevOps, Forgejo and Forge. [`CreateCompareUrlOptions`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/url/#api-CreateCompareUrlOptions) covers the typical inputs: repository config plus the from/to refs.

[`createCommitUrl`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/url/#api-createCommitUrl), [`createIssueUrl`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/url/#api-createIssueUrl) and [`createFileUrl`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/url/#api-createFileUrl) write the other pages from the same repository config. Each answers `null` for a platform that is not one of [`KnownPlatform`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/models/#api-KnownPlatform), and for a page the platform has no built-in URL for: an issue on Bitbucket, a file on a Forgejo instance's default branch. [`createFileUrl`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/url/#api-createFileUrl) takes a [`FileTarget`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/url/#api-FileTarget): the file's path, the [`Revision`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/url/#api-Revision) it is read at with its kind (the default branch, a branch, a tag or a commit), and optionally the lines to point at.

```typescript
import { createFileUrl } from '@hyperfrontend/versioning/repository/url'

const repo = { platform: 'github', baseUrl: 'https://github.com/owner/repo' } as const

createFileUrl(repo, { revision: { kind: 'default' }, path: 'LICENSE' })
// → 'https://github.com/owner/repo/blob/HEAD/LICENSE'
```
