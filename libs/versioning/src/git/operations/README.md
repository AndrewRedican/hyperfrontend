# operations

Typed wrappers around the git commands a release needs (log, tag, commit, staging, status and diff), returning structured data instead of raw text.

Each operation runs `git` with an argument array and no shell, after checking its inputs character by character; the [git](https://www.hyperfrontend.dev/docs/libraries/versioning/git/) page lists what each input may contain. Each takes a working directory and timeout in its options; the [git client](https://www.hyperfrontend.dev/docs/libraries/versioning/git/#api-createGitClient) binds both once.

[`setAsideStaged`](https://www.hyperfrontend.dev/docs/libraries/versioning/git/operations/#api-setAsideStaged) sets aside what is staged outside a list of paths and puts it back afterwards, so a commit carries those paths alone while its hooks run on the real index. A file under the Git directory records the snapshot until it is back; should a run be lost, the next set-aside, or [`recoverStaged`](https://www.hyperfrontend.dev/docs/libraries/versioning/git/operations/#api-recoverStaged), puts back only what nothing has staged or committed since.

[`getOperationState`](https://www.hyperfrontend.dev/docs/libraries/versioning/git/operations/#api-getOperationState) reports a merge, rebase, cherry-pick, revert, paused sequence or bisect in progress, so a caller can refuse to commit in the middle of one.
