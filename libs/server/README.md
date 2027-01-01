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
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/server-hairpin/hero.gif" alt="Animation: requests pass through the health, cors and router steps of a service and return as values; on SIGTERM it stops accepting, lets the requests in flight finish, then exits with code 0">
  </a>
</p>

Build Node.js HTTP services that start, stop and fail cleanly, with sign-in, storage and scheduled jobs built in.

👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/server/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/server/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Fserver) · [**Architecture**](https://www.hyperfrontend.dev/docs/libraries/server/architecture/)

## What is @hyperfrontend/server?

[`@hyperfrontend/server`](https://www.hyperfrontend.dev/docs/libraries/server/) is a library for writing a Node.js HTTP service that behaves in production. You write the routes. It takes care of the process around them: it checks the environment before anything starts, finishes the requests in flight when the service is asked to stop, and exits with a code your supervisor can act on.

Sign-in, storage, scheduled jobs and the other parts most services need come as separate entries, loaded only when you import them. It can also serve a built site from a directory.

It is not a web framework. There are no templates or body schemas, and Express middleware does not run in it.

### Key Features

- **[A stop that loses no request](https://www.hyperfrontend.dev/docs/libraries/server/architecture/#connections-and-the-drain)** - On a terminate signal or an unhandled error, requests in flight finish within a limit you set before the process exits
- **[Configuration checked up front](https://www.hyperfrontend.dev/docs/libraries/server/environment/)** - Declare the variables a service reads, and a bad deployment fails at once with every problem listed and no value printed
- **[Sign-in and access control](https://www.hyperfrontend.dev/docs/libraries/server/identity/)** - Any OpenID Connect provider, cookie sessions, signed tokens, service keys, and checks by role, scope or origin
- **[Storage without a database server](https://www.hyperfrontend.dev/docs/libraries/server/store/)** - Key-value entries, documents, blobs, an audit log and a job queue, in memory, on disk or in SQLite
- **[Scheduled jobs](https://www.hyperfrontend.dev/docs/libraries/server/#api-startSchedule)** - Run work on an interval beside the service, one turn at a time, on one replica or all
- **[Limits from the start](https://www.hyperfrontend.dev/docs/libraries/server/architecture/#bounds)** - Body sizes, slow clients, stalled streams and idle connections are all bounded by default
- **[Abuse kept out](https://www.hyperfrontend.dev/docs/libraries/server/shield/)** - Exclude clients that probe for secrets and admin pages, in one service or across several
- **[Static sites](https://www.hyperfrontend.dev/docs/guides/serve-a-built-site-with-security-headers/)** - Brotli or gzip, 304 answers, and caching, framing and isolation headers declared as plain data, and none sent that you did not declare
- **[Tests without a port](https://www.hyperfrontend.dev/docs/guides/test-a-service-from-start-to-exit-code-without-a-process/)** - Call the routes as functions, or drive a service from start to exit code inside a test

### Architecture Highlights

- **[Routes return responses](https://www.hyperfrontend.dev/docs/libraries/server/#api-Handler)**: a handler is a function from a request to a value, so nothing is half written when it fails.
- **[Failures stay contained and quiet](https://www.hyperfrontend.dev/docs/libraries/server/architecture/#the-boundary)**: a handler that throws affects its own request only, and neither the client nor the log receives the error's message.
- **[Guards and routes see the same path](https://www.hyperfrontend.dev/docs/libraries/server/architecture/#the-request-target)**: an address that could be read two ways is refused before any of your code runs.

The [architecture guide](https://www.hyperfrontend.dev/docs/libraries/server/architecture/) covers the flow of a request, the limit on each wait, and the lines and exit codes the runner prints.

## Why Use @hyperfrontend/server?

Express and Fastify answer requests and leave the rest to each service: reading the environment, handling signals, draining, choosing an exit code, then a session middleware, a token library, a job queue and a scheduler. Here those parts come together, were written to work with each other, and install nothing else. In exchange you give up a framework's plugin ecosystem. It does not replace your supervisor, your identity provider or a networked database.

### Failures you can tell apart

Exit code 78 means this deployment cannot work as configured, 1 means something broke, and 0 means it was asked to stop and did. An alert or a restart policy can act on that without anyone reading a log.

### Logs that are safe to keep

A routed request is logged by the name of its route, never its address, and a missing secret by the name of its variable. Two things still reach the log: the path of a request no route claimed, and the message of an error thrown while starting. Keep secrets out of both.

## Installation

```bash
npm install @hyperfrontend/server
```

The package installs no other package.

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

## Looking for something else?

Each of these is left to another tool on purpose, and a guide shows how they fit together:

- **HTTP/2, WebSocket or HTTPS.** A service speaks plain HTTP/1.1, and the proxy in front of it handles these, along with limits on connections: [run a service under a supervisor and a proxy](https://www.hyperfrontend.dev/docs/guides/run-a-node-service-under-a-supervisor-and-a-proxy/).
- **Passwords and sign-up.** People come from an OpenID Connect provider you already use: [sign people in with an OpenID Connect provider](https://www.hyperfrontend.dev/docs/guides/sign-people-in-with-an-openid-connect-provider/).
- **Access control.** [`cors`](https://www.hyperfrontend.dev/docs/libraries/server/#api-cors) only tells browsers who may read a response, and the request still runs: [put routes behind an identity check](https://www.hyperfrontend.dev/docs/guides/put-routes-behind-an-identity-check/).
- **A database several machines share.** The built-in stores are for one machine. Implement the [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/) interfaces over your database, and the rest of the package works with it.
- **Work that must get done, even across a crash.** A schedule keeps no record of a turn that failed past its retries. A queue keeps each job until it is done: [run background jobs from a queue](https://www.hyperfrontend.dev/docs/guides/run-background-jobs-from-a-queue/).
- **Large files.** The static server reads each file whole into memory, and has no range requests. Stream them from a route instead: [take and serve large files](https://www.hyperfrontend.dev/docs/guides/take-and-serve-large-files/).

Every [guide for this package](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Fserver) starts from a task.

## Compatibility

Every entry runs on Node.js. [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) needs Node.js 24 or later, the first version that ships the SQLite engine. On an earlier version it still loads, but opening a store fails with a clear error. [`/policy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/) and [`/environment`](https://www.hyperfrontend.dev/docs/libraries/server/environment/) import no Node.js module, so a bundler can also include them in a browser or web worker build. The package does not publish a browser bundle of its own. Windows has no terminate signal, so there a console event or a closed IPC channel starts the graceful stop.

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

The documentation is also published as plain [Markdown](https://www.hyperfrontend.dev/docs/libraries/server.md), indexed with the rest of the site in [llms.txt](https://www.hyperfrontend.dev/llms.txt).

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
