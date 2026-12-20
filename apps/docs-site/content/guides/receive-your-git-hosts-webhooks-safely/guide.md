# How to receive your Git host's webhooks safely

You will build a small service that turns your Git host's webhooks into something useful: a message in your team's chat when CI fails on `main`, posted once per failure. It refuses a delivery the host did not sign, a body too large to hold, a repository you do not watch and a flood, and it finishes the delivery in hand before it stops. The same service takes GitHub, GitLab or Forgejo, chosen by one variable.

A webhook receiver is a public address that anyone can post to, and the host may send the same delivery more than once. Without these checks, a forged request posts what its sender wrote, a large one fills memory, and a redelivery posts the same failure twice.

The examples come from a receiver for the event each host sends when a CI run finishes, posting to a chat's incoming webhook that takes `{ "text": "..." }`, as Slack's and Mattermost's do. Swap the event and the action for your own as you go.

## 1. Start a service that listens

Install the packages: [`@hyperfrontend/forge`](/docs/libraries/forge/any-host) verifies the deliveries, [`@hyperfrontend/server`](/docs/libraries/server) runs the service, [`@hyperfrontend/json-utils`](/docs/libraries/utils/json) checks the payloads and [`@hyperfrontend/logging`](/docs/libraries/logging) reports a failed post:

```bash
npm install @hyperfrontend/forge @hyperfrontend/server \
  @hyperfrontend/json-utils @hyperfrontend/logging
```

