# any-host

Reach every host's adapters from a composition root: verify any host's webhook, find the CI host a job runs on, and reach its change requests and releases.

Each host's own entry holds what is that host's alone. This entry holds what names every host the package has an adapter for, so it reaches all of their adapters: import it only at the composition root, the one place that chooses a host, and import a host's own entry everywhere the host is known.

## Verifying a webhook

[`verifyWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/#api-verifyWebhook) checks a delivery by the scheme of the host that sent it, when that host is a value: read from your settings, or narrowed from the kind of host [`repositoryAt`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/#api-repositoryAt) found. Where the host is known when you write the code, call its verifier instead: [`verifyGithubWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/github/#api-verifyGithubWebhook), [`verifyGitlabWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/#api-verifyGitlabWebhook), [`verifyForgejoWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/#api-verifyForgejoWebhook) or [`verifyForgeWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-verifyForgeWebhook).

```typescript
import type { WebhookKind } from '@hyperfrontend/forge'
import { verifyWebhook } from '@hyperfrontend/forge/any-host'
import { httpError, jsonResponse, route } from '@hyperfrontend/server'

const kind = (process.env.WEBHOOK_HOST ?? 'github') as WebhookKind
const secret = process.env.WEBHOOK_SECRET ?? ''

const events = route('POST', '/hooks', async (request) => {
  const body = await request.body.bytes(65536)
  if (!(await verifyWebhook(kind, request.headers, body, secret))) {
    throw httpError(401, 'signature-invalid')
  }
  const event = await request.body.json(65536)
  return jsonResponse(202, { received: event !== null })
})
```

The answer is `true` only for a delivery the secret signed, and `false` for anything else, a kind it does not know included. It rejects only where the runtime has no `crypto.subtle`, such as a browser page outside a secure context. Pass the body's bytes as they arrived, verify before parsing, and parse only those bytes; each host's page says what else its scheme asks of you, GitLab's two secrets above all.

## Which CI host a job runs on

[`ciHostOf`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/#api-ciHostOf) reads the [`CiHost`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiHost) of a job on GitHub Actions, GitLab CI or Forgejo Actions, for a script that runs on whichever it is. Where the host is known when you write the code, call its own factory instead: [`githubActionsHost`](https://www.hyperfrontend.dev/docs/libraries/forge/github/#api-githubActionsHost), [`gitlabCiHost`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/#api-gitlabCiHost) or [`forgejoActionsHost`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/#api-forgejoActionsHost).

```typescript
import { appendFileSync, readFileSync } from 'node:fs'
import { ciHostOf } from '@hyperfrontend/forge/any-host'

const files = { readText: (path: string) => readFileSync(path, 'utf8'), append: (path: string, text: string) => appendFileSync(path, text) }
const { value: ci, reason } = ciHostOf(process.env, { files })

if (ci === null) {
  console.log(reason) // => not a job of GitHub Actions, GitLab CI or Forgejo Actions
} else if (ci.summary === null) {
  console.log('this host shows no summary')
} else {
  ci.summary('| lines | 93.4% |\n')
}
```

It asks each adapter whether the job is its own, Forgejo first, then GitLab, then GitHub: a Forgejo job also sets GitHub's variables. One that claims the job and cannot read it answers its own reason, and so does GitHub's for a Gitea Actions job, which no adapter reads. The options go to whichever adapter answers, and each reads the members for its host and ignores the rest. What each host can and cannot answer is on its own page.

## The change requests of the job's repository

[`changeRequestsOf`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/#api-changeRequestsOf) answers the change requests of the repository a job runs for, through the adapter of the host it runs on. The [`CiHost`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiHost) already names both, in [`kind`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiHost-prop-kind) and [`repository`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiHost-prop-repository), read from the host's own variables: a Forgejo instance, a self-managed GitLab or a GitHub Enterprise Server needs nothing declared.

```typescript
import { appendFileSync, readFileSync } from 'node:fs'
import { changeRequestsOf, ciHostOf } from '@hyperfrontend/forge/any-host'

const files = { readText: (path: string) => readFileSync(path, 'utf8'), append: (path: string, text: string) => appendFileSync(path, text) }
const { value: ci, reason: notCi } = ciHostOf(process.env, { files })
const change = ci?.run.change ?? null

if (ci === null || change === null) {
  console.log(notCi ?? 'Not a pull request run, so there is no note to keep.')
} else {
  const options = { notePrefix: 'coverage:' }
  const { value: changes, reason } = changeRequestsOf(ci, process.env, options)
  if (changes === null) throw new Error(reason)
  await changes.setNote(change.id, 'table', '| lines | 93.4% |')
}
```

The run already names its change request in [`id`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ChangeRun-prop-id), the same id every member takes, so nothing is looked up by branch. It takes the variables beside the host because the token is in them, and a host object holds none. The token is the one each host's environment reader takes, for the server the variables name and no other: GITHUB_TOKEN, which the workflow hands the step, with GH_TOKEN first on github.com alone; GITLAB_TOKEN, which you set in the project, never the job's own token, which GitLab does not let write a note; FORGEJO_TOKEN, the job's own. It makes no request, and nothing waits or retries.

The answer is absent with a reason where the host does not say which it is, where it is Forge, which has no change requests, where no adapter is for its kind, and where the job names no repository or no server, which each host's page explains. After that, every reason is the adapter's own, such as a missing token. The options are checked first, every problem in one `TypeError`.

A CI host's repository can be a mirror whose change requests live elsewhere: GitLab CI for an external repository, or a Forgejo mirror running Actions. The answer is then the mirror's.

## The releases of the job's repository

[`releasesOf`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/#api-releasesOf) answers the release pages of the repository a job runs for, through the adapter of the host it runs on, the way [`changeRequestsOf`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/#api-changeRequestsOf) answers its change requests: a script that publishes a tag's release names no host.

```typescript
import { appendFileSync, readFileSync } from 'node:fs'
import { ciHostOf, releasesOf } from '@hyperfrontend/forge/any-host'

const files = { readText: (path: string) => readFileSync(path, 'utf8'), append: (path: string, text: string) => appendFileSync(path, text) }
const { value: ci, reason: notCi } = ciHostOf(process.env, { files })
const ref = ci?.run.ref ?? ''
const tag = ref.startsWith('refs/tags/') ? ref.slice('refs/tags/'.length) : null

if (ci === null || tag === null) {
  console.log(notCi ?? 'Not a run for a tag, so there is no release to publish.')
} else {
  const { value: releases, reason } = releasesOf(ci, process.env)
  if (releases === null) throw new Error(reason)
  const notes = readFileSync('notes.md', 'utf8')
  const created = { tag, title: tag, notes, prerelease: false }
  const release = (await releases.find(tag)) ?? (await releases.create(created))
  console.log(release.url)
}
```

It takes the variables beside the host for the token, the one each host's environment reader takes, as for the change requests: GITHUB_TOKEN, with GH_TOKEN first on github.com alone; GITLAB_TOKEN; FORGEJO_TOKEN. It makes no request, and nothing waits or retries. The one option is a [`fetch`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/#api-ReleasesOfOptions-prop-fetch) where the global one is not wanted, checked first: a member that is no option, or a `fetch` that is no function, is a `TypeError` that names every problem.

The answer is absent with a reason where the host does not say which it is, where it is Forge, which has no release pages, where no adapter is for its kind, and where the job names no repository or no server. After that, every reason is the adapter's own, such as a missing token.

The three hosts differ in what a release is, and each page says how: [GitHub](https://www.hyperfrontend.dev/docs/libraries/forge/github/) refuses a file for an immutable release, [GitLab](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/) has no prerelease mark and keeps a file in its package registry, and [Forgejo](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/) keeps one release per tag, a draft included, whatever the case of its letters. What is the same on all three: a tag the host lacks is refused, a release that exists is answered as it is, and a file's name and media type are checked by one rule before any call, its size by each host's own bound.

A CI host's repository can be a mirror whose releases live elsewhere, as for the change requests. The answer is then the mirror's.

## Reading a delivery

[`readWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/#api-readWebhook) verifies a delivery by the scheme of the host that sent it, then reads it into a [`WebhookEvent`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-WebhookEvent): a ref that changed, a run that changed state, or anything else, the same on every host. A receiver cannot read a delivery it has not verified. Where the host is known when you write the code, call its reader instead: [`readGithubWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/github/#api-readGithubWebhook), [`readGitlabWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/#api-readGitlabWebhook), [`readForgejoWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/#api-readForgejoWebhook) or [`readForgeWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-readForgeWebhook).

```typescript
import type { WebhookKind } from '@hyperfrontend/forge'
import type { ServiceResponse } from '@hyperfrontend/server'
import { readWebhook, webhookTypeOf } from '@hyperfrontend/forge/any-host'
import { httpError, jsonResponse, route } from '@hyperfrontend/server'

const kind = (process.env.WEBHOOK_HOST ?? 'github') as WebhookKind
const secret = process.env.WEBHOOK_SECRET ?? ''
const NOTHING: ServiceResponse = { status: 204, headers: {}, body: null }

const events = route('POST', '/hooks', async (request) => {
  if (webhookTypeOf(kind, request.headers) !== 'run') return NOTHING
  const body = await request.body.bytes(262144)
  const reading = await readWebhook(kind, request.headers, body, secret)
  const { event, problem, member } = reading
  if (problem === 'signature') throw httpError(401, 'signature-invalid')
  if (event === null) return jsonResponse(422, { problem: member ?? problem })
  if (event.type !== 'run') return NOTHING
  return jsonResponse(202, { run: event.run.id, outcome: event.run.outcome })
})
```

| Host    | A ref event                      | A run event                                                   | Key                                                               |
| ------- | -------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------- |
| GitHub  | `'push'`                         | `'workflow_run'`                                              | The SHA-256 of the body                                           |
| GitLab  | `'Push Hook'`, `'Tag Push Hook'` | `'Pipeline Hook'`                                             | `webhook-id`, else `Idempotency-Key`, else the body's SHA-256     |
| Forgejo | `'push'`                         | The workflow run events, and the deprecated action run events | The SHA-256 of the body                                           |
| Forge   | `'push'`, `'tag'`                | None: Forge sends no run events                               | The body's own delivery id; for another event, the body's SHA-256 |

- **What an event means comes from the body the verifier vouched for.** The header only chooses which shape is checked, and the body must agree with it, so a body resent under another label is refused. A refusal of the body names the first member that failed as a JSON Pointer, never a value, and only once the signature holds.
- **Under GitLab's older secret token the verifier vouches for no part of the body**: whoever saw one delivery can produce any reading. Configure a signing token.
- **[`webhookTypeOf`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/#api-webhookTypeOf) reads the header alone**, so a receiver can answer 204 before reading a body. Nothing signs that header: a request that claims a type the receiver acts on still costs a body read and an HMAC, and the early 204 tells a prober which events the receiver acts on.
- **The bound on the body is yours**, set before it is read; the reader adds none and holds the bytes, their text and the parsed value at once. Size it for your hosts' largest event: a Forgejo run event embeds the event that started the run, and a GitLab pipeline lists its jobs.
- **Use one secret per webhook.** Nothing reads the host from a request: a Forgejo delivery also carries GitHub's headers with the same HMAC, so a receiver set to GitHub accepts one signed with its secret.
- **A key that is the body's digest joins two events whose bodies are the same bytes**, and only GitLab's signing token carries a time: a captured delivery of another host verifies for ever, and its key catches it only while the receiver remembers the key.
- **Forgejo sends a completed run in two families** while it keeps the deprecated one: subscribe to one. Each host's page says what else its events mean, its run's ref name above all.
