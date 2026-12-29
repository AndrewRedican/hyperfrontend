# How to receive your Git host's webhooks safely

You will build a small service that turns your Git host's webhooks into something useful: a message in your team's chat when CI fails on `main`, posted once per failure. It refuses a delivery the host did not sign, a body too large to hold, a repository you do not watch and a flood, and it finishes the delivery in hand before it stops. The same service takes GitHub, GitLab or Forgejo, chosen by one variable.

A webhook receiver is a public address that anyone can post to, and the host may send the same delivery more than once. Without these checks, a forged request posts what its sender wrote, a large one fills memory, and a redelivery posts the same failure twice.

The examples come from a receiver for the event each host sends when a CI run finishes, posting to a chat's incoming webhook that takes `{ "text": "..." }`, as Slack's and Mattermost's do. Swap the event and the action for your own as you go.

The links marked "example" lead to the run-state service of this project, which takes GitHub's deliveries of its pipeline's runs.

## 1. Start a service that listens

Install the packages: [`@hyperfrontend/forge`](/docs/libraries/forge/any-host) verifies and reads the deliveries, [`@hyperfrontend/server`](/docs/libraries/server) runs the service and [`@hyperfrontend/logging`](/docs/libraries/logging) reports a failed post:

```bash
npm install @hyperfrontend/forge @hyperfrontend/server @hyperfrontend/logging
```