Define the service with [`defineService`](/docs/libraries/server#api-defineService). Its environment is declared with [`defineEnvironment`](/docs/libraries/server/environment#api-defineEnvironment), so a deployment missing a variable stops before it listens, and the secret is read with [`asSecret`](/docs/libraries/server/environment#api-asSecret), which never prints:

| Variable               | Holds                                                                    |
| ---------------------- | ------------------------------------------------------------------------ |
| `WEBHOOK_HOST`         | `github`, `gitlab` or `forgejo`                                          |
| `WEBHOOK_SECRET`       | The webhook's secret, or GitLab's signing token                          |
| `WEBHOOK_REPOSITORIES` | The repositories you watch, comma-separated, such as `acme/app`          |
| `WEBHOOK_BRANCH`       | The branch whose failures are posted; `main` when unset                  |
| `CHAT_WEBHOOK_URL`     | The chat's incoming webhook, which carries its own token: keep it secret |

The host is read by a [`Reader`](/docs/libraries/server/environment#api-Reader) of your own, which names the hosts that `hosts.ts` describes in step 4. The route's [`Handler`](/docs/libraries/server#api-Handler) is written in steps 2 to 6:

```ts
// service.ts
import { verifyWebhook } from '@hyperfrontend/forge/any-host'
import { logger } from '@hyperfrontend/logging'
import { defineService, health, httpError, jsonResponse, route, router, startService } from '@hyperfrontend/server'
import type { Handler, ServiceResponse } from '@hyperfrontend/server'
import { asList, asPort, asSecret, asText, asUrl, defineEnvironment, optional, required } from '@hyperfrontend/server/environment'
import type { Reader } from '@hyperfrontend/server/environment'
import { memoryKeyValueStore, rateLimit } from '@hyperfrontend/server/store'
import { HOSTS } from './hosts.js'

type HostKind = keyof typeof HOSTS

// Reads WEBHOOK_HOST: the host whose deliveries this receiver takes.
const asHost: Reader<HostKind> = {
  expected: 'github, gitlab or forgejo',
  secret: false,
  read: (raw) => (Object.hasOwn(HOSTS, raw) ? (raw as HostKind) : undefined),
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
    const host = HOSTS[kind]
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

Answer an event you do not act on with 204 before reading its body, then read the rest with [`request.body.bytes`](/docs/libraries/server#api-RequestBody) and a limit a little above the largest event you take. A body past the limit is refused with 413 while it arrives, so it never fills memory:

```ts
// The most a delivery may weigh: well above a finished run's event.
const MAX_DELIVERY_BYTES = 262_144

// The answer to a delivery that changes nothing.
const NOTHING: ServiceResponse = { status: 204, headers: {}, body: null }
```

```ts
if (request.headers[host.eventHeader] !== host.event) return NOTHING
const body = await request.body.bytes(MAX_DELIVERY_BYTES)
```

Subscribe the webhook to that one event as well, so the host never sends the others.

## 3. Verify it before anything reads it

[`verifyWebhook`](/docs/libraries/forge/any-host#api-verifyWebhook) checks the delivery by the scheme of the host you name. Hand it the bytes exactly as they arrived, and parse nothing until it answers `true`:

```ts
if (!(await verifyWebhook(kind, request.headers, body, secret))) {
  throw httpError(401, 'signature-invalid')
}
```

A service that only ever takes one host can call that host's own verifier instead, such as [`verifyGitlabWebhook`](/docs/libraries/forge/gitlab#api-verifyGitlabWebhook).

Then add the webhook on the host, at your service's public `https` address followed by `/hooks`:

| Host    | Event                        | Secret                                   | Content type                         |
| ------- | ---------------------------- | ---------------------------------------- | ------------------------------------ |
| GitHub  | Workflow runs                | The webhook's secret                     | `application/json`, which you choose |
| GitLab  | Pipeline events              | A signing token, whole, `whsec_` and all | JSON always                          |
| Forgejo | Workflow run events, Failure | The webhook's secret                     | `application/json`, the default      |

**On GitLab, use the signing token** (GitLab 19.0 and later). It signs the body together with the delivery's id and time, and the time must be within 300 seconds of your clock, so keep the clock synchronised. GitLab's older secret token is sent as plain text in `X-Gitlab-Token` and **does not cover the body**: whoever sees one delivery can send any body with it. If your webhook still has one, move without a gap: add a signing token beside it, give your service the `whsec_` value, then remove the secret token. Never let one service accept either.

## 4. Validate what you use

Check every member you read, and nothing else, so a payload the host extends later still passes. [`createValidator`](/docs/libraries/utils/json#api-createValidator) builds a check from a [`Schema`](/docs/libraries/utils/json#api-Schema) once. Keep what is particular to each host in one table, `hosts.ts`: the header and event of step 2, the key of step 5, and the payload's members:

```ts
// hosts.ts
import { createHash } from 'node:crypto'
import type { IncomingHttpHeaders } from 'node:http'
import { createValidator } from '@hyperfrontend/json-utils'
import type { Schema } from '@hyperfrontend/json-utils'

/** A finished CI run, in the same words for every host. */
export interface CiRun {
  readonly repository: string
  readonly failed: boolean
  readonly branch: string | null
  readonly name: string
  readonly url: string
}

/** A payload read: the first member that breaks the schema, or the run. */
export type Reading = { readonly problem: string } | { readonly run: CiRun }

/** Where a host puts what the receiver reads. */
export interface HostEvents {
  /** The header that names the event. */
  readonly eventHeader: string
  /** The event a finished CI run is delivered as. */
  readonly event: string
  /** What names the delivery on every redelivery, if the request has it. */
  delivery(headers: IncomingHttpHeaders, body: Uint8Array): string | undefined
  /** Checks the members the receiver uses, then reads them. */
  read(payload: unknown): Reading
}

const text: Schema = { type: 'string', minLength: 1 }
const textOrNull: Schema = { type: ['string', 'null'] }

// An object with these members, of these shapes; others are left alone.
function shape(members: Record<string, Schema>): Schema {
  return { type: 'object', properties: members, required: Object.keys(members) }
}

// One header's value, where it has exactly one.
function single(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined
}

// The SHA-256 of a body, in URL-safe base64.
function digestOf(body: Uint8Array): string {
  return createHash('sha256').update(body).digest('base64url')
}

type RunOf<Payload> = (payload: Payload) => CiRun

// Reads a payload only once it holds to the schema.
function reader<Payload>(schema: Schema, runOf: RunOf<Payload>) {
  const check = createValidator(schema)
  return (payload: unknown): Reading => {
    const { valid, errors } = check(payload)
    if (!valid) return { problem: errors[0]?.path ?? '/' }
    return { run: runOf(payload as Payload) }
  }
}

interface GithubWorkflowRun {
  action: string
  repository: { full_name: string }
  workflow_run: {
    conclusion: string | null
    head_branch: string | null
    name: string
    html_url: string
  }
}

interface GitlabPipeline {
  project: { path_with_namespace: string }
  object_attributes: {
    status: string
    ref: string
    tag: boolean
    url: string
  }
}

interface ForgejoWorkflowRun {
  run: {
    status: string
    prettyref: string
    workflow_id: string
    html_url: string
    repository: { full_name: string }
  }
}

export const HOSTS = {
  github: {
    eventHeader: 'x-github-event',
    event: 'workflow_run',
    // the delivery id is outside the signature: key on the body
    delivery: (_headers, body) => digestOf(body),
    read: reader(
      shape({
        action: text,
        repository: shape({ full_name: text }),
        workflow_run: shape({
          conclusion: textOrNull,
          head_branch: textOrNull,
          name: text,
          html_url: text,
        }),
      }),
      ({ action, repository, workflow_run: run }: GithubWorkflowRun) => ({
        repository: repository.full_name,
        failed: action === 'completed' && run.conclusion === 'failure',
        branch: run.head_branch,
        name: run.name,
        url: run.html_url,
      })
    ),
  },
  gitlab: {
    eventHeader: 'x-gitlab-event',
    event: 'Pipeline Hook',
    // the same on every retry, and signed with the body under a signing token
    delivery: (headers) => single(headers['webhook-id']),
    read: reader(
      shape({
        project: shape({ path_with_namespace: text }),
        object_attributes: shape({
          status: text,
          ref: text,
          tag: { type: 'boolean' },
          url: text,
        }),
      }),
      ({ project, object_attributes: pipeline }: GitlabPipeline) => ({
        repository: project.path_with_namespace,
        failed: pipeline.status === 'failed',
        branch: pipeline.tag ? null : pipeline.ref,
        name: 'pipeline',
        url: pipeline.url,
      })
    ),
  },
  forgejo: {
    eventHeader: 'x-forgejo-event',
    event: 'workflow_run_failure',
    // Replay resends the body under a new X-Forgejo-Delivery: key on the body
    delivery: (_headers, body) => digestOf(body),
    read: reader(
      shape({
        run: shape({
          status: text,
          prettyref: text,
          workflow_id: text,
          html_url: text,
          repository: shape({ full_name: text }),
        }),
      }),
      ({ run }: ForgejoWorkflowRun) => ({
        repository: run.repository.full_name,
        failed: run.status === 'failure',
        branch: run.prettyref,
        name: run.workflow_id,
        url: run.html_url,
      })
    ),
  },
} satisfies Record<string, HostEvents>
```

In the handler, check the delivery's key, read the payload with [`request.body.json`](/docs/libraries/server#api-RequestBody), which reads the same bytes again, and refuse a repository you do not watch before anything is counted against it:

```ts
// A delivery's key: a UUID, GitLab's webhook-id, or a body's digest.
const DELIVERY_ID = /^[A-Za-z0-9_-]{1,255}$/
```

```ts
const key = host.delivery(request.headers, body)
if (key === undefined || !DELIVERY_ID.test(key)) {
  throw httpError(400, 'delivery-invalid')
}
const reading = host.read(await request.body.json(MAX_DELIVERY_BYTES))
if ('problem' in reading) {
  return jsonResponse(422, { problem: reading.problem })
}
const { run } = reading
const count = perRepository.get(run.repository)
if (count === undefined) throw httpError(403, 'repository-unwatched')
```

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

The host sends a delivery again when someone presses its redeliver, replay or resend button. A redelivery passes every check above, so act on a key only the first time you see it. Each host names a delivery in its own way, which `hosts.ts` already reads:

| Host    | Key                     | Why                                                                     |
| ------- | ----------------------- | ----------------------------------------------------------------------- |
| GitHub  | The SHA-256 of the body | `X-GitHub-Delivery` is outside the signature, so anyone may change it   |
| GitLab  | `webhook-id`            | The same on every retry, and signed with the body under a signing token |
| Forgejo | The SHA-256 of the body | Replay sends the same body under a new `X-Forgejo-Delivery`             |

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
  if (!run.failed || run.branch !== branch) return NOTHING
  const first = await seen.compareAndSet(TENANT, key, null, CLAIM, KEPT)
  if (!first) {
    context.annotate('delivery', 'repeated')
    return NOTHING
  }
  // step 6 goes here
})
```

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
const where = `${run.branch} in ${run.repository}`
const text = `${run.name} failed on ${where}: ${run.url}`
if (!(await post(chatUrl, text, context.signal))) {
  await seen.delete(TENANT, key)
  throw httpError(502, 'chat-unavailable')
}
context.annotate('delivery', 'posted')
return { status: 202, headers: {}, body: null }
```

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
import { verifyWebhook } from '@hyperfrontend/forge/any-host'
import { logger } from '@hyperfrontend/logging'
import { defineService, health, httpError, jsonResponse, route, router, startService } from '@hyperfrontend/server'
import type { Handler, ServiceResponse } from '@hyperfrontend/server'
import { asList, asPort, asSecret, asText, asUrl, defineEnvironment, optional, required } from '@hyperfrontend/server/environment'
import type { Reader } from '@hyperfrontend/server/environment'
import { memoryKeyValueStore, rateLimit } from '@hyperfrontend/server/store'
import { HOSTS } from './hosts.js'

type HostKind = keyof typeof HOSTS

// Reads WEBHOOK_HOST: the host whose deliveries this receiver takes.
const asHost: Reader<HostKind> = {
  expected: 'github, gitlab or forgejo',
  secret: false,
  read: (raw) => (Object.hasOwn(HOSTS, raw) ? (raw as HostKind) : undefined),
}

// The most a delivery may weigh: well above a finished run's event.
const MAX_DELIVERY_BYTES = 262_144

// How long a key is kept: GitHub allows a redelivery for three days.
const REMEMBER_MS = 3 * 24 * 60 * 60 * 1000

// A delivery's key: a UUID, GitLab's webhook-id, or a body's digest.
const DELIVERY_ID = /^[A-Za-z0-9_-]{1,255}$/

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
    const host = HOSTS[kind]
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
      if (request.headers[host.eventHeader] !== host.event) return NOTHING
      const body = await request.body.bytes(MAX_DELIVERY_BYTES)

      // 3. Verify it before anything reads it.
      if (!(await verifyWebhook(kind, request.headers, body, secret))) {
        throw httpError(401, 'signature-invalid')
      }

      // 4. Validate what you use.
      const key = host.delivery(request.headers, body)
      if (key === undefined || !DELIVERY_ID.test(key)) {
        throw httpError(400, 'delivery-invalid')
      }
      const reading = host.read(await request.body.json(MAX_DELIVERY_BYTES))
      if ('problem' in reading) {
        return jsonResponse(422, { problem: reading.problem })
      }
      const { run } = reading
      const count = perRepository.get(run.repository)
      if (count === undefined) throw httpError(403, 'repository-unwatched')

      // 5. Count it against its repository, and drop a redelivery.
      return count(request, context, async () => {
        if (!run.failed || run.branch !== branch) return NOTHING
        const first = await seen.compareAndSet(TENANT, key, null, CLAIM, KEPT)
        if (!first) {
          context.annotate('delivery', 'repeated')
          return NOTHING
        }

        // 6. Act; on a failure forget the key, so a redelivery tries again.
        const where = `${run.branch} in ${run.repository}`
        const text = `${run.name} failed on ${where}: ${run.url}`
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

From a second terminal, send a forged delivery and an oversized one. Set `EVENT` to your host's header and event from `hosts.ts`, such as `x-github-event: workflow_run`:

```bash
EVENT='x-forgejo-event: workflow_run_failure'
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
