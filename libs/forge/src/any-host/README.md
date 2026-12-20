# any-host

Every host at once, for a consumer's composition root.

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
