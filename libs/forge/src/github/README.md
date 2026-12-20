# github

The pull requests of a repository on GitHub or on a GitHub Enterprise Server, and the CI job a process runs in. It implements [`ChangeRequests`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ChangeRequests) over GitHub's REST API, on the global `fetch`: which pull request a branch or a commit belongs to, opening one, and keeping a note on it. It imports no Node.js built-in and calls no command-line tool.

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
- **A Forgejo or a Gitea job is turned away**, though it sets GitHub's variables too. Read it with [`forgejoActionsHost`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/#api-forgejoActionsHost), or let [`ciHostOf`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/#api-ciHostOf) choose.

## The token and the API

[`githubEnvironment`](https://www.hyperfrontend.dev/docs/libraries/forge/github/#api-githubEnvironment) reads the token from GITHUB_TOKEN and the API's root from GITHUB_API_URL, both for the server GITHUB_SERVER_URL names, or github.com without it. GH_TOKEN is for github.com alone, where it comes first. For a repository anywhere else it answers no token, so a remote with a look-alike name is never sent yours.

A [`HostEnvironment`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-HostEnvironment) written by hand does the same with a token from elsewhere. Without an [`apiRoot`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-HostEnvironment-prop-apiRoot) the API is `https://api.github.com` for github.com, and `/api/v3` below the web origin of any other server. The token has to read and write pull requests.

## What each member asks GitHub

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
