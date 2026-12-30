# forgejo

The pull requests and the releases of a repository on a Forgejo instance, Codeberg among them, and the CI job a process runs in.

Each factory answers its capability, or `null` with the reason, without asking Forgejo anything. What [every adapter keeps](https://www.hyperfrontend.dev/docs/libraries/forge/architecture/#what-every-adapter-keeps) holds here, and this page says only what Forgejo adds.

## Usage

```typescript
import { forgejoChangeRequests, forgejoEnvironment } from '@hyperfrontend/forge/forgejo'
import { repositoryAt } from '@hyperfrontend/forge/hosts'

const repository = repositoryAt('https://codeberg.org/acme/app.git')
const { value: changes, reason } = forgejoChangeRequests(forgejoEnvironment(repository, process.env))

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

  console.log(url) // => https://codeberg.org/acme/app/pulls/42
  await changes.setNote(id, 'preview', 'The preview is ready.')
}
```

## The token

[`forgejoEnvironment`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/#api-forgejoEnvironment) reads the token from FORGEJO_TOKEN and the API's root from FORGEJO_API_URL, for the server FORGEJO_SERVER_URL names. That variable is required: no instance is the usual one, so a token without a server could be anyone's. A Forgejo CI job sets all three.

For pull requests the token writes repositories and issues, since Forgejo counts a comment as an issue's, and reads its own user; for releases it writes repositories. Without an [`apiRoot`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-HostEnvironment-prop-apiRoot), the API is `/api/v1` below the repository's web origin. An instance mounted below a path needs one, and its repository path leaves the mount out, as an SSH remote does.

## Pull requests

- **A note counts only if the token's own user wrote it**, so one kept with another user's token is not replaced. A token without the scope `read:user` is refused, and nothing is written.
- **A number may be an issue's.** Forgejo numbers issues and pull requests together, so a note kept on an issue's number is written to the issue.
- **Comments come in one answer.** Forgejo does not page them, so a pull request whose comments pass 32 MiB rejects.
- **An older server answers less.** [`forCommit`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ChangeRequests-method-forCommit) answers `null` on a server without the route, and a server that does not know the head filter is read page by page.

## Webhooks

[`verifyForgejoWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/#api-verifyForgejoWebhook) checks `X-Forgejo-Signature` in constant time over Web Crypto. [`readForgejoWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/#api-readForgejoWebhook) verifies the same way, then reads the body into the [`WebhookEvent`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-WebhookEvent) every host shares, by the type in `X-Forgejo-Event-Type`. [Receive your Git host's webhooks safely](https://www.hyperfrontend.dev/docs/guides/receive-your-git-hosts-webhooks-safely/) builds a whole receiver.

| `X-Forgejo-Event-Type`                                                                                                                                                                 | Read as   | The body must also hold                                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `'push'`                                                                                                                                                                               | `'ref'`   | An object at `/pusher`                                                                                                                                   |
| `'workflow_run_blocked'`, `'workflow_run_cancelled'`, `'workflow_run_failure'`, `'workflow_run_running'`, `'workflow_run_skipped'`, `'workflow_run_success'`, `'workflow_run_waiting'` | `'run'`   | `'new_run_attempt'`, `'run_status_changed'` or `'run_completed'` at `/action`; no `/job`; an object at `/run`, and the type's last word at `/run/status` |
| `'action_run_success'`, `'action_run_failure'`                                                                                                                                         | `'run'`   | The type's last word at `/action`; a text at `/prior_status`; an object at `/run`                                                                        |
| Any other, the job events and `'action_run_recover'` among them                                                                                                                        | `'other'` | Nothing: its body is not parsed                                                                                                                          |

- **A completed run is sent twice**, once in each family, while Forgejo keeps the deprecated action run events beside the workflow run events. The two bodies differ, so their keys differ: subscribe the webhook to one family, or drop one by [`name`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-WebhookEventBase-prop-name).
- **The key is the SHA-256 of the body.** A replay from Forgejo's own page sends the same body under a new `X-Forgejo-Delivery`, which the signature does not cover. A push carries no time, so pushing a branch from A to B, back to A and to B again may send the first body again, which then reads as a redelivery.
- **The signature carries no time.** A captured delivery verifies for ever, and its key catches it only while you remember the key.
- **The run's ref name** is a branch's or a tag's short name, without saying which, or `#<number>` for a pull request's run. To act on a branch's own runs, filter on [`trigger`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-WebhookRun-prop-trigger) too.
- **A run event embeds the event that started the run**, so it grows with a large push: size the bound on the body for it.
- **Gitea's deliveries verify and its pushes read as Forgejo's**, from its own headers when Forgejo's are absent. Its run event has another body and reads as another event.

## The CI job

[`forgejoActionsHost`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/#api-forgejoActionsHost) reads the [`CiHost`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiHost) of a Forgejo Actions job from the variables named FORGEJO\_, which Forgejo Runner 7 and later sets.

- **The head is checked out, not a merge.** Forgejo lists no annotations and names no page of the job, so those are `null`; a job's page is in its entry of the jobs.
- **The repository needs FORGEJO_SERVER_URL**, and is the base repository on a fork's pull request.
- **A summary shows from Forgejo 17** with Forgejo Runner 13.2.
- **A fork's pull request gets no workload token.** Forgejo turns the identity provider off for it.
- **A value for a later job may not span lines**, and its name holds only letters, digits, `_` and `-`. A batch that breaks the rule is refused before anything is written.
- **An instance mounted below its origin** gives the repository's address without the mount, while the run's page keeps it, and the API is still reached through FORGEJO_API_URL.

## Releases

[`forgejoReleases`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/#api-forgejoReleases) answers from the same environment as the pull requests.

- **Tags that differ by case share one release.** Forgejo answers the release of `v1.0.0` when asked for `V1.0.0`, so a release counts as the tag's only when the tag matches letter for letter. Otherwise [`find`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-Releases-method-find) answers `null`, and [`create`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-Releases-method-create) and [`attach`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-Releases-prop-attach) are refused, naming the tag that holds the release.
- **A draft stands in the way.** Forgejo keeps one release per tag, a draft included. [`create`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-Releases-method-create) never publishes or overwrites a draft somebody else wrote: it is refused, saying a draft holds the tag.
- **A missing tag is refused**, since Forgejo would make one at the head of the default branch. A release is made at the commit the tag names and published at once.
- **Two creations at the same moment both succeed**, as one release, and the title and notes of the later one stand.
- **Replacing sends first and removes after.** An upload that fails removes nothing. Until the removal, the release holds both files and Forgejo serves the older by its name; the next call for that name removes every one it finds.
- **The media type is not kept.** Forgejo serves a file by what its bytes look like, so a JSON file comes back as plain text.
