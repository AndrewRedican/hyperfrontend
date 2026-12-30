# any-host

Reach every host's adapters from a composition root: verify any host's webhook, find the CI host a job runs on, and reach its change requests and releases.

Import it only at the composition root, the one place that chooses a host. Where the host is known when you write the code, import that host's own entry instead. [How the hosts differ](https://www.hyperfrontend.dev/docs/libraries/forge/architecture/#7-a-hosts-difference-is-said-never-smoothed-over) compares what each one answers.

## Which CI host a job runs on

[`ciHostOf`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/#api-ciHostOf) reads the [`CiHost`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiHost) of a job on GitHub Actions, GitLab CI or Forgejo Actions, asking Forgejo first, since a Forgejo job also sets GitHub's variables.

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

## The job's change requests and releases

[`changeRequestsOf`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/#api-changeRequestsOf) and [`releasesOf`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/#api-releasesOf) answer them for the repository a job runs for, through the adapter of its host. The [`CiHost`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiHost) already names the host and the repository from the host's own variables, so a Forgejo instance, a self-managed GitLab or a GitHub Enterprise Server needs nothing declared.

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

Both take the variables beside the host for the token: GITHUB_TOKEN, with GH_TOKEN first on github.com alone; GITLAB_TOKEN, which you set in the project; or FORGEJO_TOKEN, the job's own.

An absent answer says why, such as a job on Forge or a missing token. A job in a mirror, such as GitLab CI for an external repository, answers the mirror's change requests and releases.

## Webhooks

[`verifyWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/#api-verifyWebhook) and [`readWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/#api-readWebhook) check a delivery by the scheme of the host a value names, such as one read from your settings. [`readWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/#api-readWebhook) then reads it into the [`WebhookEvent`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-WebhookEvent) every host shares: a ref that changed, a run that changed state, or another event. [Receive your Git host's webhooks safely](https://www.hyperfrontend.dev/docs/guides/receive-your-git-hosts-webhooks-safely/) builds the whole receiver.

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

- **Pass the bytes as they arrived, under a bound of your own**, sized for your hosts' largest event: a Forgejo run event embeds the event that started the run, and a GitLab pipeline lists its jobs.
- **What an event means comes from the body the verifier vouched for.** The header only chooses which shape is checked, and the body must agree with it. A refusal names the first member that failed as a JSON Pointer, never its value.
- **[`webhookTypeOf`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/#api-webhookTypeOf) reads the unsigned header alone**, so a receiver can answer 204 before reading a body.
- **Use one secret per webhook.** A Forgejo delivery also carries GitHub's headers with the same HMAC, so a receiver set to GitHub accepts one signed with its secret.
- **Under GitLab's older secret token, the verifier vouches for no part of the body.** Configure a [signing token](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/#webhooks).
