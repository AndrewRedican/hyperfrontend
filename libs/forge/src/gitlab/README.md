# gitlab

The merge requests of a project on GitLab, self-managed or not, and the CI job a process runs in. It implements [`ChangeRequests`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ChangeRequests) over GitLab's REST API, on the global `fetch`: which merge request a branch or a commit belongs to, opening one, and keeping a note on it. It imports no Node.js built-in and calls no command-line tool.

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

[`gitlabChangeRequests`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/#api-gitlabChangeRequests) answers the capability, or `null` with one sentence that says why: no repository, one on another host, no token, or an API over plain HTTP. It asks the host nothing to find out. A call that fails rejects with a [`ForgeError`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ForgeError), whose [`kind`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ForgeError-prop-kind) says whether GitLab refused, did not answer, or asked to wait.

## Verifying a webhook

[`verifyGitlabWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/#api-verifyGitlabWebhook) takes either of GitLab's two secrets, and the secret you pass decides which it checks, never the request. Every comparison takes constant time over Web Crypto. A runtime without `crypto.subtle`, such as a browser page outside a secure context, makes it reject; every other failure is `false`.

```typescript
import { verifyGitlabWebhook } from '@hyperfrontend/forge/gitlab'
import { httpError, jsonResponse, route } from '@hyperfrontend/server'

// why: the signing token as GitLab shows it, whsec_ and all
const signingToken = process.env.WEBHOOK_SIGNING_TOKEN ?? ''

const gitlabEvents = route('POST', '/hooks/gitlab', async (request) => {
  const body = await request.body.bytes(65536)
  if (!(await verifyGitlabWebhook(request.headers, body, signingToken))) throw httpError(401, 'signature-invalid')
  const event = await request.body.json(65536)
  return jsonResponse(202, { received: event !== null })
})
```

**The signing token** (GitLab 19.0 and later) is the one to use. Pass it as GitLab shows it, whsec\_ and all. It signs `webhook-id`, `webhook-timestamp` and the body, as Standard Webhooks does, and the delivery's time must be within 300 seconds of your clock either way, so keep the clock synchronised. The options set another tolerance or clock. A delivery sent again inside that window passes, so refuse a `webhook-id` you have seen, keeping each for twice the tolerance.

**The secret token** is for instances older than 19.0, and is GitLab's weaker mode: `X-Gitlab-Token` carries it in plain text and covers no part of the body, so only HTTPS keeps the body from being changed. It is a password in a header: keep request logging off that header. A secret token must not begin with whsec\_.

**Never hold both kinds in one list of secrets.** Trying the token when the signature fails lets whoever holds the token, which travels with every delivery, forge any body by leaving the signature out. To move to the signing token without a window:

1. Add a signing token to the webhook on GitLab and keep the secret token, so every delivery carries both.
2. Give your receiver the whsec\_ value in place of the secret token.
3. Remove the secret token from the webhook.

- **Pass the bytes as they arrived.** A body parsed and serialised again is other bytes, and fails.
- **Verify before parsing**, and parse only what was verified: those bytes, or a decoding of exactly those bytes. Above, the JSON parse reads the same memoised bytes.
- **The limit on the body is yours**, set where it is read.
- **Rotate your own secret** by trying each one you hold in turn, all of one kind.

## Reading a delivery

[`readGitlabWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/#api-readGitlabWebhook) verifies a delivery as [`verifyGitlabWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/#api-verifyGitlabWebhook) does, with the same secret and options, then reads it into a [`WebhookEvent`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-WebhookEvent), the same on every host.

```typescript
import { readGitlabWebhook } from '@hyperfrontend/forge/gitlab'
import { httpError, jsonResponse, route } from '@hyperfrontend/server'

const signingToken = process.env.WEBHOOK_SIGNING_TOKEN ?? ''

const gitlabEvents = route('POST', '/hooks/gitlab', async (request) => {
  const body = await request.body.bytes(262144)
  const reading = await readGitlabWebhook(request.headers, body, signingToken)
  if (reading.problem === 'signature') throw httpError(401, 'signature-invalid')
  const { event, problem, member } = reading
  if (event === null) return jsonResponse(422, { problem: member ?? problem })
  return jsonResponse(202, { type: event.type, delivery: event.delivery })
})
```

| `X-Gitlab-Event`  | Read as   | `/object_kind` must be |
| ----------------- | --------- | ---------------------- |
| `'Push Hook'`     | `'ref'`   | `'push'`               |
| `'Tag Push Hook'` | `'ref'`   | `'tag_push'`           |
| `'Pipeline Hook'` | `'run'`   | `'pipeline'`           |
| Any other         | `'other'` | Its body is not parsed |

Members are checked in this order, and a refusal names the first that failed: `/object_kind`, then the project at `/project/path_with_namespace` and `/project/web_url`, then `/ref`, `/before` and `/after` for a push, or for a pipeline `/object_attributes/id`, `/object_attributes/name`, `/object_attributes/url`, `/object_attributes/sha`, `/object_attributes/ref`, `/object_attributes/source` and `/object_attributes/status`.

- **The key is `webhook-id`**, the same on every retry and signed with the body under a signing token, where it is 1 to 255 of the letters, the digits, `_` and `-`. Older instances send the same value as `Idempotency-Key`, read next by the same rule. Without either, the key is the SHA-256 of the body, which two deliveries of the same bytes share.
- **Under the secret token the verifier vouches for no part of the body.** Whoever saw one delivery can produce any reading. Configure a signing token.
- **A pipeline has ended** at the status `'success'`, `'failed'`, `'canceled'` or `'skipped'`, is running at `'running'` and `'canceling'`, and is waiting at any other. `'canceled'` is read as cancelled, and `'failed'` as a failure.
- **The pipeline's ref name** is the branch or the tag it ran for. Its tag flag is not carried, so a receiver that wants a branch's own runs also filters on [`trigger`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-WebhookRun-prop-trigger), and a tag named like the branch still passes.
- **Deliveries arrive out of order**, and a pipeline reports its id again on each change.
- **Some events are never sent.** By default GitLab sends no push or tag event when one push changes more than three refs.
- **Only the signing token carries a time**, which the verifier holds to its tolerance.

## The CI job

[`gitlabCiHost`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/#api-gitlabCiHost) reads the [`CiHost`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiHost) of a GitLab CI job from its variables. It imports no file system: you hand it [`CiFiles`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiFiles), and `node:fs` gives both in one line.

```typescript
import { appendFileSync, readFileSync } from 'node:fs'
import { gitlabCiHost } from '@hyperfrontend/forge/gitlab'

const files = { readText: (path: string) => readFileSync(path, 'utf8'), append: (path: string, text: string) => appendFileSync(path, text) }
// in .gitlab-ci.yml: artifacts: { reports: { dotenv: handoff.env } }
const { value: ci, reason } = gitlabCiHost(process.env, { files, handOffFile: 'handoff.env' })

if (ci === null) {
  console.log(reason) // => not a GitLab CI job, on a laptop
} else {
  console.log(ci.log.group('Coverage', ['lines 93.4%']).join('\n'))
  ci.handOff({ COVERAGE: '93.4' })
}
```

| Part of the job       | What GitLab hands                                                                                                                                                                             |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The run               | The pipeline's id, number and page, the job's page, the commit, the branch or the tag, and the pipeline's source                                                                              |
| A merge request       | Its variables: the number, the branches, the labels, the title and whether it is a fork's. A merged results or merge train pipeline tests the merge, any other the source's commit            |
| Folding               | A collapsed section of the log, stamped by the clock                                                                                                                                          |
| Values for later jobs | One append to the dotenv report the job declares, named by [`handOffFile`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiHostOptions-prop-handOffFile)                            |
| Workload token        | The ID token the job declares for an audience, in the variable [`idTokenVariables`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiHostOptions-prop-idTokenVariables) names for it |

- **The project the pipeline belongs to** is CI_PROJECT_PATH on the server CI_SERVER_URL names, or gitlab.com without it, and on a merge request pipeline CI_MERGE_REQUEST_PROJECT_PATH, the target project. A fork's merge request pipeline runs in the fork and sees the fork's CI/CD variables, so a GITLAB_TOKEN there is the fork owner's, if it is set at all. [`changeRequestsOf`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/#api-changeRequestsOf) opens the project's merge requests with GITLAB_TOKEN, never CI_JOB_TOKEN.
- **An instance mounted below its origin**, such as CI_SERVER_URL `https://example.com/gitlab`, gives the origin alone and the project's path below the mount: the repository's address lacks the mount, as an SSH remote's does, and its API is still reached through CI_API_V4_URL.
- **No summary, no annotation list, no jobs, no starting a run.** GitLab shows no summary and lists no annotations, and what a job token may call is set per project, so those members are `null`.
- **An attempt from GitLab 19.3.** It is the job's own retries plus one; before 19.3 a retried job reads as attempt 1.
- **Handing off needs the report's file**, and keeps to a dotenv report's rules: a name of letters, digits and `_`, no value that spans lines, and GitLab's limit of 5 KB on the file. An empty batch writes nothing.
- **An ID token is fixed for the job.** Its audience is declared under id_tokens in the job's definition and it lasts the job's timeout, so asking again answers the same token.
- **A list handed on cannot drive a matrix.** GitLab's `parallel:matrix` is fixed in the definition; a later job reads the list as a variable.

## The token and the API

[`gitlabEnvironment`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/#api-gitlabEnvironment) reads the token from GITLAB_TOKEN, and the API's root from CI_API_V4_URL. Both are for the server CI_SERVER_URL names, or gitlab.com without it. For a project anywhere else it answers no token. The token a CI job is given by itself is not read: GitLab lets it neither open a merge request nor write a note.

A [`HostEnvironment`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-HostEnvironment) written by hand does the same with a token from elsewhere. Without an [`apiRoot`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-HostEnvironment-prop-apiRoot) the API is `/api/v4` below the project's web origin; an instance mounted below a path needs one. Its repository path must leave the mount out, as an SSH remote does: an HTTPS remote that still holds it answers no capability, with that as the reason. The token needs the scope named api, which covers reading and writing.

## What each member asks GitLab

An id is the number a merge request has in its project.

| Member       | Request                                                  | Read as                                                                                                                                              |
| ------------ | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open         | `POST merge_requests`                                    | A second one for the same source and target branch is refused, with GitLab's own sentence                                                            |
| Find         | `GET merge_requests?state=opened&source_branch=<branch>` | Only one whose source project is its target project. One branch may have an open one per base: name the base too, or the one opened last is answered |
| Get          | `GET merge_requests/<number>`                            | One that is locked is being merged, and still open                                                                                                   |
| For a commit | `GET repository/commits/<id>/merge_requests`             | The merged one of this project whose merge commit or squashed commit it is, or whose last commit it is where the merge only moved the branch forward |
| Keep a note  | `merge_requests/<number>/notes`                          | A note of a person or a tool; what GitLab writes itself is passed over                                                                               |

## Bounds

- **The token goes to one origin.** A redirect is followed on the same origin only, which is what a renamed repository answers, and the address a host gives for a next page is never requested.
- **An incomplete answer is an error.** A list is read to its end, and one of more than 10,000 records rejects. So does an answer of more than 32 MiB, or a request that takes longer than 30 seconds.
- **A failure quotes the host**, in one line, with the token cut out.
- **A note is found by its first line**, the HTML comment `<!-- forge-note:preview -->` for the key preview. A tool that keeps its own notes passes its own prefix as [`notePrefix`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ChangeRequestOptions-prop-notePrefix), so its notes and another tool's never meet. A key is lower-case words joined by hyphens. It counts only in a note of the token's own user, so a note kept with another user's token is not replaced. A token that may not read its own user, for want of the scope named read_user or the one named api, is refused, and nothing is written.
- **Two notes are possible for a moment.** Two calls at the same moment may post two notes; the next call for the key keeps one.
- **GitLab runs quick actions.** A line of a description or a note that starts with one, such as `/merge`, is carried out as the token's user. Put text somebody else wrote in a fenced block.
