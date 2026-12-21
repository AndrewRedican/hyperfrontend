# forgejo

The pull requests of a repository on a Forgejo instance, Codeberg among them, and the CI job a process runs in. It implements [`ChangeRequests`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ChangeRequests) over Forgejo's REST API, on the global `fetch`: which pull request a branch or a commit belongs to, opening one, and keeping a note on it. It imports no Node.js built-in and calls no command-line tool.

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

[`forgejoChangeRequests`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/#api-forgejoChangeRequests) answers the capability, or `null` with one sentence that says why: no repository, one on another host, no token, or an API over plain HTTP. It asks the host nothing to find out. A call that fails rejects with a [`ForgeError`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ForgeError), whose [`kind`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ForgeError-prop-kind) says whether Forgejo refused, did not answer, or asked to wait.

## Verifying a webhook

[`verifyForgejoWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/#api-verifyForgejoWebhook) checks that `X-Forgejo-Signature` is the HMAC-SHA-256 of the body under the webhook's secret, in hexadecimal with no prefix, comparing in constant time over Web Crypto. A runtime without `crypto.subtle`, such as a browser page outside a secure context, makes it reject; every other failure is `false`.

```typescript
import { verifyForgejoWebhook } from '@hyperfrontend/forge/forgejo'
import { httpError, jsonResponse, route } from '@hyperfrontend/server'

const secret = process.env.WEBHOOK_SECRET ?? ''

const forgejoEvents = route('POST', '/hooks/forgejo', async (request) => {
  const body = await request.body.bytes(65536)
  if (!(await verifyForgejoWebhook(request.headers, body, secret))) throw httpError(401, 'signature-invalid')
  const event = await request.body.json(65536)
  return jsonResponse(202, { received: event !== null })
})
```

- **Gitea is taken too.** Gitea sends only `X-Gitea-Signature`, which is read when Forgejo's header is absent; a Forgejo header that is present, even empty, is never passed over. A Forgejo delivery also carries GitHub's header, with GitHub's scheme.
- **Pass the bytes as they arrived.** A body parsed and serialised again is other bytes, and fails.
- **Verify before parsing**, and parse only what was verified: those bytes, or a decoding of exactly those bytes. Above, the JSON parse reads the same memoised bytes.
- **The limit on the body is yours**, set where it is read.
- **Refuse a delivery you have seen**, by a digest of the body: a genuine delivery sent again passes every check. Not by `X-Forgejo-Delivery`, which a replay from Forgejo's own page sends anew with the same body (Forgejo 17.0.4), and which is outside the signature.
- **Rotate your own secret** by trying each secret you hold in turn.

## Reading a delivery

[`readForgejoWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/#api-readForgejoWebhook) verifies a delivery as [`verifyForgejoWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/#api-verifyForgejoWebhook) does, then reads it into a [`WebhookEvent`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-WebhookEvent), the same on every host. The type is read from `X-Forgejo-Event-Type`, or from `X-Gitea-Event-Type` where Forgejo's is absent, never from `X-Forgejo-Event`, which folds some types together.

```typescript
import { readForgejoWebhook } from '@hyperfrontend/forge/forgejo'
import { httpError, jsonResponse, route } from '@hyperfrontend/server'

const secret = process.env.WEBHOOK_SECRET ?? ''

const forgejoEvents = route('POST', '/hooks/forgejo', async (request) => {
  const body = await request.body.bytes(262144)
  const reading = await readForgejoWebhook(request.headers, body, secret)
  if (reading.problem === 'signature') throw httpError(401, 'signature-invalid')
  const { event, problem, member } = reading
  if (event === null) return jsonResponse(422, { problem: member ?? problem })
  return jsonResponse(202, { type: event.type, delivery: event.delivery })
})
```

| `X-Forgejo-Event-Type`                                                                                                                                                                 | Read as   | The body must also hold                                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `'push'`                                                                                                                                                                               | `'ref'`   | An object at `/pusher`                                                                                                                                   |
| `'workflow_run_blocked'`, `'workflow_run_cancelled'`, `'workflow_run_failure'`, `'workflow_run_running'`, `'workflow_run_skipped'`, `'workflow_run_success'`, `'workflow_run_waiting'` | `'run'`   | `'new_run_attempt'`, `'run_status_changed'` or `'run_completed'` at `/action`; no `/job`; an object at `/run`, and the type's last word at `/run/status` |
| `'action_run_success'`, `'action_run_failure'`                                                                                                                                         | `'run'`   | The type's last word at `/action`; a text at `/prior_status`; an object at `/run`                                                                        |
| Any other, the job events and `'action_run_recover'` among them                                                                                                                        | `'other'` | Nothing: its body is not parsed                                                                                                                          |

Members are checked in this order, and a refusal names the first that failed: the agreement above, then the repository at `/repository/full_name` and `/repository/html_url` for a push, at `/run/repository/full_name` and `/run/repository/html_url` for a run, then `/ref`, `/before` and `/after` for a push, or for a run `/run/id`, `/run/workflow_id`, `/run/html_url`, `/run/commit_sha`, `/run/prettyref`, `/run/event` and `/run/status`.

- **A completed run is sent twice**, once in each family, while Forgejo keeps the deprecated action run events beside the workflow run events, which Forgejo 17.0 first sends. The two bodies differ, so their keys differ: subscribe the webhook to one family, or drop one by [`name`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-WebhookEventBase-prop-name). `'action_run_failure'` is sent for every run that did not succeed, and `'action_run_recover'`, which Forgejo 12 to 16 also send beside a success, reads as another event.
- **The last word of a workflow run type must be the run's status**, since Forgejo names the type by it, and is never read as the outcome: a type that differs from the status is a body resent under another label.
- **The key is the SHA-256 of the body**, in base64url, since a replay sends the same body under a new `X-Forgejo-Delivery`. Two deliveries of the same bytes share it: a push carries no time of its own, so pushing a branch from A to B, back to A and to B again may send the first body again, and the third push is then taken for a redelivery while the key is remembered.
- **A run has ended** at the status `'success'`, `'failure'`, `'cancelled'` or `'skipped'`, is running at `'running'`, and is waiting at any other, `'waiting'`, `'blocked'` and `'unknown'` among them. The run's id is the one FORGEJO_RUN_ID names, not its number in the repository.
- **The run's ref name** is a branch's or a tag's short name, without saying which, and `#<number>` for a run a pull request started. The run's name is its workflow's file name. A receiver that wants a branch's own runs also filters on [`trigger`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-WebhookRun-prop-trigger).
- **The signature carries no time.** A captured delivery verifies for ever, and its key catches it only while the receiver remembers the key.
- **A run event embeds the event that started the run** as text, so it grows with a large push: size the bound on the body for it.
- **Gitea is not read.** Its deliveries verify as Forgejo's and its pushes read as Forgejo's, but its run event, `'workflow_run'`, has another body and reads as another event.

## The CI job

[`forgejoActionsHost`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/#api-forgejoActionsHost) reads the [`CiHost`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiHost) of a Forgejo Actions job from its variables, only those named FORGEJO\_. It imports no file system: you hand it [`CiFiles`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiFiles), and `node:fs` gives both in one line.

```typescript
import { appendFileSync, readFileSync } from 'node:fs'
import { forgejoActionsHost } from '@hyperfrontend/forge/forgejo'

const files = { readText: (path: string) => readFileSync(path, 'utf8'), append: (path: string, text: string) => appendFileSync(path, text) }
const { value: ci, reason } = forgejoActionsHost(process.env, { files, legs: ['linux'] })

if (ci === null) {
  console.log(reason) // => not a Forgejo Actions job, on a laptop
} else {
  console.log(ci.run.change?.checkout) // => head: Forgejo tests the head, not a merge
  console.log(await ci.jobs?.())
}
```

| Part of the job         | What Forgejo hands                                                                                                                                    |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| The run                 | Its id, attempt, number and page, the commit, the ref and the event that started it                                                                   |
| A pull request          | The event's payload, read once: the number, the branches, the labels, the title and whether it is a fork's                                            |
| Folding                 | The markers Forgejo documents in the log                                                                                                              |
| Values for later jobs   | One append to the file FORGEJO_OUTPUT names                                                                                                           |
| Summary                 | The file FORGEJO_STEP_SUMMARY names                                                                                                                   |
| Jobs and starting a run | The REST API with FORGEJO_TOKEN. A job named in [`legs`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiHostOptions-prop-legs) is that leg |
| Workload token          | The identity provider, asked per audience where the workflow enables it                                                                               |

- **The repository the run belongs to** is FORGEJO_REPOSITORY on the server FORGEJO_SERVER_URL names, and is null without that variable: no instance is the usual one. On a fork's pull request it is the base repository. [`changeRequestsOf`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/#api-changeRequestsOf) opens its pull requests with FORGEJO_TOKEN, the job's own.
- **An instance mounted below its origin** gives the origin alone: the repository's address lacks the mount, as an SSH remote's does, while the run's page keeps it, and the API is still reached through FORGEJO_API_URL.
- **The head is checked out, not a merge**, and Forgejo lists no annotations and names no page of the job, so those are `null`. A job's page is in its entry of the jobs.
- **Forgejo Runner 7 or later** sets the variables read here. A summary shows from Forgejo 17 with Forgejo Runner 13.2.
- **A fork's pull request gets no workload token.** Forgejo turns the identity provider off for it.
- **A value for a later job may not span lines**, nor a name hold anything but letters, digits, `_` and `-`: the batch is refused before anything is written.

## The token and the API

[`forgejoEnvironment`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/#api-forgejoEnvironment) reads the token from FORGEJO_TOKEN, and the API's root from FORGEJO_API_URL. Both are for the server FORGEJO_SERVER_URL names, which has to be set: no instance is the usual one, so a token without a server could be anyone's. A Forgejo CI job has all three.

A [`HostEnvironment`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-HostEnvironment) written by hand does the same with a token from elsewhere. Without an [`apiRoot`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-HostEnvironment-prop-apiRoot) the API is `/api/v1` below the repository's web origin; an instance mounted below a path needs one. Its repository path must leave the mount out, as an SSH remote does: an HTTPS remote that still holds it answers no capability, with that as the reason. The token has to write repositories and issues, since Forgejo counts a comment as an issue's, and to read its own user.

## What each member asks Forgejo

| Member       | Request                              | Read as                                                                                                                                                                                      |
| ------------ | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open         | `POST pulls`                         | A second one for the same head and base is refused, with Forgejo's own sentence                                                                                                              |
| Find         | `GET pulls?state=open&head=<branch>` | Only a head in this repository. One branch may have an open one per base: name the base too, or the one opened last is answered. A server that does not know the filter is read page by page |
| Get          | `GET pulls/<number>`                 | A head whose branch is deleted, or that was pushed without one, is named by its label                                                                                                        |
| For a commit | `GET commits/<id>/pull`              | The one whose merge made the commit, and `null` on a server without the route                                                                                                                |
| Keep a note  | `issues/<number>/comments`           | A comment, edited in its place                                                                                                                                                               |

## Bounds

- **The token goes to one origin.** A redirect is followed on the same origin only, which is what a renamed repository answers, and the address a host gives for a next page is never requested.
- **An incomplete answer is an error.** A list is read to its end, and one of more than 10,000 records rejects. So does an answer of more than 32 MiB, or a request that takes longer than 30 seconds.
- **A failure quotes the host**, in one line, with the token cut out.
- **A note is found by its first line**, the HTML comment `<!-- forge-note:preview -->` for the key preview. A tool that keeps its own notes passes its own prefix as [`notePrefix`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ChangeRequestOptions-prop-notePrefix), so its notes and another tool's never meet. A key is lower-case words joined by hyphens. It counts only in a comment of the token's own user, so one kept with another user's token is not replaced. A token without the scope `read:user` is refused, and nothing is written.
- **Two notes are possible for a moment.** Two calls at the same moment may post two notes; the next call for the key keeps one.
- **A number may be an issue's.** Forgejo numbers issues and pull requests together, so a note kept on an issue's number is written to the issue.
- **Comments come in one answer.** Forgejo does not page them, so a pull request whose comments pass 32 MiB rejects.
