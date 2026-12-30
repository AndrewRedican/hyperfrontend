# forge

Check the push event a Forge instance's webhook delivers, by its shape and its signature, from a program outside the instance.

The delivery contract below is complete, so a receiver in any language verifies a delivery with its own standard library. [`checkPushEvent`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-checkPushEvent) and [`verifyPushSignature`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-verifyPushSignature) are its reference in JavaScript. The entry runs on Node.js only, since the signature check uses `node:crypto`.

## Usage

```typescript
import { createServer } from 'node:http'
import { checkPushEvent, verifyPushSignature } from '@hyperfrontend/forge/forge'

createServer((request, response) => {
  const chunks: Buffer[] = []
  request.on('data', (chunk: Buffer) => chunks.push(chunk))
  request.on('end', () => {
    const body = Buffer.concat(chunks)
    const header = request.headers['x-forge-signature-256']
    const secret = process.env.HOOK_SECRET ?? ''
    if (typeof header !== 'string' || !verifyPushSignature(body, header, secret)) {
      response.writeHead(401).end()
      return
    }
    const event = checkPushEvent(JSON.parse(body.toString('utf8')))
    if (event === null) {
      response.writeHead(400).end()
      return
    }
    // de-duplicate by event.delivery, then act on event.ref and event.after
    response.writeHead(204).end()
  })
}).listen(8080)
```

## The delivery

An instance sends one delivery per changed branch or tag, for the first 100 changes of a push. A repository of more than 10,000 refs sends none, so a receiver that must see every change also reads the refs now and then.

A delivery is:

- A POST request to the hook's URL. The body is the event's JSON text, UTF-8, at most 8,192 bytes, written once and sent unchanged on every attempt.
- `Content-Type: application/json`.
- `User-Agent: forge-webhooks/1`, naming the software and its contract, never the instance's operator.
- `X-Forge-Event`, the body's [`event`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-PushEvent-prop-event): `"push"` or `"tag"`.
- `X-Forge-Delivery`, the body's [`delivery`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-PushEvent-prop-delivery).
- `X-Forge-Signature-256`: one or more values `sha256=<64 lower-case hexadecimal digits>`, separated by a comma and a space.

A 2xx answer completes the delivery. Any other answer, a redirect included, a timeout of 10 seconds and a network failure are retried, eight attempts over about an hour, after which the instance gives the delivery up. Delivery is at least once: a delivery whose answer was lost is sent again, so a receiver de-duplicates.

## The event

```json
{
  "schema": 1,
  "event": "push",
  "delivery": "3b241101-e2bb-4255-8caf-4136c566a962",
  "repository": { "id": "9f1c2a7be0d34c6f8a5e1b2c3d4e5f60", "path": "acme/widgets", "url": "https://git.acme.example/acme/widgets" },
  "ref": "refs/heads/main",
  "before": "1de61db98e4fb143d671656221295fc1a281fde0",
  "after": "eeb29a493ff6b725b0a798a4f1192ebffc273a62",
  "pusher": { "kind": "person", "profile": "4c0d9e5f6a7b8c9d0e1f2a3b4c5d6e7f", "name": "Owner Name" },
  "at": 1765062000000
}
```

| Member                                                                                                  | Holds                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`schema`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-PushEvent-prop-schema)         | Always 1                                                                                                                                                                                                             |
| [`event`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-PushEvent-prop-event)           | `"push"` for a branch, under `refs/heads/`; `"tag"` for a tag, under `refs/tags/`                                                                                                                                    |
| [`delivery`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-PushEvent-prop-delivery)     | A version 4 UUID, the same on every attempt                                                                                                                                                                          |
| [`repository`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-PushEvent-prop-repository) | Its immutable id (32 lower-case hexadecimal characters; a path can be reused after a deletion, an id never is), its path `<namespace>/<name>`, and the address of its page                                           |
| [`ref`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-PushEvent-prop-ref)               | The ref's full name                                                                                                                                                                                                  |
| [`before`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-PushEvent-prop-before)         | The object id before the change, 40 or 64 lower-case hexadecimal characters as the repository's hash is; all zeros when the ref was created                                                                          |
| [`after`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-PushEvent-prop-after)           | The object id after the change, of the same length; all zeros when the ref was deleted                                                                                                                               |
| [`pusher`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-PushEvent-prop-pusher)         | `{ "kind": "person", "profile", "name" }` (a profile id and a display name, which may be null), `{ "kind": "mirror", "name": "pull" }` for the pull mirror, or `{ "kind": "unknown" }` for a change found afterwards |
| [`at`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-PushEvent-prop-at)                 | When the instance recorded the change, in milliseconds since the epoch                                                                                                                                               |

