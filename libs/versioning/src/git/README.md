# git

Reads history, tags and status from a git repository and stages, commits and tags for a release, without a shell and with every argument checked.

## Injection safety

Every operation runs `git` through Node's `child_process.execFileSync` with an argument array, so no shell ever parses an input. What remains is git itself reading an argument as something else, and each kind of input is guarded against that:

| Input                   | Checked by                                                                                                                                                                                             | Guard                                                                   | Max length |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- | ---------- |
| Ref (branch, tag, hash) | [`escapeGitRef`](https://www.hyperfrontend.dev/docs/libraries/versioning/git/#api-escapeGitRef)                                                                                                        | Only `a-z A-Z 0-9 / - _ . ~ ^ @ { }`                                    | 256        |
| Author                  | [`escapeAuthor`](https://www.hyperfrontend.dev/docs/libraries/versioning/git/#api-escapeAuthor)                                                                                                        | Only `a-z A-Z 0-9 @ . - _ < >` and space                                | 500        |
| Tag pattern             | [`escapeGitTagPattern`](https://www.hyperfrontend.dev/docs/libraries/versioning/git/#api-escapeGitTagPattern)                                                                                          | Only `a-z A-Z 0-9 / - _ . @`, so no wildcards                           | 256        |
| Path                    | [`escapeGitPath`](https://www.hyperfrontend.dev/docs/libraries/versioning/git/#api-escapeGitPath), [`escapeFilePath`](https://www.hyperfrontend.dev/docs/libraries/versioning/git/#api-escapeFilePath) | Passed after `--` as a literal pathspec; a control character throws     | 4096       |
| Commit or tag message   | [`escapeGitMessage`](https://www.hyperfrontend.dev/docs/libraries/versioning/git/#api-escapeGitMessage)                                                                                                | Passed as written, as the value of `-m`; control characters are dropped | 10,000     |

A path is read literally, so staging `app/[id].ts` stages that file and not `app/i.ts`, and a file named `--force` is a file. A message keeps its Unicode, quotes and backslashes; only control characters other than tab and line breaks are dropped. Any other input throws on the first character outside its set, and every input throws past its length limit.

## Client or functions

[`createGitClient`](https://www.hyperfrontend.dev/docs/libraries/versioning/git/#api-createGitClient) binds a working directory and a timeout (30 seconds by default) once and exposes the operations as methods; the standalone functions in [operations](https://www.hyperfrontend.dev/docs/libraries/versioning/git/operations/) take both as options. Lookups of a single commit or tag answer `null` when it does not exist and the log answers an empty list for a repository without commits; other git failures, and every failed write, throw.

To commit the release's files alone while commit hooks run on the real index, set aside the rest of the index and put it back whatever happens:

```typescript
import { createGitClient } from '@hyperfrontend/versioning/git'

const git = createGitClient({ cwd: process.cwd() })
const releaseFiles = ['libs/a/package.json', 'libs/a/CHANGELOG.md']

if (git.getOperationState().inProgress) throw new Error('finish the merge or rebase first')

const aside = git.setAsideStaged({ keep: releaseFiles })
try {
  git.stage(releaseFiles, { throwOnRefusal: true })
  if (git.hasStagedChanges(releaseFiles)) git.createCommit('chore(lib-a): release version 1.1.0')
} finally {
  const { superseded } = aside.restore()
  if (superseded.length > 0) console.warn(`left as staged after the commit: ${superseded.join(', ')}`)
}
```

Paths are relative to the client's working directory. Until `restore()` runs, a file under the Git directory records what was set aside; if the process dies, the next `setAsideStaged()` or `recoverStaged()` puts it back, never over what was committed since.
