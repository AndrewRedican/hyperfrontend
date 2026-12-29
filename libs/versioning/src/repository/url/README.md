# url

URL generation for the pages of a repository on the supported platforms: a comparison, a commit, an issue, a file.

Every function here takes a [`RepositoryConfig`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/models/#api-RepositoryConfig) and answers `null` for a platform or a page with no built-in URL, as the [repository](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/#platforms) page tabulates. [`createFileUrl`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/url/#api-createFileUrl) takes a [`FileTarget`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/url/#api-FileTarget): the file's path, the [`Revision`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/url/#api-Revision) it is read at, and optionally the lines to point at.

```typescript
import { createFileUrl } from '@hyperfrontend/versioning/repository/url'

const repo = { platform: 'github', baseUrl: 'https://github.com/owner/repo' } as const

createFileUrl(repo, { revision: { kind: 'default' }, path: 'LICENSE' })
// → 'https://github.com/owner/repo/blob/HEAD/LICENSE'
```
