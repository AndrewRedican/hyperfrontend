# github

The pull requests and the releases of a repository on GitHub or on a GitHub Enterprise Server, and the CI job a process runs in.

Each factory answers its capability, or `null` with the reason, without asking GitHub anything. What [every adapter keeps](https://www.hyperfrontend.dev/docs/libraries/forge/architecture/#what-every-adapter-keeps) holds here, and this page says only what GitHub adds.

## Usage

```typescript
import { githubChangeRequests, githubEnvironment } from '@hyperfrontend/forge/github'
import { repositoryAt } from '@hyperfrontend/forge/hosts'

const repository = repositoryAt('git@github.com:acme/app.git')
const { value: changes, reason } = githubChangeRequests(githubEnvironment(repository, process.env))

if (changes === null) {
  console.log(reason)
} else {
  const request = {
    headBranch: 'feature/login',
    baseBranch: 'main',
    title: 'Add a login page',
    body: 'Closes the last gap of the sign-in flow.',
  }
  const { id, url } = (await changes.find(request.headBranch, request.baseBranch)) ?? (await changes.open(request))

  console.log(url) // => https://github.com/acme/app/pull/42
  await changes.setNote(id, 'preview', 'The preview is ready.')
}
```

## The token

[`githubEnvironment`](https://www.hyperfrontend.dev/docs/libraries/forge/github/#api-githubEnvironment) reads the token from GITHUB_TOKEN, or GH_TOKEN first on github.com alone, and the API's root from GITHUB_API_URL. Both are for the server GITHUB_SERVER_URL names, or github.com without it. A repository on any other server gets no token, so a remote with a look-alike name is never sent yours.

The token reads and writes pull requests, and for releases the repository's contents: `contents: write` in a workflow. Without an [`apiRoot`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-HostEnvironment-prop-apiRoot), the API is `https://api.github.com` for github.com, `https://api.<name>.ghe.com` for GHE.com, and `/api/v3` below the web origin of any other server.

## Pull requests

- **A commit merged by hand has no pull request.** One squashed or rebased outside GitHub is closed there, so [`forCommit`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ChangeRequests-method-forCommit) answers `null`, as it may for a few seconds after any merge.
- **A note is a comment, and counts only in some comments**: those of an app's bot, or of an owner, a member or a collaborator of the repository. A stranger's is left alone, but a token with write access edits another collaborator's under their name.
- **A number may be an issue's.** GitHub numbers issues and pull requests together, so a note kept on an issue's number is written to the issue.

## Webhooks

[`verifyGithubWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/github/#api-verifyGithubWebhook) checks `X-Hub-Signature-256` in constant time over Web Crypto. [`readGithubWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/github/#api-readGithubWebhook) verifies the same way, then reads the body into the [`WebhookEvent`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-WebhookEvent) every host shares. [Receive your Git host's webhooks safely](https://www.hyperfrontend.dev/docs/guides/receive-your-git-hosts-webhooks-safely/) builds a whole receiver.

| `X-GitHub-Event` | Read as   | The body must also hold                                                                                                    |
| ---------------- | --------- | -------------------------------------------------------------------------------------------------------------------------- |
| `'push'`         | `'ref'`   | An object at `/pusher`                                                                                                     |
| `'workflow_run'` | `'run'`   | `'requested'`, `'in_progress'` or `'completed'` at `/action`; objects at `/workflow` and `/workflow_run`; no `/deployment` |
| Any other        | `'other'` | Nothing: its body is not parsed                                                                                            |

- **The key is the SHA-256 of the body.** `X-GitHub-Delivery` is outside the signature, so whoever holds a copy can resend it under a new id. The signature carries no time either: a captured delivery verifies for ever, and its key catches it only while you remember the key.
- **A run has ended** once its status is `'completed'`. The conclusions `'success'`, `'cancelled'` and `'skipped'` keep their meaning, and every other conclusion is a failure. A re-run reports the same run id again.
- **The run's ref name is its head branch**: a tag's name for a run a tag started, and a fork's branch for a fork's pull request. To act on a branch's own runs, filter on [`trigger`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-WebhookRun-prop-trigger) too.
- **GitHub sends no push event for tags** when more than three are pushed at once.
- **A Forgejo delivery carries GitHub's headers too**, with the same HMAC. One secret per webhook keeps a receiver set to GitHub from accepting one.

## The CI job

[`githubActionsHost`](https://www.hyperfrontend.dev/docs/libraries/forge/github/#api-githubActionsHost) reads the [`CiHost`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiHost) of a GitHub Actions job from its variables and its event's payload. A pull request's run tests the merge.

- **The workflow hands over the job's page.** No variable names it: give a step `JOB_CHECK_RUN_ID: ${{ job.check_run_id }}` and name that variable as [`checkRunVariable`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiHostOptions-prop-checkRunVariable).
- **A value for a later job may not span lines**, and its name holds only letters, digits, `_` and `-`. A batch that breaks the rule is refused before anything is written, so a pull request's title handed on cannot add outputs of its own.
- **A fork's pull request gets no workload token.** GitHub gives its job no permission to ask.
- **The repository is the base repository** on a fork's pull request, read from GITHUB_REPOSITORY on GITHUB_SERVER_URL, so a GitHub Enterprise Server needs nothing declared.
- **A Forgejo or Gitea job is turned away**, though it sets GitHub's variables too. Read it with [`forgejoActionsHost`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/#api-forgejoActionsHost), or let [`ciHostOf`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/#api-ciHostOf) choose.

## Releases

[`githubReleases`](https://www.hyperfrontend.dev/docs/libraries/forge/github/#api-githubReleases) answers from the same environment as the pull requests. A release made with a workflow's own token starts no workflow.

- **Only a published release is found.** A draft never is, and nor is a release in a repository the token cannot see.
- **A release is made at the tag's commit and published at once.** Without a commit for the tag, nothing is created and the call is refused. GitHub makes the new release the latest unless it is a prerelease.
- **An immutable release takes no file.** In a repository that makes its releases immutable, [`attach`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-Releases-prop-attach) refuses every release [`create`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-Releases-method-create) made.
- **Replacing removes, then sends.** Every file of the same name is removed first, so an upload that fails leaves the release without the file until the call is made again.
- **Files go to GitHub's upload origin**, derived from the API's root: `https://uploads.github.com` for github.com, and `/api/uploads` on a GitHub Enterprise Server. A file is below 2 GiB, GitHub's limit.
- **Notes go as they are.** GitHub refuses notes past its limit, and the rejection quotes it.
