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

A small HTTP kernel for Node.js: a service is a list of steps that return responses, run as a process with fixed exit codes, one started line and a graceful stop.

• 👉 See [**documentation**](https://www.hyperfrontend.dev/docs/libraries/server/)

• 👉 See [**guides & tutorials**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Fserver)

## What is @hyperfrontend/server?

[`@hyperfrontend/server`](https://www.hyperfrontend.dev/docs/libraries/server/) is a library for writing a Node.js HTTP service and running it as a process. A request is answered by an ordered list of steps: functions, like middleware, that return a response value instead of writing one. [`runService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-runService) then runs that service as a process: it reads a declared environment, prints one started line, drains the requests in flight when it is asked to stop, and exits with a code a supervisor can act on.

It answers a request in one of two ways, called contracts here:

| Contract                     | Use it for                                                                                   | Start with                                                                                                                                                                   |
| ---------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Service: steps may wait      | Anything that routes, reads a request body, waits on something else or streams its response  | [`startService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-startService), [`runService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-runService) |
| Static: steps answer at once | A built site served from a directory, with compression, entity tags and header rules by path | [`startStaticServer`](https://www.hyperfrontend.dev/docs/libraries/server/#api-startStaticServer)                                                                            |

A service that also serves files mounts the static pipeline as one of its steps with [`staticFiles`](https://www.hyperfrontend.dev/docs/libraries/server/#api-staticFiles). To serve a built micro-frontend from the command line, use `hf serve` from [`@hyperfrontend/features`](https://www.hyperfrontend.dev/docs/libraries/features/server/): it is built on the static contract, and finds the config and works out the root and the header rules for you.

It is not a web framework. There are no templates or body schemas, it does not run Express or Connect middleware, and it loads no configuration file. It speaks plain HTTP/1.1, with no HTTP/2 and no WebSocket upgrade: TLS ends in a proxy in front of it. Identity and storage are entries of their own, [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/), [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/) and [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/): a service that imports neither loads neither.

### Key Features

- **Steps that return responses** - A step answers or calls the next one; to fail it throws a status, and the client receives that status and none of the error's text
- **A runner for the whole process** - Reads the environment, prints one started line, drains on a signal or a fault, exits with one of three codes, and can ship every line it writes to a private store of your own
- **Declared environment** - Variables declared as data and read into typed values, with every problem reported at once and no value echoed
- **Identity** - Callers verified from a signed token, a session cookie, a service key, a registry token or a gateway's signature, sign-in at an OpenID Connect provider as three ready-made routes, and checks that restrict a route to a role, a scope or an origin
- **Storage** - Key-value entries, an audit log, blobs, JSON documents, a job queue and log lines as six interfaces, implemented in memory, on plain files and in SQLite, with a rate limit counted in a key-value store
- **[Scheduled work](https://www.hyperfrontend.dev/docs/libraries/server/#api-startSchedule)** - A function run on an interval beside the listener, one turn at a time and one log line per turn, optionally kept to one replica and remembered across a restart
- **Bounded by default** - Body size, the time to receive a request, a request body that falls silent, a stream body that stops producing, idle connections, stalled writes and the shutdown grace each have a default limit
- **Static file serving** - Brotli or gzip, entity tags with 304, directory indexes, and 404 for dotfiles and symlinked paths
- **Header policy as data** - Ordered header rules, with who may embed the site in a frame and cross-origin isolation as fields, not headers spelled by hand
- **Release manifest** - An index of a built artifact's files by SHA-256 with one digest for the release, so a partial or changed deployment can be caught
- **Router, probes and CORS** - Path patterns with typed params, 404 told apart from 405, and ready-made steps for platform probes and browser preflights
- **Bodies and streams** - A request read as bytes, JSON or a stream under a byte limit, and a response sent as a buffer or a stream with backpressure

### Architecture Highlights

- **A service's request target is canonical before any step runs**: a path is decoded once, and an encoded separator, a dot segment or a control character answers 400, so a guard, the router and a mounted site all judge the same path.
- **A failing request does not stop the process**: a step that throws, a step that returns something other than a response and a stream that fails are each contained to their own request.
- **A service sends and logs nothing a failed request says**: the client gets the status's reason phrase, and the log gets a code and the error's name, never its message.
- **Process effects live in one function**: only [`runService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-runService) listens for faults, writes to the standard streams and ends the process. [`startService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-startService) touches none of them, and [`waitForShutdown`](https://www.hyperfrontend.dev/docs/libraries/server/#api-waitForShutdown), for a server started by hand, only waits for a signal.
- **The served root confines every path**: nothing outside the root is served, no symlink below it is followed, and a dotfile stays hidden under any spelling the file system accepts.
- **A header rule cannot corrupt a response**: the pipeline owns the headers that describe the body, such as its length and encoding, and a rule written for a page never makes the 500 of a step that threw cacheable, nor an answer whose handler said [`private`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Cache-Control#private) or `no-store`.
- **A mistyped option is an error, never a default**: a function that takes options checks them when it is called and throws one error with a line per problem, a member that is no option among them.

The [architecture guide](https://www.hyperfrontend.dev/docs/libraries/server/architecture/) covers the flow of one request, the runner and its lines, every bound, and how header rules fold.

## Why Use @hyperfrontend/server?

A framework such as Express or Fastify answers requests and leaves the process around them to each service: reading the environment, handling signals, draining on a stop and choosing an exit code. This package covers both in one dependency, and adds, as entries a service may leave unimported, the identity checks and the small stores that a session middleware, a token library and a queue would otherwise bring. It leaves out what a framework adds: templates, body schemas and a plugin ecosystem. It does not replace a supervisor, an identity provider or a database server.

### A process a supervisor can read

Three exit codes and one started line, the same for every service: 0 for a stop that was asked for and closed with no fault, 78 for a deployment that cannot start as it is, such as a missing variable, and 1 for everything else. An unhandled rejection is neither swallowed nor an instant death: the requests in flight are drained and the process exits 1.

### Logs that leave request data out

A routed request is logged by its route's name, never its path or query, and an environment problem by the variable's name, with a secret printed as a mask. Each line is an event handed to a report function you supply. The two cases where a path or a message still reaches the log are under [Limitations](#limitations). The static server's log is an access log: it prints each request's path.

### Headers a reviewer can read

What a deployment sends is a list of rules in a plain object: which paths, which headers, in which order. Who may frame a page and whether it is cross-origin isolated are one field each. Every problem in a header policy is reported at once, when the policy is expanded, not on the first request that matches a rule.

### A pipeline you can test without a port

A step is a function from a request value to a response value. The file reads, the clock, the report function and the process itself are parameters, so a test runs a pipeline over an in-memory site and drives a whole service through its stop without a signal being sent.

### Nothing else to install

The published package installs no other package and needs no other part of hyperfrontend.

## Installation

```bash
npm install @hyperfrontend/server
```

Requires Node.js 22.24 or later.

## Quick Start

### A service

A service is two files: a definition, which a test can import, and a main that runs it. [`defineService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-defineService) pairs the environment with a start function, [`startService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-startService) listens, and [`runService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-runService) runs the definition as the process. This one reads a port and a greeting from the environment, and answers one route and the two probes:

```typescript
// service.ts
import { defineService, health, jsonResponse, readiness, route, router, startService } from '@hyperfrontend/server'
import { asPort, asText, defineEnvironment, optional, required } from '@hyperfrontend/server/environment'

let listening = false

export const service = defineService({
  environment: defineEnvironment({
    http: { PORT: optional(asPort(), 8080) },
    hello: { HELLO_GREETING: required(asText()) },
  }),
  async start(values, context) {
    const greet = route('GET', '/hello/:name', (request) =>
      jsonResponse(200, { message: `${values.hello.HELLO_GREETING}, ${request.params.name}` })
    )
    const ready = readiness({ checks: { listening: () => listening } })
    const handle = await startService(
      {
        port: values.http.PORT,
        steps: [health(), ready, router({ greet })],
      },
      { report: context.report }
    )
    listening = true
    return handle
  },
})
```

```typescript
// main.ts
import { runService } from '@hyperfrontend/server'
import { service } from './service.js'

void runService(service)
```

Compile it and start the main with `node` directly, since a package script does not pass a terminate signal on:

```bash
HELLO_GREETING=Hello node main.js
```

Asked for `/hello/world` and then sent a terminate signal, it prints this on standard output and exits with code 0. The request line is there because the start function passed the runner's report function on to the service:

```text
started port=8080
request method=GET route=greet status=200 outcome=sent ms=2
stopping cause=signal signal=SIGTERM
stopped
```

Started without the greeting it prints one block on standard error, starts nothing and exits with code 78:

```text
fatal cause=environment
  - HELLO_GREETING (hello) is missing; expected non-empty text.
```

The [architecture guide](https://www.hyperfrontend.dev/docs/libraries/server/architecture/#the-runner) has every line the runner prints and what each signal does on each platform.

### A static server

Serve a directory that one other site may frame, with cross-origin isolation and two cache rules, until the process is stopped:

```typescript
import { resolve } from 'node:path'
import { startStaticServer, waitForShutdown } from '@hyperfrontend/server'
import { expandHeaderPolicy, immutableAssets } from '@hyperfrontend/server/policy'

const server = await startStaticServer(
  {
    root: resolve('dist/site'),
    port: 8080,
    log: true,
    headers: expandHeaderPolicy({
      embedders: ["'self'", 'https://host.example'],
      isolation: 'require-corp',
      headers: [{ suffix: '.html', headers: { 'Cache-Control': 'no-cache' } }, immutableAssets('/assets/')],
    }),
  },
  { log: (line) => console.log(line) }
)

console.log(`Serving ${server.url}`)
await waitForShutdown()
await server.close()
```

[`expandHeaderPolicy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-expandHeaderPolicy) turns the declared fields into header rules, and throws when a rule is malformed or a source would let every origin frame the site. The access log needs both of its halves: `log: true` turns it on, and the function says where its lines go. The [`/policy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/) page covers the fields and the presets.

## API Overview

| Entry                                                                                | What it holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@hyperfrontend/server`](https://www.hyperfrontend.dev/docs/libraries/server/)      | Both contracts and the runner: [`startService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-startService), [`router`](https://www.hyperfrontend.dev/docs/libraries/server/#api-router), [`route`](https://www.hyperfrontend.dev/docs/libraries/server/#api-route), the ready-made steps, [`runService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-runService), [`defineService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-defineService) and [`startStaticServer`](https://www.hyperfrontend.dev/docs/libraries/server/#api-startStaticServer). Node.js only |
| [`/environment`](https://www.hyperfrontend.dev/docs/libraries/server/environment/)   | The environment a service reads, declared as data: [`defineEnvironment`](https://www.hyperfrontend.dev/docs/libraries/server/environment/#api-defineEnvironment) and readers such as [`asPort`](https://www.hyperfrontend.dev/docs/libraries/server/environment/#api-asPort) and [`asSecret`](https://www.hyperfrontend.dev/docs/libraries/server/environment/#api-asSecret). Imports no Node.js module, so it also runs in a browser                                                                                                                                                                    |
| [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)         | Who is calling: steps that verify a caller and restrict a route, and OpenID Connect sign-in with cookie sessions. Node.js only                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | Storage as six interfaces with implementations in memory and on plain files, and helpers that build a rate limit and a schedule's record and lease on a key-value store. Node.js only                                                                                                                                                                                                                                                                                                                                                                                                                    |
| [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) | The key-value store, the audit log, the JSON document store and the job queue in one SQLite file, opened by [`openSqliteStores`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/#api-openSqliteStores), and the line store in another, opened by [`openSqliteLineStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/#api-openSqliteLineStore). Both survive a restart. Node.js 24 or later only                                                                                                                                                                  |
| [`/policy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/)             | The serve config as data: [`defineServeConfig`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-defineServeConfig), [`expandHeaderPolicy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-expandHeaderPolicy) and the header presets. Imports no Node.js module, so it also runs in a browser                                                                                                                                                                                                                                                                           |
| [`/shield`](https://www.hyperfrontend.dev/docs/libraries/server/shield/)             | Keeps hostile clients out: [`excludedClients`](https://www.hyperfrontend.dev/docs/libraries/server/shield/#api-excludedClients), [`tripwire`](https://www.hyperfrontend.dev/docs/libraries/server/shield/#api-tripwire) and [`reportRefusals`](https://www.hyperfrontend.dev/docs/libraries/server/shield/#api-reportRefusals) on one shield, kept in the process or reached at a central service, with reason codes and one policy for how long an exclusion holds. Node.js only                                                                                                                        |
| [`/lines`](https://www.hyperfrontend.dev/docs/libraries/server/lines/)               | What a process writes, shipped to a private store beside standard output: [`openLines`](https://www.hyperfrontend.dev/docs/libraries/server/lines/#api-openLines) for a service and [`shipLines`](https://www.hyperfrontend.dev/docs/libraries/server/lines/#api-shipLines) for anything else. Node.js only                                                                                                                                                                                                                                                                                              |
| [`/manifest`](https://www.hyperfrontend.dev/docs/libraries/server/manifest/)         | The release manifest `hf-release.json`: [`createReleaseManifest`](https://www.hyperfrontend.dev/docs/libraries/server/manifest/#api-createReleaseManifest) indexes a directory and [`verifyRelease`](https://www.hyperfrontend.dev/docs/libraries/server/manifest/#api-verifyRelease) checks one against it. Node.js only                                                                                                                                                                                                                                                                                |

Every export, option and type is in the [API reference](https://www.hyperfrontend.dev/docs/libraries/server/#api-reference).

## Limitations

- **Plain HTTP/1.1, behind a proxy.** TLS ends in the proxy by design. There is no cap on connections and no compression of routed responses either, so those are the proxy's as well. The proxy must speak HTTP/1.1 to the service (nginx: `proxy_http_version 1.1`), or a stream cut after its head reaches the client as a complete response. Set [`keepAliveTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceOptions-prop-keepAliveTimeoutMs) above the proxy's idle timeout, and the supervisor's wait between terminate and kill above [`stopTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceDefinition-prop-stopTimeoutMs).
- **Identity verifies, it does not keep people.** There are no users, passwords or sign-up, and no sign-out at the provider: people sign in at an OpenID Connect provider you already run.
- **Sessions rest on secrets that can be copied or shared.** A stolen session cookie is a session until its absolute lifetime ends or it is revoked, and revoking needs a key-value store. Two services that seal sessions under one key ring, the keys a cookie is encrypted under, accept each other's sessions. The [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/) page has the rest.
- **The stores are for one machine.** A memory store is one process's and bounded, the file and SQLite ones live on a local volume, and no implementation for a networked database ships: a service that needs one implements the interface.
- **The SQLite stores block the event loop.** The engine is synchronous: a write that meets another process's lock holds every request for up to the busy timeout, half a second by default, and a backup holds them for as long as the copy takes. The file is for one machine, never a network share. The [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) page has each cost.
- **Static files are read whole and synchronously.** There is no streaming and there are no range requests, so it is not the server for very large files, and the entity tag is a file's size and modification time.
- **A handler has no deadline unless its route sets [`timeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-RouteOptions-prop-timeoutMs).** A default would cut a long upload, so there is none, and cancellation is cooperative: a handler that ignores its signal keeps running after its response is gone. A route also sets its own request ceiling, body idle bound and stream idle bound in place of the service's.
- **A scheduled turn is told to stop, never stopped, and its lease is not a guarantee.** A turn that ignores its signal keeps running. The lease keeps a schedule on one replica in the ordinary case: a replica paused for longer than the lease time overlaps the next turn. Work that must never run twice belongs on a queue.
- **No security header is sent unless you declare it.** A site served with no embedders declared can be framed by any origin.
- **[`cors`](https://www.hyperfrontend.dev/docs/libraries/server/#api-cors) is not an access control.** It tells a browser which origins may read a response; a request from any other origin still runs. Decide who may call a route with the [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/) steps, or in a step of your own.
- **A service's request targets are strict.** An encoded slash, a doubled slash, a dot segment and a raw byte above ASCII are refused with 400, not normalised, so that a guard and the router always judge the same path. The static server resolves them under its root.
- **A request that repeats a credential header is refused.** Node.js hands a step only the first of two [`Authorization`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Authorization) or `Proxy-Authorization` headers, so a service and the static server answer 400 before any step, where a proxy in front may have judged the other one.
- **A graceful stop needs the signal to arrive.** A package script does not pass it on: `npm run` exits and leaves the service running on its port. On Windows only a console event or a closed IPC channel stops a service gracefully.
- **A path can still reach the log.** A request no route claimed, a 401 from a step ahead of the router included, is logged by its path, so a secret never goes in a path.
- **A failed start prints its error's message.** A start function that hands a secret to a parser or a client should catch around the call and throw a message of its own, above all in a service that ships its lines, where the message leaves the host.
- **The release manifest is not a signature.** It catches a partial or changed deployment, not someone who can rewrite the manifest beside the files.

The [architecture guide](https://www.hyperfrontend.dev/docs/libraries/server/architecture/) lists every bound and what each contract leaves out.

## Compatibility

Support is per entry point. The root entry, which holds both contracts and the runner, and the [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/), [`/lines`](https://www.hyperfrontend.dev/docs/libraries/server/lines/), [`/manifest`](https://www.hyperfrontend.dev/docs/libraries/server/manifest/), [`/shield`](https://www.hyperfrontend.dev/docs/libraries/server/shield/) and [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/) entries run on Node.js only. The [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) entry needs Node.js 24 or later, where the SQLite engine ships with the runtime: on an earlier version it loads and refuses to open. The [`/policy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/) and [`/environment`](https://www.hyperfrontend.dev/docs/libraries/server/environment/) entries import no Node.js module, so they also run in a browser or a web worker once a bundler includes them; the package publishes no browser bundle of its own.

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