A person is named by profile id and display name only: no issuer, subject or email leaves the instance.

## Verifying a delivery

Each value of `X-Forge-Signature-256` is `sha256=` and the HMAC-SHA256 of the exact body bytes, keyed by the UTF-8 bytes of a secret, in lower-case hexadecimal. With one value the header has the shape receivers of GitHub's webhooks already verify in `X-Hub-Signature-256`, with the same algorithm and encoding.

1. Verify the header against the raw body before parsing anything, comparing in constant time. Accept the delivery when any one value matches a secret you hold.
2. Parse the body and check its shape.
3. Refuse a [`delivery`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-PushEvent-prop-delivery) you have seen, and an [`at`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-PushEvent-prop-at) older than you keep deliveries for. The signature covers the body, which holds both, so this refuses a replay. The retries of one event span about an hour, so a window of a day loses nothing.

In shell, with the body saved as it arrived and the header in `$header`:

```bash
expected="sha256=$(openssl dgst -sha256 -hmac "$HOOK_SECRET" -r < body.json | cut -d' ' -f1)"
case ", $header, " in
  *", $expected, "*) echo valid ;;
  *) echo invalid ;;
esac
```

A shell comparison does not take constant time, so use it to check a delivery by hand, not in a receiver.

[`verifyForgeWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-verifyForgeWebhook) does the first step for a receiver: given the request's headers, it reads `X-Forge-Signature-256` itself, compares every value in constant time over Web Crypto and refuses an empty secret, and it runs wherever `crypto.subtle` exists. [`verifyPushSignature`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-verifyPushSignature) serves a caller on Node.js that has the header in hand.

### Rotating a secret

While a secret is being rotated, the instance signs with both the new and the previous one. Set the hook secret's previous variable to the old value and its variable to the new one, move the receiver to the new secret, then remove the previous variable. Neither side has to change at the same moment as the other.

### The schema never grows

No member is ever added to schema 1. [`checkPushEvent`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-checkPushEvent) refuses a member it does not know, so a new member is a new schema, which a receiver tells apart by [`schema`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-PushEvent-prop-schema) before it reads further.

## Reading a delivery

[`readForgeWebhook`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-readForgeWebhook) verifies a delivery over Web Crypto, then reads it into the [`WebhookEvent`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-WebhookEvent) every host shares, so one receiver takes Forge's webhooks beside GitHub's, GitLab's and Forgejo's.

- **A push and a tag are read as a ref event.** Forge sends no run events.
- **The whole body must pass [`checkPushEvent`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-checkPushEvent)**, and its [`event`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-PushEvent-prop-event) must equal `X-Forge-Event`. Forge is strict where the other hosts are loose, because its event is versioned.
- **The key is the body's [`delivery`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-PushEvent-prop-delivery)**, the same on every attempt and inside the signed body.
- **The reader does not check [`at`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-PushEvent-prop-at).** A receiver that refuses old deliveries reads it from the body itself.

## Capabilities Forge lacks

Forge has no change requests, runners, run state or release pages, and its change requests and runs live on the host it mirrors to. For each of those contracts the entry has a factory that answers [`absent`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-absent) with the reason, so a composition root that takes them from Forge says why instead of calling a stand-in.