Define the service with [`defineService`](/docs/libraries/server#api-defineService). Its environment is declared with [`defineEnvironment`](/docs/libraries/server/environment#api-defineEnvironment), so a deployment missing a variable stops before it listens, and the secret is read with [`asSecret`](/docs/libraries/server/environment#api-asSecret), which never prints:

| Variable               | Holds                                                                    |
| ---------------------- | ------------------------------------------------------------------------ |
| `WEBHOOK_HOST`         | `github`, `gitlab` or `forgejo`                                          |
| `WEBHOOK_SECRET`       | The webhook's secret, or GitLab's signing token                          |
| `WEBHOOK_REPOSITORIES` | The repositories you watch, comma-separated, such as `acme/app`          |
| `WEBHOOK_BRANCH`       | The branch whose failures are posted; `main` when unset                  |
| `CHAT_WEBHOOK_URL`     | The chat's incoming webhook, which carries its own token: keep it secret |

The host is read by a [`Reader`](/docs/libraries/server/environment#api-Reader) of your own into the [`WebhookKind`](/docs/libraries/forge#api-WebhookKind) that step 3 hands the reader. The route's [`Handler`](/docs/libraries/server#api-Handler) is written in steps 2 to 6:

```ts
// service.ts
import type { WebhookKind } from '@hyperfrontend/forge'
import { readWebhook, webhookTypeOf } from '@hyperfrontend/forge/any-host'
import { logger } from '@hyperfrontend/logging'
import { defineService, health, httpError, jsonResponse, route, router, startService } from '@hyperfrontend/server'
import type { Handler, ServiceResponse } from '@hyperfrontend/server'
import { asList, asPort, asSecret, asText, asUrl, defineEnvironment, optional, required } from '@hyperfrontend/server/environment'
import type { Reader } from '@hyperfrontend/server/environment'
import { memoryKeyValueStore, rateLimit } from '@hyperfrontend/server/store'

// The hosts whose finished runs this receiver takes.
const HOSTS: readonly string[] = ['github', 'gitlab', 'forgejo']

// Reads WEBHOOK_HOST: the host whose deliveries this receiver takes.
const asHost: Reader<WebhookKind> = {
  expected: 'github, gitlab or forgejo',
  secret: false,
  read: (raw) => (HOSTS.includes(raw) ? (raw as WebhookKind) : undefined),
}

export const service = defineService({
  environment: defineEnvironment({
    http: { PORT: optional(asPort(), 8080) },
    webhook: {
      WEBHOOK_HOST: required(asHost),
      WEBHOOK_SECRET: required(asSecret()),
      WEBHOOK_REPOSITORIES: required(asList(asText())),
      WEBHOOK_BRANCH: optional(asText(), 'main'),
    },
    chat: { CHAT_WEBHOOK_URL: required(asUrl()) },
  }),
  start(values, context) {
    const kind = values.webhook.WEBHOOK_HOST
    const secret = values.webhook.WEBHOOK_SECRET.reveal()
    const branch = values.webhook.WEBHOOK_BRANCH
    const chatUrl = values.chat.CHAT_WEBHOOK_URL

    const handle: Handler = async (request, context) => {
      // steps 2 to 6 fill this in
    }

    const receive = route('POST', '/hooks', handle, { timeoutMs: 5_000 })

    return startService(
      {
        port: values.http.PORT,
        steps: [health(), router({ receive })],
      },
      { report: context.report }
    )
  },
})
```

## 2. Read the body under a limit

Answer an event you do not act on with 204 before reading its body. [`webhookTypeOf`](/docs/libraries/forge/any-host#api-webhookTypeOf) tells what a delivery is about from the header its host names events in, `run` for a run of a pipeline; nothing signs that header, so it only lets you decline early. Then read the rest with [`request.body.bytes`](/docs/libraries/server#api-RequestBody) and a limit a little above the largest event you take. A body past the limit is refused with 413 while it arrives, so it never fills memory:

```ts
// The most a delivery may weigh: well above a finished run's event.
const MAX_DELIVERY_BYTES = 262_144

// The answer to a delivery that changes nothing.
const NOTHING: ServiceResponse = { status: 204, headers: {}, body: null }
```

```ts
if (webhookTypeOf(kind, request.headers) !== 'run') return NOTHING
const body = await request.body.bytes(MAX_DELIVERY_BYTES)
```

Subscribe the webhook to that one event as well, so the host never sends the others.

## 3. Verify it, then read it

[`readWebhook`](/docs/libraries/forge/any-host#api-readWebhook) checks the delivery by the scheme of the host you name and, only once the signature holds, reads it into the same [`WebhookEvent`](/docs/libraries/forge#api-WebhookEvent) on every host. Hand it the bytes exactly as they arrived:

```ts
const reading = await readWebhook(kind, request.headers, body, secret)
const { event, problem, member } = reading
if (problem === 'signature') throw httpError(401, 'signature-invalid')
if (event === null) return jsonResponse(422, { problem: member ?? problem })
if (event.type !== 'run') return NOTHING
```

It checks the members it reads, and nothing else, so a payload the host extends later still passes. A body that breaks them is refused with the [`member`](/docs/libraries/forge#api-WebhookRefused-prop-member) that failed, as a JSON Pointer and never its value. The header only chooses which shape is checked, and the body must agree with it, so a body resent under another event's header is refused too. A service that only ever takes one host can call that host's own reader instead, such as [`readGitlabWebhook`](/docs/libraries/forge/gitlab#api-readGitlabWebhook).

Then add the webhook on the host, at your service's public `https` address followed by `/hooks`:

| Host    | Event                        | Secret                                   | Content type                         |
| ------- | ---------------------------- | ---------------------------------------- | ------------------------------------ |
| GitHub  | Workflow runs                | The webhook's secret                     | `application/json`, which you choose |
| GitLab  | Pipeline events              | A signing token, whole, `whsec_` and all | JSON always                          |
| Forgejo | Workflow run events, Failure | The webhook's secret                     | `application/json`, the default      |

**On GitLab, use the signing token** (GitLab 19.0 and later). It signs the body together with the delivery's id and time, and the time must be within 300 seconds of your clock, so keep the clock synchronised. GitLab's older secret token is sent as plain text in `X-Gitlab-Token` and **does not cover the body**: whoever sees one delivery can send any body with it, and `readWebhook` reads that body as it reads a signed one. If your webhook still has one, move without a gap: add a signing token beside it, give your service the `whsec_` value, then remove the secret token. Never let one service accept either.

## 4. Refuse a repository you do not watch

A [`WebhookRunEvent`](/docs/libraries/forge#api-WebhookRunEvent) reads the same on every host: the repository by its [`path`](/docs/libraries/forge#api-WebhookRepository-prop-path) on the host, such as `acme/app`, and the [`run`](/docs/libraries/forge#api-WebhookRun) by how it ended, the branch it ran for, its name and its page. Refuse a repository you do not watch before anything is counted against it:

```ts
const { delivery: key, repository, run } = event
const count = perRepository.get(repository.path)
if (count === undefined) throw httpError(403, 'repository-unwatched')
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/run-state/src/host/github/events.ts#L85-L94)

`perRepository` is the next step's.

## 5. Count it, and drop a redelivery

Count deliveries per repository with a [`rateLimit`](/docs/libraries/server/store#api-rateLimit), one for each repository you watch, and charge it only now that the signature holds and the repository is known. Counted any earlier, a stranger's requests would spend your repository's allowance; counted by address, every delivery would share the host's few addresses. Keep the counts and the delivery keys in two [`memoryKeyValueStore`](/docs/libraries/server/store#api-memoryKeyValueStore) instances, so neither can fill the other:

```ts
const seen = memoryKeyValueStore()
const counts = memoryKeyValueStore()
const perRepository = new Map(
  values.webhook.WEBHOOK_REPOSITORIES.map((repository) => [
    repository,
    rateLimit({
      name: 'deliveries',
      store: counts,
      limit: 60,
      perMs: 60_000,
      subject: () => ({ tenant: TENANT, key: repository }),
    }),
  ])
)
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/run-state/src/host/github/events.ts#L195-L199)

The host sends a delivery again when someone presses its redeliver, replay or resend button. A redelivery passes every check above, so act on a key only the first time you see it. The event's [`delivery`](/docs/libraries/forge#api-WebhookEventBase-prop-delivery) is that key, the same on every redelivery: on GitLab the delivery's `webhook-id`, and on GitHub and Forgejo the SHA-256 of the body, since GitHub's delivery id is outside its signature and Forgejo's changes on a replay.

[`compareAndSet`](/docs/libraries/server/store#api-KeyValueStore) with `null` as the expected value claims the key in one step, so of two copies arriving together only one goes on, and [`ttlMs`](/docs/libraries/server/store#api-KeyValueWriteOptions-prop-ttlMs) forgets it once nobody can redeliver it any more. Keep a GitLab key for at least ten minutes, twice the signing token's window:

```ts
// How long a key is kept: GitHub allows a redelivery for three days.
const REMEMBER_MS = 3 * 24 * 60 * 60 * 1000

// Keeps this receiver's entries apart from anything else in the stores.
const TENANT = 'webhooks'

// What a claimed key holds, and for how long.
const CLAIM = new Uint8Array([1])
const KEPT = { ttlMs: REMEMBER_MS }
```

Run the rest of the handler inside the count:

```ts
return count(request, context, async () => {
  if (run.outcome !== 'failure') return NOTHING
  if (run.refName !== branch) return NOTHING
  const first = await seen.compareAndSet(TENANT, key, null, CLAIM, KEPT)
  if (!first) {
    context.annotate('delivery', 'repeated')
    return NOTHING
  }
  // step 6 goes here
})
```

A run's [`outcome`](/docs/libraries/forge#api-WebhookRun-prop-outcome) is `null` until it ends, and `failure` for every ending other than `success`, `cancelled` and `skipped`, a run that timed out included.

A memory store starts empty after a restart; the key-value store of [`openSqliteStores`](/docs/libraries/server/store/sqlite#api-openSqliteStores) keeps the keys across one.

## 6. Act

Post the message, and pass the request's [`signal`](/docs/libraries/server#api-BaseContext-prop-signal) so the post stops when the request does. If the chat does not take it, forget the key and answer 502: the host records the failure, and a redelivery posts the message then.

The chat's address is a secret, and an error's message can quote it, so log a failure through a [`channel`](/docs/libraries/logging#api-Logger-prop-channel) of the [`logger`](/docs/libraries/logging#api-logger) with no more than a status or an error's name:

```ts
const chat = logger.channel('chat')

// Posts to the chat's incoming webhook; answers whether the chat took it.
async function post(url: string, text: string, signal: AbortSignal) {
  try {
    const answer = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal,
    })
    if (answer.ok) return true
    chat.error('the chat webhook answered', answer.status)
  } catch (error) {
    // the name only: a message can quote the address, which is a secret
    chat.error('the chat webhook could not be reached:', (error as Error).name)
  }
  return false
}
```

```ts
const where = `${run.refName} in ${repository.path}`
const link = run.url === null ? '' : `: ${run.url}`
const text = `${run.name ?? 'The pipeline'} failed on ${where}${link}`
if (!(await post(chatUrl, text, context.signal))) {
  await seen.delete(TENANT, key)
  throw httpError(502, 'chat-unavailable')
}
context.annotate('delivery', 'posted')
return { status: 202, headers: {}, body: null }
```

A GitLab pipeline has a [`name`](/docs/libraries/forge#api-WebhookRun-prop-name) only where its configuration gives it one.

## 7. Shut down cleanly

The route's [`timeoutMs`](/docs/libraries/server#api-RouteOptions-prop-timeoutMs) gives each delivery a deadline. Give the service a [`graceMs`](/docs/libraries/server#api-ServiceOptions-prop-graceMs) longer than it, so that a delivery in flight when the service is told to stop always finishes. Run the definition with [`runService`](/docs/libraries/server#api-runService), which on a terminate signal stops taking requests, waits for those in flight, and exits with code 0:

```ts
// main.ts
import { runService } from '@hyperfrontend/server'
import { service } from './service.js'

void runService(service)
```

This is the whole definition, `graceMs` included:

```ts
// service.ts
import type { WebhookKind } from '@hyperfrontend/forge'
import { readWebhook, webhookTypeOf } from '@hyperfrontend/forge/any-host'
import { logger } from '@hyperfrontend/logging'
import { defineService, health, httpError, jsonResponse, route, router, startService } from '@hyperfrontend/server'
import type { Handler, ServiceResponse } from '@hyperfrontend/server'
import { asList, asPort, asSecret, asText, asUrl, defineEnvironment, optional, required } from '@hyperfrontend/server/environment'
import type { Reader } from '@hyperfrontend/server/environment'
import { memoryKeyValueStore, rateLimit } from '@hyperfrontend/server/store'

// The hosts whose finished runs this receiver takes.
const HOSTS: readonly string[] = ['github', 'gitlab', 'forgejo']

// Reads WEBHOOK_HOST: the host whose deliveries this receiver takes.
const asHost: Reader<WebhookKind> = {
  expected: 'github, gitlab or forgejo',
  secret: false,
  read: (raw) => (HOSTS.includes(raw) ? (raw as WebhookKind) : undefined),
}

// The most a delivery may weigh: well above a finished run's event.
const MAX_DELIVERY_BYTES = 262_144

// How long a key is kept: GitHub allows a redelivery for three days.
const REMEMBER_MS = 3 * 24 * 60 * 60 * 1000

// Keeps this receiver's entries apart from anything else in the stores.
const TENANT = 'webhooks'

// What a claimed key holds, and for how long.
const CLAIM = new Uint8Array([1])
const KEPT = { ttlMs: REMEMBER_MS }

// The answer to a delivery that changes nothing.
const NOTHING: ServiceResponse = { status: 204, headers: {}, body: null }

const chat = logger.channel('chat')

// Posts to the chat's incoming webhook; answers whether the chat took it.
async function post(url: string, text: string, signal: AbortSignal) {
  try {
    const answer = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal,
    })
    if (answer.ok) return true
    chat.error('the chat webhook answered', answer.status)
  } catch (error) {
    // the name only: a message can quote the address, which is a secret
    chat.error('the chat webhook could not be reached:', (error as Error).name)
  }
  return false
}

export const service = defineService({
  environment: defineEnvironment({
    http: { PORT: optional(asPort(), 8080) },
    webhook: {
      WEBHOOK_HOST: required(asHost),
      WEBHOOK_SECRET: required(asSecret()),
      WEBHOOK_REPOSITORIES: required(asList(asText())),
      WEBHOOK_BRANCH: optional(asText(), 'main'),
    },
    chat: { CHAT_WEBHOOK_URL: required(asUrl()) },
  }),
  start(values, context) {
    const kind = values.webhook.WEBHOOK_HOST
    const secret = values.webhook.WEBHOOK_SECRET.reveal()
    const branch = values.webhook.WEBHOOK_BRANCH
    const chatUrl = values.chat.CHAT_WEBHOOK_URL
    const seen = memoryKeyValueStore()
    const counts = memoryKeyValueStore()
    const perRepository = new Map(
      values.webhook.WEBHOOK_REPOSITORIES.map((repository) => [
        repository,
        rateLimit({
          name: 'deliveries',
          store: counts,
          limit: 60,
          perMs: 60_000,
          subject: () => ({ tenant: TENANT, key: repository }),
        }),
      ])
    )

    const handle: Handler = async (request, context) => {
      // 2. Read the body under a limit, and only for the event you act on.
      if (webhookTypeOf(kind, request.headers) !== 'run') return NOTHING
      const body = await request.body.bytes(MAX_DELIVERY_BYTES)

      // 3. Verify it, then read it.
      const reading = await readWebhook(kind, request.headers, body, secret)
      const { event, problem, member } = reading
      if (problem === 'signature') throw httpError(401, 'signature-invalid')
      if (event === null) return jsonResponse(422, { problem: member ?? problem })
      if (event.type !== 'run') return NOTHING

      // 4. Refuse a repository you do not watch.
      const { delivery: key, repository, run } = event
      const count = perRepository.get(repository.path)
      if (count === undefined) throw httpError(403, 'repository-unwatched')

      // 5. Count it against its repository, and drop a redelivery.
      return count(request, context, async () => {
        if (run.outcome !== 'failure') return NOTHING
        if (run.refName !== branch) return NOTHING
        const first = await seen.compareAndSet(TENANT, key, null, CLAIM, KEPT)
        if (!first) {
          context.annotate('delivery', 'repeated')
          return NOTHING
        }

        // 6. Act; on a failure forget the key, so a redelivery tries again.
        const where = `${run.refName} in ${repository.path}`
        const link = run.url === null ? '' : `: ${run.url}`
        const text = `${run.name ?? 'The pipeline'} failed on ${where}${link}`
        if (!(await post(chatUrl, text, context.signal))) {
          await seen.delete(TENANT, key)
          throw httpError(502, 'chat-unavailable')
        }
        context.annotate('delivery', 'posted')
        return { status: 202, headers: {}, body: null }
      })
    }

    const receive = route('POST', '/hooks', handle, { timeoutMs: 5_000 })

    // 7. Shut down cleanly: on SIGTERM, a delivery in flight finishes.
    return startService(
      {
        port: values.http.PORT,
        graceMs: 10_000,
        steps: [health(), router({ receive })],
      },
      { report: context.report }
    )
  },
})
```

Compile both files and start the main with `node` itself, since a package script does not pass the terminate signal on.

## Check it worked

Start the service with your variables, behind the `https` address the webhook points at, and make CI fail on the watched branch. The message reaches your chat, and the log shows the delivery:

```text
started port=8080
request method=POST route=receive status=202 outcome=sent ms=48 delivery=posted
```

Press the host's redeliver or replay button for that delivery. Nothing is posted, and the log says why:

```text
request method=POST route=receive status=204 outcome=sent ms=3 delivery=repeated
```

From a second terminal, send a forged delivery and an oversized one. Set `EVENT` to the header of a run event on your host: `x-github-event: workflow_run`, `x-gitlab-event: Pipeline Hook` or `x-forgejo-event-type: workflow_run_failure`:

```bash
EVENT='x-forgejo-event-type: workflow_run_failure'
JSON='content-type: application/json'
curl -s -o /dev/null -w '%{http_code}\n' \
  -H "$EVENT" -H "$JSON" -d '{"run":{}}' localhost:8080/hooks
head -c 300000 /dev/zero | curl -s -o /dev/null -w '%{http_code}\n' \
  -H "$EVENT" -H "$JSON" --data-binary @- localhost:8080/hooks
```

```text
401
413
```

Last, send the service a terminate signal while a delivery is being posted. It finishes that delivery, then stops, and exits with code 0:

```text
stopping cause=signal signal=SIGTERM
request method=POST route=receive status=202 outcome=sent ms=3013 delivery=posted
stopped
```

To keep these stops and exit codes in your specs, run the definition over a fake process, as in [testing a service from start to exit code](/docs/guides/test-a-service-from-start-to-exit-code-without-a-process).
