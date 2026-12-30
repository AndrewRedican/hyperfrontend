# gitlab

The merge requests and the releases of a project on GitLab, self-managed or not, and the CI job a process runs in.

Each factory answers its capability, or `null` with the reason, without asking GitLab anything. What [every adapter keeps](https://www.hyperfrontend.dev/docs/libraries/forge/architecture/#what-every-adapter-keeps) holds here, and this page says only what GitLab adds.

## Usage

```typescript
import { gitlabChangeRequests, gitlabEnvironment } from '@hyperfrontend/forge/gitlab'
import { repositoryAt } from '@hyperfrontend/forge/hosts'

const repository = repositoryAt('git@gitlab.com:acme/team/app.git')
const { value: changes, reason } = gitlabChangeRequests(gitlabEnvironment(repository, process.env))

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

  console.log(url) // => https://gitlab.com/acme/team/app/-/merge_requests/42
  await changes.setNote(id, 'preview', 'The preview is ready.')
}
```

## The token

[`gitlabEnvironment`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/#api-gitlabEnvironment) reads the token from GITLAB_TOKEN and the API's root from CI_API_V4_URL. Both are for the server CI_SERVER_URL names, or gitlab.com without it, and a project anywhere else gets no token. The token needs the scope named api, and for releases the Developer role or above. A CI job's own token is never read: GitLab lets it neither open a merge request nor write a note.

Without an [`apiRoot`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-HostEnvironment-prop-apiRoot), the API is `/api/v4` below the project's web origin. An instance mounted below a path needs one, and its repository path leaves the mount out, as an SSH remote does.

## Merge requests

- **GitLab runs quick actions.** A line of a description or a note that starts with one, such as `/merge`, is carried out as the token's user. Put text somebody else wrote in a fenced block.
- **A note counts only if the token's own user wrote it**, so a note kept with another user's token is not replaced. A token that cannot read its own user is refused, and nothing is written.
- **A squashed or fast-forwarded merge is found too.** [`forCommit`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ChangeRequests-method-forCommit) answers the merge request whose merge commit, squashed commit or last commit it is.
- **A locked merge request is being merged**, and is still open.

## Webhooks

[`verifyGitlabWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/#api-verifyGitlabWebhook) and [`readGitlabWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/#api-readGitlabWebhook) take either of GitLab's two secrets, and the secret you pass decides which is checked, never the request. [Receive your Git host's webhooks safely](https://www.hyperfrontend.dev/docs/guides/receive-your-git-hosts-webhooks-safely/) builds a whole receiver.

**Use the signing token** (GitLab 19.0 and later), passed as GitLab shows it, whsec\_ and all. It signs `webhook-id`, `webhook-timestamp` and the body, as Standard Webhooks does, and the delivery's time must be within 300 seconds of your clock, so keep the clock synchronised. A delivery resent inside that window passes, so refuse a `webhook-id` you have seen, keeping each for twice the tolerance.

**The secret token covers no part of the body.** `X-Gitlab-Token` carries it in plain text, so whoever sees one delivery can send any body with it, and only HTTPS protects the body. It is a password in a header: keep request logging off it.

**Never hold both kinds in one list of secrets.** Falling back to the token when the signature fails lets whoever holds the token forge any body by leaving the signature out. To move to the signing token without a gap:

1. Add a signing token to the webhook on GitLab and keep the secret token, so every delivery carries both.
2. Give your receiver the whsec\_ value in place of the secret token.
3. Remove the secret token from the webhook.

| `X-Gitlab-Event`  | Read as   | `/object_kind` must be |
| ----------------- | --------- | ---------------------- |
| `'Push Hook'`     | `'ref'`   | `'push'`               |
| `'Tag Push Hook'` | `'ref'`   | `'tag_push'`           |
| `'Pipeline Hook'` | `'run'`   | `'pipeline'`           |
| Any other         | `'other'` | Its body is not parsed |

- **The key is `webhook-id`**, the same on every retry, then `Idempotency-Key` on older instances, then the SHA-256 of the body.
- **A pipeline has ended** at `'success'`, `'failed'`, `'canceled'` or `'skipped'`. Deliveries arrive out of order, and a pipeline reports its id again on each change.
- **The ref name does not say whether it is a tag.** To act on a branch's own runs, filter on [`trigger`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-WebhookRun-prop-trigger) too.
- **GitLab sends no push or tag event** by default when one push changes more than three refs.

## The CI job

[`gitlabCiHost`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/#api-gitlabCiHost) reads the [`CiHost`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiHost) of a GitLab CI job from its variables. A merged results or merge train pipeline tests the merge, and any other the source's commit.

- **A fork's merge request pipeline runs in the fork.** It sees the fork's CI/CD variables, so a GITLAB_TOKEN there is the fork owner's, if it is set at all. The repository is still the target project.
- **No summary, annotations or jobs.** GitLab shows no summary and lists no annotations, and what a job token may call is set per project, so those members are `null`.
- **The attempt counts from GitLab 19.3.** Before it, a retried job reads as attempt 1.
- **Handing a value on needs a dotenv report** that the job declares and [`handOffFile`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiHostOptions-prop-handOffFile) names. Its names hold letters, digits and `_`, no value spans lines, and the file stays within GitLab's 5 KB. A list handed on cannot drive `parallel:matrix`, which is fixed in the definition.
- **A workload token is declared, not requested.** Its audience is set under id_tokens in the job's definition and named in [`idTokenVariables`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiHostOptions-prop-idTokenVariables), and it lasts the job.
- **An instance mounted below its origin** gives the repository's address without the mount, as an SSH remote does. Its API is still reached through CI_API_V4_URL.

## Releases

[`gitlabReleases`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/#api-gitlabReleases) answers from the same environment as the merge requests, with GITLAB_TOKEN and never the job's own token.

- **A file of a release is a file of a package.** GitLab's releases hold links, not files, so the file goes to the project's package registry as a generic package named `release-assets`, and the release links to it. The registry must be on, as it is unless somebody turned it off.
- **The package's version is the tag,** with every byte outside ASCII letters, digits, `.` and `-` written as `_` and two hexadecimal digits: `app@1.4.0` becomes `app_401.4.0`. Two tags never share a version.
- **The link is made before the file is published.** An upload that fails leaves a link that leads nowhere until the call is made again. The link's address is the API's own, by the project's number, so it survives a rename, and for a private project GitLab asks whoever follows it for a token.
- **Replacing keeps the older bytes.** A second file of the same name is published beside the first, and GitLab serves the newest. A group that refuses duplicate generic packages refuses it.
- **A protected tag needs a token that may create it**, even though it exists, for the release and for its files.
- **GitLab has no prerelease mark**, and keeps no media type: every file is sent as `application/octet-stream`.
- **A release is made of the tag as it is.** GitLab never makes a missing tag here: the call is refused.
