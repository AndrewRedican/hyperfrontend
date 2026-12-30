# shield

Keep hostile clients out of a service: refuse excluded addresses, catch requests only a scanner sends, and report clients that keep going past a rate limit.

Every exclusion carries stable reason codes with what was seen, and one policy decides how long it holds.

```ts
import { health, readiness, route, router, startService, jsonResponse } from '@hyperfrontend/server'
import { defineReasons, excludedClients, localShield, tripwire } from '@hyperfrontend/server/shield'

const shield = localShield({ service: 'hello', catalog: defineReasons() })
const hello = route('GET', '/hello', () => jsonResponse(200, { ok: true }))
const front = [health(), readiness(), excludedClients(shield)]

await startService({
  port: 8080,
  // the tripwire comes after the router, so it only sees paths no route knows
  steps: [...front, router({ hello }), tripwire(shield)],
})
// GET /wp-login.php answers 404 like any unknown path; from a public address, every later /hello answers a bare 403
```

## Usage

A service puts three steps in its pipeline:

- [`excludedClients`](https://www.hyperfrontend.dev/docs/libraries/server/shield/#api-excludedClients) first after the health and readiness probes. An excluded address gets a bare 403 before any other step spends work on it.
- [`reportRefusals`](https://www.hyperfrontend.dev/docs/libraries/server/shield/#api-reportRefusals) around each rate limit that counts clients by address, never one that counts a credential.
- [`tripwire`](https://www.hyperfrontend.dev/docs/libraries/server/shield/#api-tripwire) after the router. A router passes on only a path none of its routes knows, so a tripwire never fires on a real route. A path one of the [`KNOWN_SIGNATURES`](https://www.hyperfrontend.dev/docs/libraries/server/shield/#api-KNOWN_SIGNATURES) matches (WordPress, PHP, dotfiles, version-control metadata, development-server internals, administration consoles, backups, generic configuration files, scanner markers) is reported and answered with the same 404 as any unknown path. A request a browser marks `Sec-Fetch-Site: cross-site` or `same-site` gets the same 404 and is never reported, since a page of another origin can make every visitor's browser ask for a scanner path.

The steps share one [`Shield`](https://www.hyperfrontend.dev/docs/libraries/server/shield/#api-Shield). [`localShield`](https://www.hyperfrontend.dev/docs/libraries/server/shield/#api-localShield) keeps the exclusions in the process. [`connectShield`](https://www.hyperfrontend.dev/docs/libraries/server/shield/#api-connectShield) connects the service to a central shield, which holds one list for every service:

```ts
import { connectShield } from '@hyperfrontend/server/shield'

const shield = connectShield(
  { origin: 'http://shield.svc.internal:8080', key: process.env.SHIELD_KEY ?? '', service: 'hello' },
  { report: context.report }
)
```

The connection asks for the list every 30 seconds with its ETag and keeps the last list while the shield cannot be reached, so the shield being down never takes the service down. An offence that excludes by itself holds locally at once, for at most ten minutes, and every offence is sent to the shield within a second. The shield's decision arrives with the next list.

Behind a proxy, set [`trustedProxyHops`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceOptions-prop-trustedProxyHops). Without it every request seems to come from the proxy, and a proxy on a private address is never excluded, so the shield would do nothing.

## Reasons and the policy

Every exclusion holds one or more causes: a reason code, when it was last found, what was seen (method, path, service) and an operator's note. Codes are lowercase dotted words such as scan.wordpress, never renamed or reused. [`defineReasons`](https://www.hyperfrontend.dev/docs/libraries/server/shield/#api-defineReasons) builds the catalog from the built-in [`KNOWN_REASONS`](https://www.hyperfrontend.dev/docs/libraries/server/shield/#api-KNOWN_REASONS) and a service's own, and [`describeExclusion`](https://www.hyperfrontend.dev/docs/libraries/server/shield/#api-describeExclusion) renders an exclusion as a sentence:

```text
203.0.113.7/32 is excluded indefinitely, since 2026-12-09 03:53 UTC. Asked for a WordPress path (scan.wordpress): GET /wp-login.php on hello, 2026-12-09 03:53 UTC.
```

[`exclusionUntil`](https://www.hyperfrontend.dev/docs/libraries/server/shield/#api-exclusionUntil) is the policy every shield applies:

1. A [`definite`](https://www.hyperfrontend.dev/docs/libraries/server/shield/#api-ReasonCertainty) reason (no client of yours would send it) against an address outside your own ranges excludes indefinitely.
2. Anything else, a [`dubious`](https://www.hyperfrontend.dev/docs/libraries/server/shield/#api-ReasonCertainty) reason or an address that may be your own (a local shield's [`kin`](https://www.hyperfrontend.dev/docs/libraries/server/shield/#api-LocalShieldOptions-prop-kin) test says which), gets the reason's window. A repeat while the window is open doubles it, up to thirty days.
3. An exclusion never shrinks, and never becomes indefinite but by rule 1.

A reason may also need repeated offences: rate.exceeded takes sixty refused requests within ten minutes, which a client that honours `Retry-After` never reaches. Only a central shield counts them, so with [`localShield`](https://www.hyperfrontend.dev/docs/libraries/server/shield/#api-localShield) a reported refusal excludes nobody.

## Addresses

An IPv4 address is excluded and counted as itself, an IPv6 address by its first 64 bits, since the rest of one is free to whoever holds the prefix. [`isPublicAddress`](https://www.hyperfrontend.dev/docs/libraries/server/shield/#api-isPublicAddress) refuses private, shared, loopback, link-local and multicast space: an address there stands for infrastructure, so a misread forwarding header can never exclude everyone. [`addressKey`](https://www.hyperfrontend.dev/docs/libraries/server/shield/#api-addressKey) gives a rate limit the same subject.
