# @hyperfrontend/server

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-server" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-server" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/server">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/server/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/server/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/server/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <!-- ALL-CONTRIBUTORS-BADGE:END -->
  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/server/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/server">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/server/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/AndrewRedican/hyperfrontend">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/server/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/server/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/server/tree-shaking.svg" alt="Tree Shakeable">
  </a>
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/server/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/server-hairpin/hero.gif" alt="A process drawn as a shell with a way in and a way out, its three steps standing inside as panes under the chips health, cors and router, with two lanes crossing all three; a request enters as a hollow ring, comes round a turn inside the router pane and returns along the lower lane as a solid value, gaining a band as it passes back through cors, while another is turned round by health and never reaches the others; then SIGTERM climbs a wire to the runService chip, the way in swings shut, a request that arrives after it stops outside and fades, the two still inside come round and leave, and only then the panes go dark and a 0 drops down the wire into the slot beneath">
  </a>
</p>

Build Node.js HTTP services that start, stop and fail cleanly, with sign-in, storage and scheduled jobs built in.

• 👉 See [**documentation**](https://www.hyperfrontend.dev/docs/libraries/server/)

• 👉 See [**guides & tutorials**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Fserver)

## What is @hyperfrontend/server?

[`@hyperfrontend/server`](https://www.hyperfrontend.dev/docs/libraries/server/) is a library for writing a Node.js HTTP service that behaves in production. You write the routes. It takes care of the process around them: it checks the environment before anything starts, finishes the requests in flight when the service is asked to stop, and exits with a code your supervisor can act on.

What most services need next is included, and loads only when you import it: verifying callers and signing people in, storage, scheduled jobs, rate limits, keeping hostile clients out and sending logs to a store of your own. It also serves a built site from a directory, with compression, caching and header rules.

It is not a web framework. There are no templates or body schemas, and Express middleware does not run in it.

### Key Features

- **A stop that loses no request** - On a terminate signal or an unhandled error, requests in flight finish within a limit you set before the process exits
- **Configuration checked up front** - Declare the variables a service reads, and a bad deployment fails at once with every problem listed and no value printed
- **Sign-in and access control** - Any OpenID Connect provider, cookie sessions, signed tokens, service keys, and checks by role, scope or origin
- **Storage without a database server** - Key-value entries, documents, blobs, an audit log and a job queue, in memory, on disk or in SQLite
- **[Scheduled jobs](https://www.hyperfrontend.dev/docs/libraries/server/#api-startSchedule)** - Run work on an interval beside the service, one turn at a time, on one replica or all
- **Limits from the start** - Body sizes, slow clients, stalled streams and idle connections are all bounded by default
- **Abuse kept out** - Exclude clients that probe for secrets and admin pages, in one service or across several
- **Static sites** - Brotli or gzip, 304 answers, and caching, framing and isolation headers declared as plain data
- **Tests without a port** - Call the routes as functions, or drive a service from start to exit code inside a test

### Architecture Highlights

- **Routes return responses**: a handler is a function from a request to a value, so nothing is half written when it fails.
- **Failures stay contained and quiet**: a handler that throws affects its own request only, and neither the client nor the log receives the error's message.
- **Guards and routes see the same path**: an address that could be read two ways is refused before any of your code runs.

The [architecture guide](https://www.hyperfrontend.dev/docs/libraries/server/architecture/) covers the flow of a request, every limit and every line the runner prints.

## Why Use @hyperfrontend/server?

Express and Fastify answer requests and leave the rest to each service: reading the environment, handling signals, draining, choosing an exit code, then a session middleware, a token library, a job queue and a scheduler. Here those parts come together, were written to work with each other, and install nothing else. In exchange you give up a framework's plugin ecosystem. It does not replace your supervisor, your identity provider or a networked database.

### Failures you can tell apart

Exit code 78 means this deployment cannot work as configured, 1 means something broke, and 0 means it was asked to stop and did. An alert or a restart policy can act on that without anyone reading a log.

### Logs that are safe to keep

A routed request is logged by the name of its route, never its address, and a missing secret by the name of its variable. [Limitations](#limitations) names the two exceptions.

## Installation

```bash
npm install @hyperfrontend/server
```

Requires Node.js 22.24 or later, and Node.js 24 for the SQLite stores. The package installs no other package.

## Quick Start

### A service

A service is a definition, which a test can import, and a main that runs it:

```typescript
// service.ts
import { defineService, health, jsonResponse, route, router, startService } from '@hyperfrontend/server'
import { asPort, asText, defineEnvironment, optional, required } from '@hyperfrontend/server/environment'

export const service = defineService({
  environment: defineEnvironment({
    http: { PORT: optional(asPort(), 8080) },
    hello: { HELLO_GREETING: required(asText()) },
  }),
  start(values, context) {
    const greet = route('GET', '/hello/:name', (request) =>
      jsonResponse(200, { message: `${values.hello.HELLO_GREETING}, ${request.params.name}` })
    )
    return startService({ port: values.http.PORT, steps: [health(), router({ greet })] }, { report: context.report })
  },
})
```

```typescript
// main.ts
import { runService } from '@hyperfrontend/server'
import { service } from './service.js'

void runService(service)
```

Compile it and start the main with `node` itself, since a package script does not pass the terminate signal on:

```bash
HELLO_GREETING=Hello node main.js
```

Ask for `/hello/world`, then send it a terminate signal. It prints this and exits with code 0:

```text
started port=8080
request method=GET route=greet status=200 outcome=sent ms=2
stopping cause=signal signal=SIGTERM
stopped
```

Started without the greeting, it exits with code 78 and says why:

```text
fatal cause=environment
  - HELLO_GREETING (hello) is missing; expected non-empty text.
```

[Build a JSON API](https://www.hyperfrontend.dev/docs/guides/build-a-json-api/) adds request bodies, errors, browser access and a rate limit, and [Run a service under a supervisor and a proxy](https://www.hyperfrontend.dev/docs/guides/run-a-node-service-under-a-supervisor-and-a-proxy/) takes it to production.

### A built site

```typescript
import { resolve } from 'node:path'
import { startStaticServer, waitForShutdown } from '@hyperfrontend/server'
import { expandHeaderPolicy, immutableAssets } from '@hyperfrontend/server/policy'

const server = await startStaticServer({
  root: resolve('dist/site'),
  port: 8080,
  log: false,
  headers: expandHeaderPolicy({
    embedders: ["'self'", 'https://host.example'],
    headers: [immutableAssets('/assets/')],
  }),
})

console.log(`Serving ${server.url}`)
await waitForShutdown()
await server.close()
```

Only the site itself and `https://host.example` may frame these pages, and files under `/assets/` are cached for a year. [Serve a built site with security headers](https://www.hyperfrontend.dev/docs/guides/serve-a-built-site-with-security-headers/) goes further. For a built micro-frontend, use `hf serve` from [`@hyperfrontend/features`](https://www.hyperfrontend.dev/docs/libraries/features/server/), which works out the root and the headers for you.

## API Overview

| Entry                                                                                | Use it to                                                                           |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| [`@hyperfrontend/server`](https://www.hyperfrontend.dev/docs/libraries/server/)      | Write a service, run it as a process, schedule work beside it, or serve a directory |
| [`/environment`](https://www.hyperfrontend.dev/docs/libraries/server/environment/)   | Declare the variables a service reads, and get typed values                         |
| [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)         | Verify who is calling, restrict a route, and sign people in                         |
| [`/forward`](https://www.hyperfrontend.dev/docs/libraries/server/forward/)           | Send a request on to another service, chosen by its host                            |
| [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | Keep data in memory or on disk, and build a rate limit on it                        |
| [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) | Keep it in SQLite, durable across restarts                                          |
| [`/shield`](https://www.hyperfrontend.dev/docs/libraries/server/shield/)             | Keep hostile clients out, with a reason for every refusal                           |
| [`/lines`](https://www.hyperfrontend.dev/docs/libraries/server/lines/)               | Send what a process writes to a private log store                                   |
| [`/policy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/)             | Declare a site's framing, isolation and caching headers                             |
| [`/manifest`](https://www.hyperfrontend.dev/docs/libraries/server/manifest/)         | Index a build by digest, and catch a partial or changed deployment                  |

Each page lists every export with its types and examples.

## Limitations

- **Plain HTTP/1.1, behind a proxy.** There is no HTTP/2 and no WebSocket upgrade, and HTTPS ends in the proxy. The proxy must speak HTTP/1.1 to the service, which nginx does only when told to; the [guide](https://www.hyperfrontend.dev/docs/guides/run-a-node-service-under-a-supervisor-and-a-proxy/) has the settings that matter.
- **It signs people in, it does not keep them.** There are no passwords or sign-up: people come from an OpenID Connect provider you already use.
- **A stolen session cookie works until it expires or is revoked**, and revoking needs a key-value store.
- **The stores are for one machine.** None of them is a networked database, though a service can implement the same interface over one. The SQLite ones hold up every request while they write or back up.
- **A handler has no deadline unless its route sets one** with [`timeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-RouteOptions-prop-timeoutMs). A scheduled job on several replicas can overlap itself after a long pause, so work that must never run twice belongs on a queue.
- **No security header is sent unless you declare it.** A site that names no embedders can be framed by anyone.
- **[`cors`](https://www.hyperfrontend.dev/docs/libraries/server/#api-cors) is not access control.** It tells browsers who may read a response; the request still runs. Use the [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/) checks for that.
- **Two things can still reach the log**: the path of a request no route claimed, and the message of an error thrown while starting. Keep secrets out of both.
- **Large files are not its job.** A static file is read whole into memory, with no range requests.
- **Windows sends no terminate signal.** There, a console event or a closed IPC channel starts the graceful stop.

The [architecture guide](https://www.hyperfrontend.dev/docs/libraries/server/architecture/) has the detail behind each.

## Compatibility

Support is per entry point. The root entry, which holds both contracts and the runner, and the [`/forward`](https://www.hyperfrontend.dev/docs/libraries/server/forward/), [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/), [`/lines`](https://www.hyperfrontend.dev/docs/libraries/server/lines/), [`/manifest`](https://www.hyperfrontend.dev/docs/libraries/server/manifest/), [`/shield`](https://www.hyperfrontend.dev/docs/libraries/server/shield/) and [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/) entries run on Node.js only. The [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) entry needs Node.js 24 or later, where the SQLite engine ships with the runtime: on an earlier version it loads and refuses to open. The [`/policy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/) and [`/environment`](https://www.hyperfrontend.dev/docs/libraries/server/environment/) entries import no Node.js module, so they also run in a browser or a web worker once a bundler includes them; the package publishes no browser bundle of its own.

<!-- hf:media start id="runtimes" scene="runtimes-server" asset="runtimes" docs="#compatibility" alt="Runs in Node.js 22 or later, with partial support in evergreen browsers and web workers" -->

| Environment     | Supported |
| --------------- | :-------: |
| Node.js >= 22   |    ✅     |
| Modern Browsers |    ⚠️     |
| Web Workers     |    ⚠️     |

<!-- hf:media end -->

| Operating System | Supported |
| ---------------- | :-------: |
| Linux            |    ✅     |
| macOS            |    ✅     |
| Windows          |    ✅     |

The Node.js floor follows the [Node.js support policy](https://www.hyperfrontend.dev/docs/node-support/).

### Output Formats

| Format | File        | Tree-Shakeable |
| ------ | ----------- | :------------: |
| ESM    | `index.mjs` |       ✅       |
| CJS    | `index.cjs` |       ❌       |

## Part of hyperfrontend

This library is part of the [hyperfrontend](https://github.com/AndrewRedican/hyperfrontend) monorepo.

**📖 [Full documentation](https://www.hyperfrontend.dev/docs/libraries/server)**

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
