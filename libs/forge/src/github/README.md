# github

The pull requests and the releases of a repository on GitHub or on a GitHub Enterprise Server, and the CI job a process runs in. It implements [`ChangeRequests`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ChangeRequests) and [`Releases`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-Releases) over GitHub's REST API, on the global `fetch`: which pull request a branch or a commit belongs to, opening one, and keeping a note on it; a tag's release page, and the files attached to it. It imports no Node.js built-in and calls no command-line tool.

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

[`githubChangeRequests`](https://www.hyperfrontend.dev/docs/libraries/forge/github/#api-githubChangeRequests) answers the capability, or `null` with one sentence that says why: no repository, one on another host, no token, or an API over plain HTTP. It asks the host nothing to find out. A call that fails rejects with a [`ForgeError`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ForgeError), whose [`kind`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ForgeError-prop-kind) says whether GitHub refused, did not answer, or asked to wait.

## Verifying a webhook

[`verifyGithubWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/github/#api-verifyGithubWebhook) checks that `X-Hub-Signature-256` is `sha256=` and the HMAC-SHA-256 of the body under the webhook's secret, comparing in constant time over Web Crypto. A runtime without `crypto.subtle`, such as a browser page outside a secure context, makes it reject; every other failure is `false`.

```typescript
import { verifyGithubWebhook } from '@hyperfrontend/forge/github'
import { httpError, jsonResponse, route } from '@hyperfrontend/server'

const secret = process.env.WEBHOOK_SECRET ?? ''

const githubEvents = route('POST', '/hooks/github', async (request) => {
  const body = await request.body.bytes(65536)
  if (!(await verifyGithubWebhook(request.headers, body, secret))) throw httpError(401, 'signature-invalid')
  const event = await request.body.json(65536)
  return jsonResponse(202, { received: event !== null })
})
```

- **Pass the bytes as they arrived.** A body parsed and serialised again is other bytes, and fails.
- **Verify before parsing**, and parse only what was verified: those bytes, or a decoding of exactly those bytes. Above, the JSON parse reads the same memoised bytes.
- **The limit on the body is yours**, set where it is read.
- **Refuse a delivery you have seen**: a genuine delivery sent again passes every check. GitHub sends a redelivery with the same `X-GitHub-Delivery`, but that header is outside the signature, so whoever holds a copy can resend it under a new one. A digest of the body is the key nobody can change.
- **Rotate your own secret** by trying each secret you hold in turn.

## Reading a delivery

[`readGithubWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/github/#api-readGithubWebhook) verifies a delivery as [`verifyGithubWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/github/#api-verifyGithubWebhook) does, then reads it into a [`WebhookEvent`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-WebhookEvent), the same on every host. It runs wherever `crypto.subtle` exists.

```typescript
import { readGithubWebhook } from '@hyperfrontend/forge/github'
import { httpError, jsonResponse, route } from '@hyperfrontend/server'

const secret = process.env.WEBHOOK_SECRET ?? ''

const githubEvents = route('POST', '/hooks/github', async (request) => {
  const body = await request.body.bytes(262144)
  const reading = await readGithubWebhook(request.headers, body, secret)
  if (reading.problem === 'signature') throw httpError(401, 'signature-invalid')
  const { event, problem, member } = reading
  if (event === null) return jsonResponse(422, { problem: member ?? problem })
  return jsonResponse(202, { type: event.type, delivery: event.delivery })
})
```

| `X-GitHub-Event` | Read as   | The body must also hold                                                                                                    |
| ---------------- | --------- | -------------------------------------------------------------------------------------------------------------------------- |
| `'push'`         | `'ref'`   | An object at `/pusher`                                                                                                     |
| `'workflow_run'` | `'run'`   | `'requested'`, `'in_progress'` or `'completed'` at `/action`; objects at `/workflow` and `/workflow_run`; no `/deployment` |
| Any other        | `'other'` | Nothing: its body is not parsed                                                                                            |

Members are checked in this order, and a refusal names the first that failed: the agreement above, then the repository at `/repository/full_name` and `/repository/html_url`, then `/ref`, `/before` and `/after` for a push, or for a run `/workflow_run/id`, `/workflow_run/name`, `/workflow_run/html_url`, `/workflow_run/head_sha`, `/workflow_run/head_branch`, `/workflow_run/event`, `/workflow_run/status` and `/workflow_run/conclusion`.

- **The key is the SHA-256 of the body**, in base64url, because `X-GitHub-Delivery` is outside the signature. Two deliveries of the same bytes share it.
- **A run has ended** once its status is `'completed'`, is running while it is `'in_progress'`, and is waiting at any other status. A completed run's conclusion keeps the words `'success'`, `'cancelled'` and `'skipped'`; every other conclusion, `'timed_out'`, `'neutral'`, `'action_required'`, `'stale'` and `'startup_failure'` among them, is a failure. A completed run with no conclusion is refused.
- **The run's ref name** is its head branch: a tag's name for a run a tag started, without saying it is a tag, and the pull request's head branch, a fork's included, for a run a pull request started. A receiver that wants a branch's own runs also filters on [`trigger`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-WebhookRun-prop-trigger).
- **A re-run reports the same run id again.** A receiver keyed on the delivery acts on each attempt.
- **The signature carries no time.** A captured delivery verifies for ever, and its key catches it only while the receiver remembers the key.
- **Some events are never sent.** GitHub creates no push event for tags when more than three are pushed at once.
- **A Forgejo delivery also carries `X-GitHub-Event` and `X-Hub-Signature-256`**, with the same HMAC, and a push of Forgejo has GitHub's member names. One secret per webhook keeps a receiver set to GitHub from being handed one.

## The CI job

[`githubActionsHost`](https://www.hyperfrontend.dev/docs/libraries/forge/github/#api-githubActionsHost) reads the [`CiHost`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiHost) of a GitHub Actions job from its variables. It imports no file system: you hand it [`CiFiles`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiFiles), and `node:fs` gives both in one line.

```typescript
import { appendFileSync, readFileSync } from 'node:fs'
import { githubActionsHost } from '@hyperfrontend/forge/github'

const files = { readText: (path: string) => readFileSync(path, 'utf8'), append: (path: string, text: string) => appendFileSync(path, text) }
const { value: ci, reason } = githubActionsHost(process.env, { files, checkRunVariable: 'JOB_CHECK_RUN_ID' })

if (ci === null) {
  console.log(reason) // => not a GitHub Actions job, on a laptop
} else if (ci.run.change !== null) {
  ci.summary?.(`Checked ${ci.run.change.headBranch} at ${ci.run.change.head}\n`)
}
```

| Part of the job         | What GitHub hands                                                                                                                                                                   |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The run                 | Its id, attempt, number and page, the commit, the ref and the event that started it                                                                                                 |
| A pull request          | The event's payload, read once: the number, the branches, the labels, the title and whether it is a fork's. GitHub tests the merge                                                  |
| The job's page          | The check run id the workflow hands a step, in the variable [`checkRunVariable`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiHostOptions-prop-checkRunVariable) names |
| Folding and annotations | Workflow commands in the log                                                                                                                                                        |
| Values for later jobs   | One append to the file GITHUB_OUTPUT names                                                                                                                                          |
| Summary                 | The file GITHUB_STEP_SUMMARY names                                                                                                                                                  |
| Jobs and starting a run | The REST API with GITHUB_TOKEN. A job named in [`legs`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiHostOptions-prop-legs) is that leg                                |
| Workload token          | The identity provider, asked per audience where the job has the permission                                                                                                          |

- **The workflow hands over the check run id.** No variable names the job's page: give a step `JOB_CHECK_RUN_ID: ${{ job.check_run_id }}` and name that variable.
- **A fork's pull request gets no workload token.** GitHub gives its job no permission to ask.
- **A value for a later job may not span lines**, nor a name hold anything but letters, digits, `_` and `-`: the batch is refused before anything is written, so a pull request's title handed on cannot add outputs of its own.
- **The repository the run belongs to** is GITHUB_REPOSITORY on the server GITHUB_SERVER_URL names, or github.com without it: the base repository on a fork's pull request. [`changeRequestsOf`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/#api-changeRequestsOf) opens its pull requests with the token [`githubEnvironment`](https://www.hyperfrontend.dev/docs/libraries/forge/github/#api-githubEnvironment) takes. A GitHub Enterprise Server is read from the variables, whatever its name.
- **A Forgejo or a Gitea job is turned away**, though it sets GitHub's variables too. Read it with [`forgejoActionsHost`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/#api-forgejoActionsHost), or let [`ciHostOf`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/#api-ciHostOf) choose.

## Releases

[`githubReleases`](https://www.hyperfrontend.dev/docs/libraries/forge/github/#api-githubReleases) answers the release pages of a repository, from the same environment as the pull requests and absent for the same reasons, with no request made to find out. In a workflow the token needs `contents: write`. A release made with the workflow's own token starts no workflow: no event that token causes starts a run, but a dispatch.

```typescript
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { githubEnvironment, githubReleases } from '@hyperfrontend/forge/github'
import { repositoryAt } from '@hyperfrontend/forge/hosts'

const repository = repositoryAt('git@github.com:acme/app.git')
const { value: releases, reason } = githubReleases(githubEnvironment(repository, process.env))

if (releases === null) {
  console.log(reason)
} else {
  const notes = '## Fixes\n\n- The login page loads again.'
  const tag = 'v1.4.0'
  const created = { tag, title: tag, notes, prerelease: false }
  const release = await releases.create(created)
  console.log(release.url) // => https://github.com/acme/app/releases/tag/v1.4.0

  const path = 'dist/app-1.4.0.tgz'
  const { size } = await stat(path)
  const asset = {
    name: 'app-1.4.0.tgz',
    contentType: 'application/gzip',
    size,
    content: () => createReadStream(path),
  }
  await releases.attach?.(tag, asset)
}
```

| Member | Requests, in order                                                                                                                                                                                                 | Read as                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Find   | `GET releases/tags/<tag>`                                                                                                                                                                                          | The tag's published release, a prerelease included; its address is checked to be a web address. A draft is never found, since GitHub answers this route with a published release only, and neither is a release of a repository the token cannot see, since GitHub answers 404 for it                                                                                                                                                                                                                     |
| Create | `GET commits/refs/tags/<tag>` for its commit's id alone, `POST releases`, and after GitHub refuses the creation as invalid (422), `GET releases/tags/<tag>`                                                                           | Refused, with nothing created, where GitHub finds no commit for the tag: no such tag, a tag of something else, or a repository the token cannot see. The release is made at that commit and published at once, and GitHub makes it the repository's latest release unless it is a prerelease. A creation GitHub refuses for a tag that has a published release by then answers that release, its title and notes as they were; any other refusal rejects with GitHub's sentence |
| Attach | `GET releases/tags/<tag>`, `GET releases/<id>/assets`, `DELETE releases/assets/<id>` for each file of the same name, then the file sent to `<uploads>/repos/<owner>/<repository>/releases/<id>/assets?name=<name>` | Refused before anything is removed for a tag with no published release, and for a release GitHub answers `immutable: true`; a release without that member is not immutable. A file another call removed first counts as removed                                                                                                                                                                                                                                                                           |

- **A tag is sent whole, every character outside ASCII letters, digits and `-_.!~*'()` encoded, its slashes and percent signs among them**, so no part of it reads as a path of its own; GitHub takes a slash encoded in all three routes. It is also checked first by Git's rule for the name of a ref, for its meaning: a tag that rule refuses cannot be on GitHub, so [`find`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-Releases-method-find) answers `null` for it, and [`create`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-Releases-method-create) and [`attach`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-Releases-prop-attach) reject it as refused.
- **A file is checked before any call.** Its name is at most 255 ASCII letters, digits, `.`, `-` and `_`, the first and the last no `.`: GitHub renames any other name, and a renamed file would never be found again to be replaced. Its media type is a `type/subtype`, with parameters if any, of visible ASCII and spaces. Its size is a whole number of bytes below 2 GiB, GitHub's limit. A file that fails the check is refused.
- **Replacing takes more than one call.** Every file of the same name is removed, whatever its state, an upload that failed before included, then the new one is sent, so a failed upload leaves the release without the file until the call is made again. Two calls at the same moment for one name may both remove, and the second upload is refused with GitHub's sentence.
- **An immutable release takes no file**, and [`create`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-Releases-method-create) publishes at once: in a repository that makes its releases immutable, [`attach`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-Releases-prop-attach) refuses every release it made.
- **The file is sent as a stream** of the bytes [`content`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ReleaseAsset-prop-content) gives, read once per upload, with its size as the length. Content that gives more bytes or fewer is refused, and content that fails is unavailable. A redirect is followed on the same origin as for any write, with the file sent again from a new call of its content.
- **Attaching needs a `fetch` that sends a stream with its length.** Without a [`fetch`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-HostEnvironment-prop-fetch) of your own, [`attach`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-Releases-prop-attach) is `null` where the global one sends no stream, as in most browsers. Node.js's sends it with its length; a browser that sends a stream sends no length, and whether GitHub takes such an upload has not been tried. A `fetch` of your own is handed the stream with `duplex: 'half'`, and is trusted to send it with its length.
- **Files go where the API's root says.** An API at `https://api.github.com` takes them at `https://uploads.github.com`, and one at `https://api.<name>.ghe.com` at `https://uploads.<name>.ghe.com`; one whose root ends in `/api/v3`, as on a GitHub Enterprise Server, takes them at the same root ending in `/api/uploads`; any other root, such as a proxy's, at that root. The upload address GitHub writes in its answer is never requested, so on github.com and GHE.com the token goes to those two origins of GitHub's and no other.
- **An upload is bounded by its progress.** It fails as unavailable after 30 seconds without `fetch` reading the next part of the file, the time its content takes to give it included, and 30 seconds from the last part to the end of the answer. Every other call has 30 seconds in all.
- **Notes go as they are.** GitHub refuses notes past its own limit, and the rejection quotes it, since notes cut short would publish a release that says less than it should with nobody told.
- **Every other bound is the pull requests' own**, below: a redirect on the same origin only, a list read to its end, and an answer of at most 32 MiB.

## The token and the API

[`githubEnvironment`](https://www.hyperfrontend.dev/docs/libraries/forge/github/#api-githubEnvironment) reads the token from GITHUB_TOKEN and the API's root from GITHUB_API_URL, both for the server GITHUB_SERVER_URL names, or github.com without it. GH_TOKEN is for github.com alone, where it comes first. For a repository anywhere else it answers no token, so a remote with a look-alike name is never sent yours.

A [`HostEnvironment`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-HostEnvironment) written by hand does the same with a token from elsewhere. Without an [`apiRoot`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-HostEnvironment-prop-apiRoot) the API is `https://api.github.com` for github.com, and `/api/v3` below the web origin of any other server. The token has to read and write pull requests for the pull requests, and the repository's contents for its releases.

## What each member of the pull requests asks GitHub

| Member       | Request                                      | Read as                                                                                                                                                                                                                                 |
| ------------ | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open         | `POST pulls`                                 | A second one for the same head and base is refused, with GitHub's own sentence                                                                                                                                                          |
| Find         | `GET pulls?state=open&head=<owner>:<branch>` | Only a head in this repository, whose present owner is asked for once. One branch may have an open one per base: name the base too, or the one opened last is answered                                                                  |
| Get          | `GET pulls/<number>`                         | Merged once it has a merge time. A head whose repository was deleted is a fork's                                                                                                                                                        |
| For a commit | `GET commits/<id>/pulls`                     | The merged one of this repository whose merge commit it is. One merged by hand as a squash or a rebase is closed on GitHub, so the answer is `null`. For a few seconds after a merge GitHub may not know it yet, and answers `null` too |
| Keep a note  | `issues/<number>/comments`                   | A comment, edited in its place                                                                                                                                                                                                          |

## Bounds

- **The token goes to one origin.** A redirect is followed on the same origin only, which is what a renamed repository answers, and the address a host gives for a next page is never requested.
- **An incomplete answer is an error.** A list is read to its end, and one of more than 10,000 records rejects. So does an answer of more than 32 MiB, or a request that takes longer than 30 seconds.
- **A failure quotes the host**, in one line, with the token cut out.
- **A note is found by its first line**, the HTML comment `<!-- forge-note:preview -->` for the key preview. A tool that keeps its own notes passes its own prefix as [`notePrefix`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ChangeRequestOptions-prop-notePrefix), so its notes and another tool's never meet. A key is lower-case words joined by hyphens. It counts only in a comment of an app's bot, or of an owner, a member or a collaborator of the repository: a stranger's is left alone. Other apps and collaborators still pass, and a token with write access edits theirs under their name.
- **Two notes are possible for a moment.** Two calls at the same moment may post two notes; the next call for the key keeps one.
- **A number may be an issue's.** GitHub numbers issues and pull requests together, so a note kept on an issue's number is written to the issue.
