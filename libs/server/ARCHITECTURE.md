# Architecture

How [`@hyperfrontend/server`](https://www.hyperfrontend.dev/docs/libraries/server/) answers a request and runs a process, from a listener's steps to the runner, the identity tier and the stores. A listener runs an ordered list of steps and writes the one response value they produce; that holds for both of its contracts, the synchronous one that serves files and the asynchronous one that serves everything else. Around them sit a runner, the one place with process effects, and two entries of plain data: the serving policy and the environment a service reads. The identity entry builds on the service contract: steps and routes that say who is calling. The two store entries hold the state a service keeps: six interfaces with built-ins in memory and, for two of them, on plain files, four of them again in one SQLite file and the store of lines in one of its own. For installation and a first service, see the [README](./README.md).

## System Overview

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
flowchart LR
    Environment["/environment<br/><i>declared variables, readers, one check</i>"] -->|"contract and values"| Runner
    Lines["/lines<br/><i>a sink of lines: queue, batches, retries, two variables</i>"] -->|"the sink the runner writes to"| Runner
    Manifest["/manifest<br/><i>release manifest: write, parse, verify</i>"] -->|"release check"| Runner
    Policy["/policy<br/><i>config shape, validators, policy expansion, presets, rule fold</i>"] -->|"resolved plan"| Serve
    Identity["/identity<br/><i>authenticators, identity steps, sessions, relying party, session routes</i>"] -->|"steps and routes"| AsyncPipeline
    Identity -->|"reads the lifetime headers of"| Policy
    Identity -->|"reads a provider's URL by the rule of"| Environment
    Store["/store<br/><i>six interfaces, memory and file built-ins, rate limit, lease, memory, text store</i>"] -->|"the rate limit step"| AsyncPipeline
    Store -->|"a memory and a lease"| Schedule
    Sqlite["/store/sqlite<br/><i>four of the interfaces in one SQLite file, the store of lines in another: open, migrations, sweep and reaper, backup</i>"] -->|"durable built-ins of"| Store
    Sqlite -->|"runs its sweep and reaper on"| Schedule
    Forward["/forward<br/><i>forward step, host table, pool of upstream connections</i>"] -->|"steps that send a route's bounds"| AsyncPipeline
    subgraph Root["root entry (Node.js only)"]
        Runner["service/run<br/><i>the process: signals, faults, lines, exit codes</i>"] -->|"calls the start function"| Service
        Service["service/service<br/><i>options, server, handle</i>"] --> Listener["service/listener<br/><i>one exchange: pipeline, then writer</i>"]
        Service --> Listen["listen<br/><i>bind, read the port, close</i>"]
        Listener --> Exchange["service/exchange<br/><i>request, context, body, outcome, event</i>"]
        Listener --> AsyncPipeline["service/pipeline<br/><i>boundary, context layers, chain, guard</i>"]
        Listener --> Writer["service/response-writer<br/><i>head, slices, streams, bounded waits</i>"]
        Listener --> Registry["service/connections<br/><i>sockets, client errors, drain</i>"]
        AsyncPipeline --> Steps2["service steps<br/><i>router, health, readiness, cors, headerRules, staticFiles</i>"]
        Steps2 -->|"staticFiles runs"| Pipeline
        Serve["static/static-serve<br/><i>request listener, running server handle</i>"] --> Pipeline["static/serve-pipeline<br/><i>request, response and step contracts; the runner</i>"]
        Serve --> Listen
        Pipeline --> Steps["static/serve-steps<br/><i>method guard, header rules, file step</i>"]
        Steps --> Compression["static/serve-compression<br/><i>negotiation, encoding, cache</i>"]
        Steps --> Handler["static/static-handler<br/><i>content types, path decoding and confinement</i>"]
        Compression --> Handler
        Shutdown["shutdown<br/><i>settle on an interrupt or terminate signal</i>"]
        Schedule["service/schedule<br/><i>one turn at a time on an interval: retry, memory, lease</i>"]
    end
    Steps -->|"folds rules with"| Policy
    Steps2 -->|"folds rules with"| Policy
    Handler --> Disk[("site root on disk")]
```

The package has ten entries:

| Entry                                                                                | Holds                                                                                                                                                                                                                                  | Node.js built-ins                                              |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| root                                                                                 | Both request contracts, the runner, the listener helpers and the wait for a shutdown signal                                                                                                                                            | Yes                                                            |
| [`/environment`](https://www.hyperfrontend.dev/docs/libraries/server/environment/)   | The declaration of the environment a service reads, the readers that turn a variable's text into a typed value, and the check that reports every problem without a value                                                               | None; it never reads the process                               |
| [`/forward`](https://www.hyperfrontend.dev/docs/libraries/server/forward/)           | Sending a request on to another service: the forward step with its framing, its claim of the body, its waits on the upstream and its pool of connections, and the host table that chooses a step by the request's host                 | Yes: the HTTP clients, the address test and the clock's timers |
| [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)         | Who is calling: the authenticators for a token, a session, a key and a forwarded principal, the identity steps and the checks behind them, cookie sessions, and the relying party of an OpenID Connect provider                        | Yes: the hash and the HTTP client                              |
| [`/lines`](https://www.hyperfrontend.dev/docs/libraries/server/lines/)               | A sink for the lines of a process: the queue, its bounds and its batches, the calls and their retries, and the two variables a service opens it from                                                                                   | Yes: the clock, the timers and the global `fetch`              |
| [`/manifest`](https://www.hyperfrontend.dev/docs/libraries/server/manifest/)         | The release manifest `hf-release.json`: its format and validator, the writer that indexes a directory and the verification of a directory against it                                                                                   | Yes: the file system and the hash                              |
| [`/policy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/)             | The serving policy as data: the authoring shape of a serve config, its validators, the expansion of the declared policy fields into header rules, the presets and the fold that applies ordered rules to one path                      | None                                                           |
| [`/shield`](https://www.hyperfrontend.dev/docs/libraries/server/shield/)             | Exclusion of hostile clients: address ranges, reason codes and the policy that dates an exclusion, scanner signatures, the steps that refuse, catch and report, and a shield kept in the process or reached at a central service       | Yes: the clock, the timers and the transport of a connection   |
| [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | Storage as six interfaces, for key-value entries, an audit log, blobs, documents, jobs and lines, a built-in of each in memory and of two on plain files, and a rate limit, a schedule's lease and memory and identity's store on them | Yes: the file system and the hash                              |
| [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) | Four of the store interfaces in one SQLite file: its open and migrations, the sweep and the reaper it runs on a schedule, a backup and one close; and the store of lines in a file of its own                                          | Yes: the engine of Node.js 24                                  |

No entry re-exports another. The root entry imports values from two of them, by relative path, so that a tool and the server run the same code: the fold and the rule validator from the policy entry, for the header-rules steps of both contracts, and the parser, the verification and the digest from the manifest entry, for the runner's release check. From the environment entry and the lines entry it takes types only. Every other entry but the manifest one shares one value more, the root's check of an options object, which the lists below leave out.

The identity entry imports from the root entry, from the policy entry and from the environment entry, by relative path as well. From the root's service modules it takes the failure a step throws, the test that recognises one and its rendering, the edit that sets a header, the system clock, the route builder, the canonical reading of a request target, and the tests for a serialised origin and for a static pattern. From the policy entry it takes the test for a header that gives a response a lifetime, so that an identity step and the header rules cannot disagree on what such a header is. From the environment entry it takes the types of a reader and of a secret and one value, the parse of a URL a service may be pointed at, so that a reader and the check of a provider's address hold one rule for the scheme, the loopback hosts and credentials. From the manifest entry it takes nothing, and it imports no store: where it needs state it takes an interface of three functions.

The store entry imports from the root entry alone, by relative path. Two more things it takes are values: the failure a step throws with the test that recognises one, which a store error is built on and the rate limit refuses with, and the retry vocabulary, which a job's backoff is computed with. Everything else is a type: a step and its context, a JSON value, a retry policy, and the lease and the memory a schedule takes.

The SQLite entry imports values from the store entry and from the root entry, by relative path as well. From the store entry it takes the argument rules, the store error, and what its stores share with the memory ones: the checks of an audit entry and of a job, and the rejection for the first problem found. From the root it takes the schedule its sweep and its reaper run on, the system clock, and the emit of an event with the name of an error. No entry imports the SQLite entry, which is what keeps every other entry on the floor of the package. The identity entry and the store entry import nothing of each other: they meet at one structural type, the store of short text.

The forward entry imports values from the root entry, the environment entry and the identity entry, by relative path as well. From the root's service modules it takes the failure it throws and its rendering, the check of a response, the check of an options object, the system clock, the duration of an event and the sending of a route's bounds, which no entry exports: the forward step and the router meet on one registered symbol, whichever copy of that module a build gives each. From the environment entry it takes the parse of a URL a service may be pointed at and the type of a secret, and from the identity entry the test for a token. No entry imports the forward entry.

The root entry holds three ways to answer a request. The two static ones share the path helpers; the service mounts the static pipeline whole, as one step:

| Path                | Built by                                                                                                                                                                                                 | What it adds over reading the file                                                                                                                                                                                                                                                                             |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Single-root handler | [`createStaticHandler`](https://www.hyperfrontend.dev/docs/libraries/server/#api-createStaticHandler), [`serveFile`](https://www.hyperfrontend.dev/docs/libraries/server/#api-serveFile)                 | Root confinement, the refusal of symlinks, a content type, the directory index and its redirect. It writes straight to the Node.js response.                                                                                                                                                                   |
| Step pipeline       | [`createServeListener`](https://www.hyperfrontend.dev/docs/libraries/server/#api-createServeListener), [`startStaticServer`](https://www.hyperfrontend.dev/docs/libraries/server/#api-startStaticServer) | All of the above, plus the method guard, compression, header rules, conditional requests and hidden files                                                                                                                                                                                                      |
| Service             | [`startService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-startService), [`runService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-runService)                             | Asynchronous steps, a canonical request target, request bodies under a limit, streamed responses, a router, events, and a drain that lets requests in flight finish. The step pipeline above is one of its steps through [`staticFiles`](https://www.hyperfrontend.dev/docs/libraries/server/#api-staticFiles) |

### What each contract leaves out

Each of these is absent on purpose, and a caller that needs one supplies it outside the package.

The static pipeline:

- **Routing and request bodies.** A static step sees the method, the URL and the headers. The built-in guard answers every method other than GET and HEAD with 405. Both belong to the service contract.
- **Asynchronous steps and streaming.** A static step returns its response synchronously, and a file is read whole before it is answered. There are no range requests.
- **Finding and loading a config file.** The pipeline takes a plan that is already resolved: an absolute root, a concrete port, the header rules in their final order. Reading a file, applying defaults and expanding the policy fields into rules are the caller's; [`expandHeaderPolicy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-expandHeaderPolicy) does the last of these.
- **Security headers by default.** No header is sent that the plan does not carry. Who may frame a page is a field the caller declares, and a plan without it leaves every path framable.
- **Caching headers.** The file step sets a weak entity tag and nothing else. A cache lifetime is a header rule the plan carries.
- **Directory listings and fallback pages.** A path with no file behind it answers 404.
- **TLS.** The default server is Node's plain HTTP one, and the handle reports an `http://` origin. The server factory is injectable, which is how a spec substitutes a server of its own.
- **A defence against a writer of the served directory.** No symlink below the root is followed, but a hard link is a file like any other and is served. A writer who can swap a directory for a link between the check and the read is outside what a path check can stop, so the served directory is writable by the deployment alone.

The service contract:

- **TLS.** The service speaks plain HTTP/1.1. The server factory is a seam for specs: the connection registry tracks the sockets of a plain server, so a TLS server handed in answers requests but is cut, not drained, when the service closes.
- **A cap on connections or on pipelined requests.** Nothing counts connections or the requests one connection pipelines: a proxy in front caps them.
- **A bound on a whole response.** A client that reads slowly but steadily holds a stream, and whatever feeds it, for as long as it likes: each wait for it is bounded by the write timeout, the whole is not.
- **A floor on the rate of a request.** A client that drips one byte per body idle period holds its connection up to its route's request ceiling.
- **A route's bounds outside a router.** A route's request ceiling, body idle bound and stream idle bound reach a request a router dispatched to that route, or a request a [`forward`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-forward) step took, with its upstream's. Any other step outside a router, an events step ahead of the router for one, is bounded by the service's values alone.
- **A deadline for every handler.** A handler is bounded only when its route sets one. A handler that never settles holds its exchange until the client leaves, its request ceiling passes on an unfinished request, or the shutdown grace runs out.
- **A way to stop a handler.** Cancellation is cooperative: a deadline, a client that left and the shutdown grace abort a signal. A handler that ignores it keeps running after its response is gone, and nothing counts such handlers.
- **Compression of routed and streamed responses.** Header rules reach them as headers only.
- **Normalising a target.** What would need normalising is refused with 400.
- **An answer to a preflight no step declared.** The router synthesises no OPTIONS route; [`cors`](https://www.hyperfrontend.dev/docs/libraries/server/#api-cors) answers preflights.
- **A logger.** The service writes to no stream. Events go to a sink the caller passes, and without one the service is silent.

The runner:

- **More signals than a supervisor or a terminal sends to stop a service.** A hangup signal is left to the default of Node.js, so a service in a terminal that closes dies by it.
- **A way for a service to ask for its own stop.** A service ends through a signal, a closed IPC channel or a fault.
- **Reading anything of a build but its release manifest.** The immutable section is in the code; only its digest is compared.

## Design Principles

1. **A response is a value until the listener writes it.** A step returns a status, a header record and a body, and may transform what the rest of the pipeline returned. Only the listener touches the socket, which is what lets a step be tested without one and lets the listener answer 500 when a step throws.

   ```ts
   import type { ServeStep } from '@hyperfrontend/server'

   // ✅ delegate inward, then return a new value
   const stamp: ServeStep = (request, context, next) => {
     const response = next()
     return { ...response, headers: { ...response.headers, 'X-Served-By': 'kernel' } }
   }
   // ❌ a step that mutates what it was handed, where every field is read-only
   const mutate: ServeStep = (request, context, next) => {
     const response = next()
     Object.assign(response.headers, { 'X-Served-By': 'kernel' })
     return response
   }
   ```

2. **Order is behaviour.** The built-in order is method guard, compression, header rules, file. Header rules sit inside compression so that a rule shapes what the compressor sees: a rule that sets `Cache-Control: no-transform` switches encoding off, and a rule that sets the content type decides whether a body is compressible. Custom steps are prepended, so they see every request first and every response last.

   ```ts
   import type { ServeStep } from '@hyperfrontend/server'
   import type { ResolvedServeConfig } from '@hyperfrontend/server/policy'
   import { buildServeSteps, createServeListener } from '@hyperfrontend/server'

   declare const config: ResolvedServeConfig
   declare const stamp: ServeStep

   // ✅ custom steps go in front of the built-ins
   const listener = createServeListener(config, { steps: [stamp] })
   // ❌ rules moved outside compression can no longer switch it off
   const [guard, compression, rules, file] = buildServeSteps(config)
   const reordered = [guard, rules, compression, file]
   ```

3. **Policy is data, and its entry loads no Node.js built-in.** A serve config is an object that a build step, a test or a browser bundle can author and validate. Nothing in the [`/policy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/) entry reaches `node:http`, `node:fs` or `node:zlib`, directly or through an import.

   ```ts
   import { defineServeConfig, validateServeConfig } from '@hyperfrontend/server/policy'

   // ✅ authored and validated without the HTTP stack
   const config = defineServeConfig({ root: 'dist/site', isolation: 'require-corp' })
   validateServeConfig(config, 'serve.config.json')
   ```

4. **The root confines every path, and what is hidden answers 404.** A request path is percent-decoded once, stripped of leading separators of either kind, resolved against the normalised root and accepted only when the result is the root or sits under it. The confinement compares path text and resolves no link, so links are refused separately: no symlink at or below the root is followed. A file is served only when it is a regular file and no directory between it and the root is a link, each tested without following it; a request that names a symlink, or whose path passes through a symlinked directory, answers 404 wherever the link points, inside the root or outside it. The root itself is never tested, so a root that is a symlink, as a deploy directory often is, serves as usual. Each segment is asked whether it is a link and no real path is compared, so a spelling that differs from the one on disk only by letter case or by a Windows short name is not mistaken for a link. Dotfiles and any file named `hf-serve.config.*` are never served. That is judged by the text of the request and then by the names the file is stored under below the root, so a Windows short name, or any other spelling the volume resolves to a hidden file, answers 404 as well. Where the stored names cannot be looked up, the text of the request alone decides.

   ```ts
   import { join } from 'node:path'
   import { confineDecodedPath } from '@hyperfrontend/server'

   // ✅ null for a path that escapes, which the file step answers with 403
   const confined = confineDecodedPath('/srv/site', '/../etc/passwd')
   // ❌ the raw URL joined onto the root
   const unsafe = join('/srv/site', '/../etc/passwd')
   ```

5. **Every boundary is injectable.** File reads, file tests, stats, the lookup of a stored path, server creation and the log sink each have a production default and an override, so the whole pipeline runs against values in a spec, with no disk and no port. The stored-path lookup is the one default that is asked about an injected site: it answers nothing for a path the disk does not hold, and the rules are then matched, and what is hidden is judged, by the path as resolved.

   ```ts
   import type { ServeStepDeps } from '@hyperfrontend/server'
   import type { ResolvedServeConfig } from '@hyperfrontend/server/policy'
   import { createServeListener } from '@hyperfrontend/server'

   declare const config: ResolvedServeConfig
   declare const site: Map<string, Buffer>
   declare const stats: Map<string, ReturnType<NonNullable<ServeStepDeps['stat']>>>

   // ✅ the pipeline over an in-memory site
   const listener = createServeListener(config, {
     isFile: (filePath) => site.has(filePath),
     readFile: (filePath) => site.get(filePath) ?? Buffer.alloc(0),
     stat: (filePath) => stats.get(filePath) ?? null,
     realPath: () => null,
   })
   ```

6. **The pipeline owns the headers that describe the body.** `Content-Length`, `Content-Encoding` and the entity tag are computed from the bytes on the wire. A header rule that names one of them is skipped, in any letter case, so a plan cannot make the headers disagree with the body. `Transfer-Encoding` and [`Trailer`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Trailer) are skipped the same way, because the server frames every body itself and sends no trailer: Node.js would send the first beside the length, and refuses to write a response that carries the second. [`Connection`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Connection), `Keep-Alive`, [`Upgrade`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Upgrade) and [`TE`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/TE) are skipped as well, because whether a connection is kept is settled for each response by the server and the client, never by a path: a rule's `Connection: keep-alive` would hold open a connection whose client asked to close it, and a service refuses to write a response that carries any of the four.

7. **A declared intent cannot be undone by accident.** The fold replaces a header's whole value, so a later `Content-Security-Policy` rule would silently drop the `frame-ancestors` directive that the embedders field expanded into. The validators refuse that rule when the config loads instead of appending the directive to it: what a rule writes stays exactly what is sent.

   ```ts
   import { expandHeaderPolicy } from '@hyperfrontend/server/policy'

   // ✅ a bounded rule restates who may frame the paths it matches
   expandHeaderPolicy({
     embedders: ['https://host.example'],
     headers: [{ prefix: '/admin/', headers: { 'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'" } }],
   })
   // ❌ throws: the rule replaces the policy and names no frame-ancestors
   expandHeaderPolicy({
     embedders: ['https://host.example'],
     headers: [{ suffix: '.html', headers: { 'Content-Security-Policy': "default-src 'self'" } }],
   })
   ```

8. **A config reports all of its problems, and the first is stable.** The collecting check runs the checks in a fixed order and returns every problem with a code, a path and a sentence. The throwing validators print one line per problem, so the first line of an error is always the first problem in that order, and a tool can print the same sentences without parsing an error.

   ```ts
   import { checkServeConfig } from '@hyperfrontend/server/policy'

   // ✅ every problem at once, in a fixed order
   checkServeConfig({ port: 0, embedders: ['host.example'] }).map((issue) => issue.code)
   // ['port-invalid', 'embedder-scheme-missing']
   // ❌ fixing a config one thrown error at a time
   ```

9. **What a step gets back is always a response.** Every call into the rest of an asynchronous pipeline passes one boundary, which turns each outcome below it into a response value: a thrown [`HttpError`](https://www.hyperfrontend.dev/docs/libraries/server/#api-HttpError) is rendered as its status, any other thrown value as a 500, and a returned value that is no valid response is released and replaced by a 500. The promise never rejects. An outer step therefore decorates a failure exactly as it decorates a success, and needs no handler for one.

   ```ts
   import type { Step } from '@hyperfrontend/server'

   // ✅ decorate whatever comes back: a 401, a 413 and a 500 from below arrive as responses
   const stamp: Step = async (request, context, next) => {
     const response = await next()
     return { ...response, headers: { ...response.headers, 'X-Served-By': 'kernel' } }
   }
   // ❌ the catch never runs for a failure below, and a second call of next() throws
   const retry: Step = async (request, context, next) => {
     try {
       return await next()
     } catch {
       return next()
     }
   }
   ```

10. **The request target is canonical before any step runs.** The listener decodes each path segment once and refuses, with 400, everything that would otherwise need normalising: an encoded or doubled separator, a dot segment, a control character, a raw byte outside visible ASCII. A guard step, the router and a mounted site then read one path, so a check cannot be passed under one spelling and a route reached under another.

    ```ts
    import type { Step } from '@hyperfrontend/server'
    import { httpError } from '@hyperfrontend/server'

    // ✅ the canonical path, decoded once by the listener
    const closeAdmin: Step = (request, context, next) => {
      if (request.path.startsWith('/admin/')) throw httpError(403, 'admin-closed')
      return next()
    }
    // ❌ the raw target decoded a second time, which reads `%252e` as a dot the router never sees
    const unsafe: Step = (request, context, next) => {
      if (decodeURIComponent(request.url).startsWith('/admin/')) throw httpError(403, 'admin-closed')
      return next()
    }
    ```

11. **State travels inward as a frozen layer of the context.** A step that learns something hands it to the call that runs the rest of the pipeline, which builds a new frozen context for everything inside. The four members every context has cannot be replaced, outer steps never see what inner steps add, and the request is frozen. There is no global, no module state and no mutation, so two services in one process, or two copies of the package in one bundle, do not meet.

    ```ts
    import type { NoContext, Step } from '@hyperfrontend/server'

    interface Tenant {
      readonly tenant: string
    }

    // ✅ a typed addition, visible to everything inside this step and to nothing outside it
    const withTenant: Step<NoContext, Tenant> = (request, context, next) => next({ tenant: request.headers.host ?? '' })
    // ❌ a write to the frozen request, which throws in strict code and is typed nowhere
    const mutate: Step = (request, context, next) => {
      Object.assign(request, { tenant: request.headers.host })
      return next()
    }
    ```

12. **Of a thrown value, only a name leaves the process.** A client is sent the reason phrase of the status. An event carries a code and the error's name when that is a plain identifier, and the runner prints the name, an upper-case code and stack frames. A message is never sent and never put in an event, because parsers and argument checks quote their input. The runner prints one in a single case: ahead of the started line, where no request has been read yet.

    ```ts
    import { httpError, jsonResponse, route } from '@hyperfrontend/server'

    declare function isClosed(id: string): boolean

    // ✅ a chosen failure: the status goes to the client and the code to the request's event
    const read = route('GET', '/tickets/:id', (request) => {
      if (isClosed(request.params.id)) throw httpError(410, 'ticket-closed')
      return jsonResponse(200, { id: request.params.id })
    })
    // ❌ a message nobody will read: the client gets a bare 500 and the event says name=Error
    const lost = route('GET', '/tickets/:id', (request) => {
      throw new Error(`ticket ${request.params.id} is closed`)
    })
    ```

13. **Every timer of the package's own runs on an injected clock.** The request ceiling, the body idle bound, the stream idle bound, the bound on a response write, the shutdown grace, a route's deadline, a readiness check's timeout, each timer of the runner and every timer of a schedule (the wait between two turns, a turn's deadline, the bound of each call to its memory and its lease, and the renewals of the lease) are set through a clock that defaults to the system's, so a spec moves time by hand. The two timeouts Node.js enforces itself, for a head and an idle connection, are outside it and are tested on a real socket.

    ```ts
    import type { ServiceClock } from '@hyperfrontend/server'
    import { readiness } from '@hyperfrontend/server'

    declare const clock: ServiceClock
    declare function storeAnswers(signal: AbortSignal): Promise<boolean>

    // ✅ the timeout of a check, on a clock the spec advances
    const ready = readiness({ checks: { store: storeAnswers }, timeoutMs: 500 }, { clock })
    // ❌ a timer of its own inside a check, which no injected clock reaches
    ```

14. **Process effects live in one function.** [`startService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-startService) installs nothing on the process, keeps no state between services and never reads the environment. [`runService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-runService) is the only function that listens for signals, faults and a closed IPC channel, writes to the standard streams and ends the process, and it does each through a process object it is handed, the global one by default. A service is therefore testable whole, and a process has one place that decides its exit code.

    ```ts
    import { defineService, runService } from '@hyperfrontend/server'
    import { defineEnvironment } from '@hyperfrontend/server/environment'

    const service = defineService({
      environment: defineEnvironment({}),
      start: () => ({ close: async () => undefined }),
    })

    // ✅ the whole main of a service
    void runService(service)
    // ❌ a signal listener or waitForShutdown() beside it: two owners of one process
    ```

## Module Composition

| Module                              | Entry                                                                              | Responsibility                                                                                                                                                                                                                                                                                                                       |
| ----------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `listen.ts`                         | root                                                                               | Starts a server and resolves with the bound port, rejects with the bind error, reads the port of a listening server, closes a server                                                                                                                                                                                                 |
| `shutdown.ts`                       | root                                                                               | A promise that settles on an interrupt or terminate signal                                                                                                                                                                                                                                                                           |
| `repeated-credential.ts`            | root                                                                               | The test for a request that names a credential header Node.js keeps only the first of more than once, read from the raw header list, which both listeners refuse with 400 before any step, and the same test for a repeated host header                                                                                              |
| `static/serve-pipeline.ts`          | root                                                                               | The request, response, context and step contracts; the runner; the plain-text response; the case-insensitive header read                                                                                                                                                                                                             |
| `static/serve-steps.ts`             | root                                                                               | The method guard, the header-rules step that calls the policy entry's fold, the file step, the order the three take around compression, and the answer to a failure                                                                                                                                                                  |
| `static/served-path.ts`             | root                                                                               | The lookup of the path a file system stores a path under, and where a served file is stored: its root-relative path, which header rules and the hidden-file check read, and its whole path, which the compression cache keeps; looked up once per request                                                                            |
| `static/serve-compression.ts`       | root                                                                               | Encoding negotiation and the compression step with its cache                                                                                                                                                                                                                                                                         |
| `static/static-handler.ts`          | root                                                                               | The content-type table, request-path parsing and decoding, root confinement, the directory redirect location, and the single-root handler                                                                                                                                                                                            |
| `static/static-serve.ts`            | root                                                                               | The listener that runs the pipeline and writes its response, and the server handle with its root URL and teardown                                                                                                                                                                                                                    |
| `policy/serve-types.ts`             | [`/policy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/)           | The authoring shape of a serve config, of one header rule and of a preset's scope, the header policy subset, and the identity helper that types a config                                                                                                                                                                             |
| `policy/serve-config.ts`            | [`/policy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/)           | The resolved plan the pipeline reads, the check that collects every problem of a config, the validators that throw them, and the isolation expansion                                                                                                                                                                                 |
| `policy/issues.ts`                  | [`/policy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/)           | The shape and the codes of a reported problem, and the helper that turns problems into one error                                                                                                                                                                                                                                     |
| `policy/source.ts`                  | [`/policy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/)           | The host-source grammar the two policy fields share, and the test for a source that permits every origin                                                                                                                                                                                                                             |
| `policy/embedders.ts`               | [`/policy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/)           | The embedders check, the `frame-ancestors` writer, and the rule the field expands into                                                                                                                                                                                                                                               |
| `policy/permissions-policy.ts`      | [`/policy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/)           | The permissions-policy check and the rule the field expands into                                                                                                                                                                                                                                                                     |
| `policy/content-security-policy.ts` | [`/policy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/)           | The whole-policy preset, and the reader of the `frame-ancestors` lists a header value declares                                                                                                                                                                                                                                       |
| `policy/presets.ts`                 | [`/policy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/)           | The single-header presets: content type options, referrer policy, transport security, immutable assets, scoped isolation                                                                                                                                                                                                             |
| `policy/scope.ts`                   | [`/policy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/)           | The check of a preset's scope, the builder of a rule bounded by one, and the test for bounds that exclude no path                                                                                                                                                                                                                    |
| `policy/interplay.ts`               | [`/policy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/)           | The check of the two policy fields, and of authored rules that drop or contradict the declared embedders                                                                                                                                                                                                                             |
| `policy/expand.ts`                  | [`/policy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/)           | The expansion of the policy fields into ordered rules, and the fold of ordered rules over one path's headers                                                                                                                                                                                                                         |
| `service/contract.ts`               | root                                                                               | The types of the asynchronous contract: request, response, body, context, step, handler and the call that runs the rest of a pipeline                                                                                                                                                                                                |
| `service/clock.ts`                  | root                                                                               | The clock every timer of the package's own goes through, its system default, and the longest delay one timer holds                                                                                                                                                                                                                   |
| `service/http-error.ts`             | root                                                                               | A failure a step chose: its builder, the test that recognises one across copies of the package, and its rendering as a response                                                                                                                                                                                                      |
| `service/headers.ts`                | root                                                                               | The header rules a response must keep, and the two edits steps make: setting a header under one spelling and appending to the variance list                                                                                                                                                                                          |
| `service/responses.ts`              | root                                                                               | The JSON response                                                                                                                                                                                                                                                                                                                    |
| `service/response-check.ts`         | root                                                                               | What makes a value a response, when a stream body is no longer fresh, the error listener every held stream gets, and the release of a body                                                                                                                                                                                           |
| `service/request-target.ts`         | root                                                                               | The canonical path of a request target, or its refusal, and the read-only view of the query                                                                                                                                                                                                                                          |
| `service/request-body.ts`           | root                                                                               | The lazy body: the buffered read with its memo, the JSON read, the stream, the byte limits and the interim response a waiting client is sent; beside it the kernel's control, which says whether the kernel waits on the client for the body and how many such waits began, and discards a body still unread when a stream answers   |
| `service/request-framing.ts`        | root                                                                               | The refusal of a transfer coding Node.js would pass on unframed, and of chunked framing on HTTP/1.0                                                                                                                                                                                                                                  |
| `service/client-address.ts`         | root                                                                               | The address a request came from, by a count of trusted hops or a function that chooses one per request, and the failure of that function                                                                                                                                                                                             |
| `service/request-function.ts`       | root                                                                               | The type of the HTTP client call the identity and forward entries make; exported from no entry                                                                                                                                                                                                                                       |
| `service/body-readers.ts`           | root                                                                               | The readers under the body: the listeners a read keeps until the request or the exchange ends, the buffered read under a cap, the stream with backpressure, and a stream handed out already failed                                                                                                                                   |
| `service/pipeline.ts`               | root                                                                               | The boundary around every call inward, the frozen context layers, the runner of a step list, and the two combinators that carry context in the types                                                                                                                                                                                 |
| `service/events.ts`                 | root                                                                               | The request, failure and turn events, the check of an annotation, the name an error is logged under, the guarded call of a sink, and the one-line format                                                                                                                                                                             |
| `service/exchange.ts`               | root                                                                               | One request and its response: the frozen request and context, the receiver of a route's bounds on the context and the bounds in force, the outcome that is set once, the end that is handled once, and the request event                                                                                                             |
| `service/response-writer.ts`        | root                                                                               | Writing one response: the head, a buffer in slices, a stream chunk by chunk with its source's silence bounded, the discard of an unread body before a stream, a stream's [`HttpError`](https://www.hyperfrontend.dev/docs/libraries/server/#api-HttpError) before its first byte rendered as its own status, and the last-resort 500 |
| `service/response-wait.ts`          | root                                                                               | The wait for the client to take bytes or for the response to be flushed, bounded per wait                                                                                                                                                                                                                                            |
| `service/linger.ts`                 | root                                                                               | The held end of an answer written while its request is still arriving: the rest of the request is dropped, and the response ends when the request completes, the connection closes or the linger bound passes                                                                                                                        |
| `service/stream-idle.ts`            | root                                                                               | The timer on a stream body's silence, which starts again rather than cut while the kernel waits on the client for the request body                                                                                                                                                                                                   |
| `service/connections.ts`            | root                                                                               | The registry of sockets and of the exchanges on each, the classification of client errors, the cut of a request the kernel's own clock found late, which shares the answer and the once-per-connection report with Node's errors, and the drain                                                                                      |
| `service/route-bounds.ts`           | root                                                                               | The registered symbol a router and a listener of any two copies meet on, the sending of a route's bounds at dispatch, and the receiver's reading of them; exported from no entry                                                                                                                                                     |
| `service/body-state.ts`             | root                                                                               | The registered symbol of the member each body carries that says whether a reader took it, and its reading, which a forward step asks before it dials; exported from no entry                                                                                                                                                         |
| `service/request-ceiling.ts`        | root                                                                               | The ceiling on receiving a whole request, armed one microtask after its event for a request still unfinished, and replaced by a route's                                                                                                                                                                                              |
| `service/body-idle.ts`              | root                                                                               | The bound on each silence of the client while the kernel waits on it for a body, which starts again for a response queued behind an earlier one                                                                                                                                                                                      |
| `service/listener.ts`               | root                                                                               | The flow of one exchange, from the event of Node.js to the written response: the exchange and its two request watches made inside the event, the pipeline started one microtask later, and the 417 of an unknown expectation                                                                                                         |
| `service/service-options.ts`        | root                                                                               | The defaults of a service, the request ceiling and the two idle bounds among them, and the check that names every invalid option at once                                                                                                                                                                                             |
| `service/option-checks.ts`          | root                                                                               | The construction check of a function that takes options: one `TypeError`, a line per problem, and a member that is no option refused by its name; exported from no entry                                                                                                                                                             |
| `service/service.ts`                | root                                                                               | The server, its listeners and its bind, and the handle with its root URL and its idempotent close                                                                                                                                                                                                                                    |
| `service/route-pattern.ts`          | root                                                                               | The pattern grammar, matching against path segments, precedence, and the params type derived from a pattern literal                                                                                                                                                                                                                  |
| `service/router.ts`                 | root                                                                               | The route table: its construction check, dispatch by path then method, the 405 with its allowed methods, a route's deadline, and the bounds a route sends to its exchange at dispatch                                                                                                                                                |
| `service/route-methods.ts`          | root                                                                               | The methods a route may name, and the check that this Node.js parses one                                                                                                                                                                                                                                                             |
| `service/health.ts`                 | root                                                                               | The liveness step, and the readiness step with its shared, timed runs                                                                                                                                                                                                                                                                |
| `service/cors.ts`                   | root                                                                               | The preflight answer and the marking of every other response                                                                                                                                                                                                                                                                         |
| `service/origins.ts`                | root                                                                               | The origin grammar a cors step's origins and the environment entry's origin readers share: the test of a serialised origin, and the origin pattern with its one `*`; exported from no entry                                                                                                                                          |
| `service/header-rules.ts`           | root                                                                               | The policy entry's fold applied to every response a pipeline produces, with the `Cache-Control` of a response that refuses a shared cache never loosened by a rule                                                                                                                                                                   |
| `service/static-files.ts`           | root                                                                               | The static pipeline mounted as a terminal step                                                                                                                                                                                                                                                                                       |
| `service/retry.ts`                  | root                                                                               | The retry policy a scheduled turn and a queued job share: its check, its defaults, and the wait after each failed attempt                                                                                                                                                                                                            |
| `service/schedule-contract.ts`      | root                                                                               | The two interfaces a store implements for a schedule: the memory of its last completed turn, and the lease                                                                                                                                                                                                                           |
| `service/schedule-options.ts`       | root                                                                               | The types of a schedule, the check that names every invalid option at once, the defaults, and the bounds of a call                                                                                                                                                                                                                   |
| `service/schedule-wait.ts`          | root                                                                               | A wait chained over timers that can be cut, a call to a memory or a lease bounded on the clock, and what is believed of a record                                                                                                                                                                                                     |
| `service/schedule-turn.ts`          | root                                                                               | One turn: its signal and the three reasons it aborts with, its deadline, its annotations, its outcome set once, and its event                                                                                                                                                                                                        |
| `service/schedule-lease.ts`         | root                                                                               | One schedule's hold on its lease: the acquire, the renewals, the timer at which the lease runs out, the loss, and the release                                                                                                                                                                                                        |
| `service/schedule.ts`               | root                                                                               | The schedule: its cycle with and without a lease, the retry sequence, and the close                                                                                                                                                                                                                                                  |
| `service/run.ts`                    | root                                                                               | The runner: the phases of a process, its listeners, its single pending timer, and the exit                                                                                                                                                                                                                                           |
| `service/run-contract.ts`           | root                                                                               | Declarations only: the service definition, what a start function receives and resolves to, the process as the runner uses it, and the runner's boundaries                                                                                                                                                                            |
| `service/run-sink.ts`               | root                                                                               | The opening of a definition's sink, and the guard around every call of it                                                                                                                                                                                                                                                            |
| `service/run-definition.ts`         | root                                                                               | The check of a service definition and of what a start function resolved, and the runner's constants                                                                                                                                                                                                                                  |
| `service/run-lines.ts`              | root                                                                               | Every line and block the runner writes, and what is taken from a thrown value: name, code, frames and, while booting, the message                                                                                                                                                                                                    |
| `service/run-build.ts`              | root                                                                               | The build protocol: the seal a build tool takes, the stamp a built main leaves, the release check, the immutable digest and the deep freeze                                                                                                                                                                                          |
| `forward/upstream-check.ts`         | [`/forward`](https://www.hyperfrontend.dev/docs/libraries/server/forward/)         | The upstream's shape, the check that lists every issue with its code, and the rules for a host name and for plain HTTP                                                                                                                                                                                                               |
| `forward/forward-headers.ts`        | [`/forward`](https://www.hyperfrontend.dev/docs/libraries/server/forward/)         | The two header translations: the request's headers for the upstream, and the upstream's for the answer                                                                                                                                                                                                                               |
| `forward/upstream-pool.ts`          | [`/forward`](https://www.hyperfrontend.dev/docs/libraries/server/forward/)         | The agent of a step that pools, its idle close on the clock, and the upstream's keep-alive hint                                                                                                                                                                                                                                      |
| `forward/forward.ts`                | [`/forward`](https://www.hyperfrontend.dev/docs/libraries/server/forward/)         | The forward step: the call, the framing, the claim of the body, the timer on the upstream, the answer and the annotations                                                                                                                                                                                                            |
| `forward/by-host.ts`                | [`/forward`](https://www.hyperfrontend.dev/docs/libraries/server/forward/)         | The host table, its check and the reading of a request's host                                                                                                                                                                                                                                                                        |
| `environment/contract.ts`           | [`/environment`](https://www.hyperfrontend.dev/docs/libraries/server/environment/) | A variable, required or optional; the declaration and its construction check; the check and the load of an environment                                                                                                                                                                                                               |
| `environment/readers.ts`            | [`/environment`](https://www.hyperfrontend.dev/docs/libraries/server/environment/) | The reader contract, the eight readers, and the parse of a URL a service may be pointed at, which the identity entry runs as well                                                                                                                                                                                                    |
| `environment/secret.ts`             | [`/environment`](https://www.hyperfrontend.dev/docs/libraries/server/environment/) | The wrapper that holds a secret's text and prints as a mask                                                                                                                                                                                                                                                                          |
| `identity/types.ts`                 | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The types more than one module names: the principal, an authenticator's readings, the identity step and its refusal, a verifier's verdicts, a session and its readings, the key ring, the relying party and the injectable boundary. Declarations only                                                                               |
| `identity/principal.ts`             | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The check that makes a principal of what an authenticator returned, the two keys that name a caller and a credential, and the principal without its roles                                                                                                                                                                            |
| `identity/options.ts`               | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The rules several construction checks of the entry share: a name, a key id, a list of fixed values, a list of origins, a return path and a wall clock                                                                                                                                                                                |
| `identity/issuer.ts`                | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The rules of an issuer and of a provider's URL, which is the environment entry's URL rule with a fragment refused as well, and the reader of an issuer from the environment                                                                                                                                                          |
| `identity/encoding.ts`              | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | Canonical base64url both ways, strict base64 and UTF-8, the parse of a JSON object, the deep freeze of a JSON value and form encoding                                                                                                                                                                                                |
| `identity/crypto.ts`                | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The only module that imports the cryptography library and `node:crypto`: the digest and its constant-time compare, key derivation, the MAC, sealing and opening bytes, the import of a checked key, signature verification, random bytes and ids                                                                                     |
| `identity/key-ring.ts`              | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The reader of a key ring from one variable, the ring value that prints as a mask, and the check that holds a ring built by hand to the reader's rule                                                                                                                                                                                 |
| `identity/sealed.ts`                | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | Format 1 of a sealed value: a session, encrypted or signed, and a sign-in flow, each bound to the name of its cookie and the id of its key                                                                                                                                                                                           |
| `identity/cookies.ts`               | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | Reading one cookie by name, writing a line and the line that clears it, the name of a line and the size test                                                                                                                                                                                                                         |
| `identity/http-fetch.ts`            | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The default HTTP client: one request over `node:https` or `node:http`, with no redirect, no shared agent, a deadline and a size bound                                                                                                                                                                                                |
| `identity/authorization-header.ts`  | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The split of an authorization header into its scheme and its credentials                                                                                                                                                                                                                                                             |
| `identity/lookups.ts`               | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The one rule for a function a service supplies: its own failure passes through, any other throw is reported and becomes a 503, and a value of the wrong shape a 500                                                                                                                                                                  |
| `identity/remote-document.ts`       | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The cache of a JSON document fetched from a provider: its cooldown, its refresh beside a request, its longest stale use and the single fetch in flight                                                                                                                                                                               |
| `identity/jws.ts`                   | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The split of a compact signed token and the rules of its header and payload, under a length limit                                                                                                                                                                                                                                    |
| `identity/claims.ts`                | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The checks of a token's times and audience, and the id a bearer credential is known by                                                                                                                                                                                                                                               |
| `identity/jwk.ts`                   | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | Accepting and importing one public key: RSA of 2048 to 4096 bits, or P-256                                                                                                                                                                                                                                                           |
| `identity/jwks.ts`                  | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | A key set on the document cache: accepting a set, choosing a key, and the one fetch for a key id the set lacks                                                                                                                                                                                                                       |
| `identity/token-verifier.ts`        | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The verifier of signed tokens: its options and their check, the order of its checks, and the mapping of claims to a caller                                                                                                                                                                                                           |
| `identity/pinned-claims.ts`         | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The mapper of a token's claims that grants a caller to exact claim values, under a longest token lifetime                                                                                                                                                                                                                            |
| `identity/bearer-token.ts`          | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The authenticator for a signed token in the authorization header                                                                                                                                                                                                                                                                     |
| `identity/service-key.ts`           | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The authenticator for a service key: its options, the digests it keeps, and the compare against every key                                                                                                                                                                                                                            |
| `identity/registry-token.ts`        | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The authenticator for a token of a service's own registry: its grammar, its two schemes, the two lookups and the refusal of a Basic credential a browser sent                                                                                                                                                                        |
| `identity/forwarded-format.ts`      | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | Version 1 of a forwarded principal: its header name, writing a value, its size bound, its MAC, and the checks of a value read                                                                                                                                                                                                        |
| `identity/principal-forwarder.ts`   | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The signer a gateway forwards a caller with                                                                                                                                                                                                                                                                                          |
| `identity/forwarded-principal.ts`   | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The authenticator for a forwarded principal: that it stands alone, and its single use with a store                                                                                                                                                                                                                                   |
| `identity/identity-step.ts`         | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The two identity steps: their construction check, and the order in which authenticators are asked and a caller is decided                                                                                                                                                                                                            |
| `identity/step-cookies.ts`          | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The merge of the cookies a step collected into a response, the removal of every header that gives that response a lifetime, and the `Cache-Control: private` of an answer to a caller that is silent on caching                                                                                                                      |
| `identity/refuse.ts`                | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The refusal that belongs to an identity step, and the challenge of its 401                                                                                                                                                                                                                                                           |
| `identity/caller-checks.ts`         | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The three checks behind an identity step: a role, a scope, and the origin of a session credential                                                                                                                                                                                                                                    |
| `identity/session-options.ts`       | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The options of cookie sessions, their defaults and their check                                                                                                                                                                                                                                                                       |
| `identity/sessions.ts`              | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | Cookie sessions: issuing one, sealing it again with new roles, and the line that clears it                                                                                                                                                                                                                                           |
| `identity/session-read.ts`          | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | Reading a session off a request: the cookie, the seal, the three lifetimes, then revocation                                                                                                                                                                                                                                          |
| `identity/session-revocation.ts`    | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | Revocation of one session and of every session of a caller: the keys written to the store, and the two reads                                                                                                                                                                                                                         |
| `identity/session-cookie.ts`        | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The authenticator for a session cookie, and what a due rotation does                                                                                                                                                                                                                                                                 |
| `identity/discovery.ts`             | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The metadata of a provider on the document cache, and the rules a document must pass                                                                                                                                                                                                                                                 |
| `identity/flow.ts`                  | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | A sign-in flow: its state, nonce and PKCE verifier, the sealed payload and the authorization URL                                                                                                                                                                                                                                     |
| `identity/token-exchange.ts`        | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The request to the token endpoint and the reading of its answer                                                                                                                                                                                                                                                                      |
| `identity/id-token.ts`              | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The checks of an id token on top of those of a signed token: its issuer, audience, authorised party and nonce                                                                                                                                                                                                                        |
| `identity/provider.ts`              | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The relying party for one provider: its options and their check, the start of a sign-in and its completion                                                                                                                                                                                                                           |
| `identity/session-routes.ts`        | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The three session routes: their options and their check, and the sign-in and sign-out handlers                                                                                                                                                                                                                                       |
| `identity/session-callback.ts`      | [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)       | The callback handler: the admission of a caller, the new session, and its two answers                                                                                                                                                                                                                                                |
| `lines/ship.ts`                     | [`/lines`](https://www.hyperfrontend.dev/docs/libraries/server/lines/)             | The sink's contract and the shipper: its check of options, the fitting of a line, the calls, the retries and the flush                                                                                                                                                                                                               |
| `lines/key.ts`                      | [`/lines`](https://www.hyperfrontend.dev/docs/libraries/server/lines/)             | The rule of a writer's key                                                                                                                                                                                                                                                                                                           |
| `lines/queue.ts`                    | [`/lines`](https://www.hyperfrontend.dev/docs/libraries/server/lines/)             | The queue between two calls: its bounds, what leaves past them, and the body of a call                                                                                                                                                                                                                                               |
| `lines/variables.ts`                | [`/lines`](https://www.hyperfrontend.dev/docs/libraries/server/lines/)             | The two variables, and the reader of a writer's key                                                                                                                                                                                                                                                                                  |
| `lines/open.ts`                     | [`/lines`](https://www.hyperfrontend.dev/docs/libraries/server/lines/)             | The sink of a service whose variables are both set                                                                                                                                                                                                                                                                                   |
| `manifest/release-format.ts`        | [`/manifest`](https://www.hyperfrontend.dev/docs/libraries/server/manifest/)       | Schema 1 of the release manifest: its types, its validator, its canonical serialisation and its parser. It imports no Node.js built-in                                                                                                                                                                                               |
| `manifest/release-files.ts`         | [`/manifest`](https://www.hyperfrontend.dev/docs/libraries/server/manifest/)       | The walk that indexes a directory, the verification of a directory against a manifest, the digest, and the injectable file access behind them                                                                                                                                                                                        |
| `shield/address.ts`                 | [`/shield`](https://www.hyperfrontend.dev/docs/libraries/server/shield/)           | The parse of an address and a range, the range a client is judged by, and the test for a public address                                                                                                                                                                                                                              |
| `shield/signatures.ts`              | [`/shield`](https://www.hyperfrontend.dev/docs/libraries/server/shield/)           | The paths only a scanner asks for, and the lookup of one                                                                                                                                                                                                                                                                             |
| `shield/reasons.ts`                 | [`/shield`](https://www.hyperfrontend.dev/docs/libraries/server/shield/)           | The reason codes, the catalog a service extends, and the policy that dates an exclusion                                                                                                                                                                                                                                              |
| `shield/exclusions.ts`              | [`/shield`](https://www.hyperfrontend.dev/docs/libraries/server/shield/)           | An exclusion and its causes, the snapshot a shield answers, the lookup by address, and the sentence that describes one                                                                                                                                                                                                               |
| `shield/shield.ts`                  | [`/shield`](https://www.hyperfrontend.dev/docs/libraries/server/shield/)           | The shield's contract, the exclusions a process holds itself, and the shield kept in the process                                                                                                                                                                                                                                     |
| `shield/connect.ts`                 | [`/shield`](https://www.hyperfrontend.dev/docs/libraries/server/shield/)           | The connection to a central shield: the polled list, the offences sent to it, and what it reports                                                                                                                                                                                                                                    |
| `shield/key.ts`                     | [`/shield`](https://www.hyperfrontend.dev/docs/libraries/server/shield/)           | The rule of a service's key, which the variables and the connection share                                                                                                                                                                                                                                                            |
| `shield/variables.ts`               | [`/shield`](https://www.hyperfrontend.dev/docs/libraries/server/shield/)           | The two variables of a connection                                                                                                                                                                                                                                                                                                    |
| `shield/open.ts`                    | [`/shield`](https://www.hyperfrontend.dev/docs/libraries/server/shield/)           | The connected shield of a service whose variables are both set, and otherwise one in the process                                                                                                                                                                                                                                     |
| `shield/steps.ts`                   | [`/shield`](https://www.hyperfrontend.dev/docs/libraries/server/shield/)           | The step that refuses excluded clients, the tripwire, and the report of refusals around a rate limit                                                                                                                                                                                                                                 |

The modules of the two store entries:

| Module                            | Entry                                                                                | Responsibility                                                                                                                                                                                                       |
| --------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `store/contract.ts`               | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | Declarations only: the five interfaces, every record, query, page and option type of theirs, and the text store                                                                                                      |
| `store/store-error.ts`            | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | The eleven codes with their statuses and headers, the function that builds a store error and the guard that recognises one across copies of the package                                                              |
| `store/rules.ts`                  | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | The rule of every argument as a function that answers a code or nothing, the option checks the factories share, the copy and the compare of bytes, the JSON text of a value within a bound, and the hash of a tenant |
| `store/built-in-support.ts`       | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | What the built-ins share: the rejection for the first problem found, the mapping of a file system failure to a code, and the merge of a caller's partial file access with the default one                            |
| `store/helper-support.ts`         | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | What the helpers share: the check of the store and of the tenant given at construction, and text to bytes and back within visible ASCII                                                                              |
| `store/kv-memory.ts`              | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | The key-value store in memory: expiry on its clock, the four forms of a compare-and-set, the bound and the purge on a write                                                                                          |
| `store/expiry-heap.ts`            | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | The expiries of the key-value store in memory as a binary heap, so that a purge takes out what fell due without a pass over the entries                                                                              |
| `store/audit-entry.ts`            | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | The check and the copy of an entry down to the six values of an actor, the check of a query and the match of a record against one: shared by the memory, file and SQLite logs                                        |
| `store/audit-memory.ts`           | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | The audit log in memory, bounded per tenant and in tenants                                                                                                                                                           |
| `store/audit-file-index.ts`       | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | One tenant's file as a reader sees it: the catch-up, the rule that accepts a line, the offsets of the accepted records and a page read through them                                                                  |
| `store/audit-file.ts`             | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | The audit log on JSON lines files: the append without a lock, and the default file access                                                                                                                            |
| `store/blob-body.ts`              | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | Reading a body through a hash and a bound into a sink, and collecting a stream within a limit                                                                                                                        |
| `store/blob-memory.ts`            | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | The blob store in memory, with its two bounds                                                                                                                                                                        |
| `store/blob-files.ts`             | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | The default file access of the directory store, the placement by hard link or rename among it, and the merge of a caller's partial set                                                                               |
| `store/blob-directory.ts`         | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | The blob store in a directory: the temporary file, the verification, the placement, the listing by shard, and the removal of what a killed process left                                                              |
| `store/metadata-memory.ts`        | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | The metadata store in memory: versions, the write against the version that was read, and the listing by prefix                                                                                                       |
| `store/metadata-collection.ts`    | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | A collection bound to a guard that checks every document read and written                                                                                                                                            |
| `store/jobs-job.ts`               | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | The checks of a queue's options, of an enqueue, of a lease and of a job handed back, the copy of a leased job and the backoff: shared with the SQLite queue                                                          |
| `store/jobs-memory.ts`            | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | The job queue in memory: the lease, the delivery that fences a job, completion, retry and death                                                                                                                      |
| `store/rate-limit.ts`             | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | The rate limit step: its options and their check, the turns of one subject, the bucket, and what an outage of its store does                                                                                         |
| `store/line-store.ts`             | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | The interface of a store of lines, and the rules of its arguments                                                                                                                                                    |
| `store/line-memory.ts`            | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | The store of lines in memory                                                                                                                                                                                         |
| `store/lease.ts`                  | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | A schedule's lease on a key-value store                                                                                                                                                                              |
| `store/schedule-memory.ts`        | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | A schedule's memory on a key-value store                                                                                                                                                                             |
| `store/text-store.ts`             | [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | A key-value store bound to one tenant and to text, the shape the identity entry takes as its store                                                                                                                   |
| `store/sqlite/driver.ts`          | [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) | The structural types of the engine, its lookup on the running Node.js, the floor check and its sentence, and the error of an open with its five codes                                                                |
| `store/sqlite/schema.ts`          | [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) | The application id and the ordered migration scripts                                                                                                                                                                 |
| `store/sqlite/open.ts`            | [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) | The open of a file: the check that it is the stores' own, the repeated journal statement, the floor of the busy timeout, and the close before a throw                                                                |
| `store/sqlite/database.ts`        | [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) | The migration, the statement cache, the transaction, the mapping of what the engine throws to a store error, the closed flag and the close                                                                           |
| `store/sqlite/options.ts`         | [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) | The options of the stores, their defaults and their check                                                                                                                                                            |
| `store/sqlite/kv-sqlite.ts`       | [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) | The key-value store over a database                                                                                                                                                                                  |
| `store/sqlite/audit-sqlite.ts`    | [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) | The audit log over a database, with its query builder and the index a read names                                                                                                                                     |
| `store/sqlite/metadata-sqlite.ts` | [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) | The metadata store over a database                                                                                                                                                                                   |
| `store/sqlite/jobs-sqlite.ts`     | [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) | The job queue over a database: the lease, the statements that hand a job back and mark one dead, and the job whose stored payload does not parse                                                                     |
| `store/sqlite/lines-schema.ts`    | [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) | The application id and the migration scripts of a file of lines                                                                                                                                                      |
| `store/sqlite/lines-sqlite.ts`    | [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) | The store of lines: its options, its open, the statement of a query, and the trim in batches                                                                                                                         |
| `store/sqlite/maintenance.ts`     | [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) | The turns of the sweep and the reaper, the batch loop, and the filter in front of a service's sink                                                                                                                   |
| `store/sqlite/stores.ts`          | [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) | The assembly of the four stores on one handle, the two maintenance schedules, the backup and the order of the close                                                                                                  |

The static and service directories are not entries of their own: the root entry owns them and exports their public names. Within the policy entry, the modules that check a field do not import the config validators, so the validators and the expansion can both build on them without a cycle. The runner modules are the only ones of the service directory that reach into the environment entry and the lines entry, for types, and into the manifest entry, for the release check. Within the identity entry one module imports the cryptography library and `node:crypto`, one makes a request, and the module of types holds declarations only. Within the store entry the contract module holds declarations only, the two support modules and the rules are what every built-in and helper is written with, and no module reaches the SQLite directory; within that directory one module looks the engine up and one maps what it throws.

## Data Flow

### One exchange of a service

An exchange is one request and its response. It starts at the request event of Node.js and ends at the first of two events, the close of the response and the close of its socket; the end is handled once. A POST that a route answers with JSON, through the listener that [`startService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-startService) installs:

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
sequenceDiagram
    participant Client
    participant Node as Node.js server
    participant Listener as listener
    participant Exchange as exchange
    participant Registry as connection registry
    participant Pipeline as pipeline
    participant Writer as response writer
    participant Sink as event sink

    Client->>Node: POST /tickets, head
    Node->>Listener: request event
    Listener->>Exchange: create: canonical target, frozen request and context
    Listener->>Registry: enter the exchange under its socket
    Listener->>Exchange: watch the request ceiling and the body idle bound
    Listener->>Pipeline: one microtask later, run the steps behind the boundary
    Pipeline->>Pipeline: outermost step first, each inner call behind the same boundary
    Pipeline->>Exchange: the handler reads the body, under its limit
    Exchange-->>Pipeline: the bytes, or a thrown 413, 415 or 400
    Pipeline-->>Listener: one response value, for every outcome
    Listener->>Writer: write, at least one microtask after the event
    Writer->>Client: head, then the body in slices, each wait for the client bounded
    Writer->>Exchange: outcome sent, at the finish of the response
    Exchange->>Sink: one request event, at the end of the exchange
    Exchange->>Registry: leave, and a draining connection closes after its last exchange
```

No step runs inside Node's event. The exchange, its listeners on the request, the response and the socket, and its two request watches are made inside the event, and the pipeline starts one microtask later. A spawn that fails, and a stream destroyed with its error, report through `process.nextTick`; Node.js runs every microtask queued during a drain before the next such callback, so with every step inside a microtask the boundary holds a stream a handler returns, and listens for its error, before a failure the handler's synchronous part scheduled can reach it, for a handler that returns without crossing a macrotask, sync or `async`, behind any number of boundaries. A handler that awaits across a macrotask before it returns, or whose promise is settled inside a timer or event callback that also scheduled the failure, is out of reach: a stream something else can destroy with an error before the kernel holds it carries an error listener of its own from its creation. Between the event and the first step there is only the microtask queue, so no I/O and no timer comes between them, and no step can tell.

The write is later still. Inside the event Node.js does not yet know whether the request was received completely, and the head says whether the connection is kept, so an answer written there would close a connection it has no reason to close.

A connection may carry several exchanges at once. Node.js parses pipelined requests and starts the second while the first is still running, and writes their responses in the order the requests arrived. A protocol error on the connection ends every exchange on it.

### The request target

The listener makes the target canonical once, before any step. A target that does not start with a slash is refused, and so is one that holds any character outside visible ASCII, checked on the whole target before anything is decoded. The part before the first question mark is split on slashes and each segment is decoded once. A segment is refused when its encoding is malformed or is not UTF-8, when it decodes to a dot segment or holds a slash, a backslash, a control character, a line or paragraph separator or a bidirectional control, or when it is empty anywhere but at the end. The path a step reads is the decoded segments joined again, with a trailing slash kept: `/a/` and `/a` are different paths.

A refused target is answered 400 through the same boundary and writer as any response, and no step runs. The raw target stays on the request beside the canonical path, and the query is read through a view that never fails.

Nothing is normalised, so a client percent-encodes, as browsers do, and a name that holds a slash is two params or a wildcard. A site mounted with [`staticFiles`](https://www.hyperfrontend.dev/docs/libraries/server/#api-staticFiles) therefore refuses spellings the static server alone resolves. It still redirects a directory to its slashed form, which the router never does.

### A repeated credential

Node.js keeps the first [`Authorization`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Authorization) header of a request and drops every repeat, and it treats `Proxy-Authorization` the same way. The header object a step reads then shows one credential where the client sent two, and a proxy in front that reads the last one has judged a different credential than the step. The listener therefore reads the raw header list of the request: one that names either header more than once, in any letter case, is answered 400 with the failure code `repeated-credential`, through the same boundary and writer as a refused target, and no step runs. Its request event carries the path, since the target itself was accepted.

Only these two headers need the refusal. Node.js joins a repeated [`Cookie`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Cookie) with `; ` and a repeat of any other header a credential travels in, such as `X-Api-Key`, with `, `, so the repeat shows in the value a step reads and is refused there by whoever reads it, as the identity entry does. The static server refuses the same requests before its first step, a custom one included, with a 400 that carries the header rules of the path.

### Other refusals before any step

After the repeated credential the listener refuses four more requests the same way, through the boundary and the writer, with no step run, in this order:

| Request                                                             | Answer | Failure code                  |
| ------------------------------------------------------------------- | ------ | ----------------------------- |
| A host header named more than once, in any letter case              | 400    | `repeated-host`               |
| A transfer coding other than chunked alone, such as `gzip, chunked` | 501    | `unsupported-transfer-coding` |
| Chunked framing on an HTTP/1.0 request                              | 400    | `malformed-framing`           |
| A request the service's trusted-hops function failed on             | 500    | `trusted-hops-invalid`        |

Node.js keeps the first host header and drops the repeats, so a step that chooses by host and a proxy that read the last one would judge different hosts. It de-chunks `gzip, chunked` and leaves the body gzip-coded, so a step that passes the body on would pass a framing nobody stated. How a trusted-hops function fails is described with [the client's address](#the-clients-address); a request an earlier refusal answers carries that refusal's code alone.

### The boundary

Every call into the rest of a pipeline, the listener's call of the outermost step included, resolves with a response:

| What happened below                                                                                                              | What the caller gets                                                                                                                | What is recorded                                                                |
| -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| A valid response was returned                                                                                                    | That response                                                                                                                       | Nothing                                                                         |
| An [`HttpError`](https://www.hyperfrontend.dev/docs/libraries/server/#api-HttpError) was thrown                                  | Its status, its headers after the plain-text content type and `Cache-Control: no-store`, and the status's reason phrase as the body | The code, as the failure annotation of the request's event                      |
| Anything else was thrown                                                                                                         | A 500 rendered the same way                                                                                                         | The failure annotation, and a failure event `step-failed` with the error's name |
| A value that is no valid response was returned                                                                                   | The same 500; a stream body it held is destroyed                                                                                    | The annotation, and a failure event `invalid-response`                          |
| A stream body that failed with an [`HttpError`](https://www.hyperfrontend.dev/docs/libraries/server/#api-HttpError) was returned | That failure, rendered as a thrown one is; the stream is destroyed                                                                  | The code, as the failure annotation                                             |
| Any other stream body that is no longer fresh was returned                                                                       | The same 500; the stream is destroyed                                                                                               | The annotation, and a failure event `stream-failed`                             |

Nothing is reported once the exchange's signal has aborted: a handler that honours the signal rejects when the client leaves, and that is the end of the exchange, not a fault. The call may be made once per step invocation; a second call runs nothing and throws into the step that made it. A step that fails after the call has dropped the response it was given, so the boundary destroys that response's stream body. Past the last step, a pipeline answers 404.

A valid response has a status from 200 to 599, a plain object of headers whose names and values Node.js accepts, no header under two spellings, none of the headers that frame a connection, a well-formed length when one is given, cookies that are non-empty strings, and a body that is nothing, a buffer or a readable stream. A stream is fresh when it has not been read, ended, destroyed or failed.

### The request body

Nothing is read, and a client that sent `Expect: 100-continue` is told nothing, until a reader is called. A request queued behind an earlier response on its connection is told when its response gets the socket, and not at all if its head was written first; Node.js then closes the connection after that response. The buffered read starts once, with the limit of its first call, and its outcome is kept: a second caller gets the same bytes, so a signature check and a parser read one body. A declared length above the limit is refused without reading a byte. A count that passes the limit stops the read and pauses the request; the request is never destroyed, since that would destroy the socket and the 413 with it. A read that the exchange's end or the client cuts short rejects, and every promise a reader returns has a rejection handler of the package's own, so a read that a handler started and dropped cannot become an unhandled rejection.

The stream reader is single use and exclusive with the buffered one. It yields the bytes as sent, with backpressure, and is destroyed with the failure when the limit is passed or the read is cut short. The kernel asks the client for bytes only once the stream's consumer has asked for data, and pauses the request while the stream's buffer is full.

A body still unread when the writer starts a stream is discarded: the request is resumed and each chunk dropped as it arrives, as Node.js does itself once a response finishes, so the request completes whenever the client finishes sending, for every size. Without it, whether a body nobody reads completes depends on how much of it Node.js buffers before it stops reading the socket (64 KiB on 22 and 24, 1 MiB on neither), and the kernel could not tell an unread body from one still arriving. No `100 Continue` is written for a discarded body: a client that waits for one is not asked for a body nobody wants. A read asked for after the discard fails with a plain `Error`, since no client caused it, so it surfaces as the fault of whatever read late: `bytes()` and `json()` reject, and `stream()` hands out a stream already destroyed. A handler that wants its body claims it synchronously, before it returns. A buffer, a HEAD, a 204 and a 304 discard nothing.

The kernel keeps, beside the body, whether it waits on the client: the request is unfinished, the kernel is taking the body (a buffered read in progress, a stream whose consumer asked for data and that the kernel has not paused since, or the discard), the client was asked for it (no `Expect: 100-continue`, or the interim answer was written), and the exchange has no outcome. The body idle bound and the stream idle bound read it.

### The response writer

The writer is handed the value the outermost boundary resolved with and writes once per exchange.

- **The head.** Headers go out as written, then one `Set-Cookie` line per cookie, then the length, then `Connection: close` when the service is draining and no later exchange is in flight on the connection, or when the request has not been received completely. The second case covers a response sent before or during an upload: Node.js ends the connection once the response is flushed, and the socket is not destroyed, which would lose the status for a client still sending. The answer's end is then held by [the lingering close](#the-lingering-close), so the client can read the whole answer before the connection closes.
- **The length.** A buffer always states its byte length, whatever was declared. A stream with a declared length is held to it: a chunk past it and an end short of it are failures. A stream without one goes out chunked. A HEAD request, a 204 and a 304 send no body; a stream returned for one is destroyed.
- **A buffer** is written in slices of 65536 bytes without a copy.
- **A stream** is read chunk by chunk, and the head is held back until the first chunk arrives or the stream ends. So a stream that fails before its first byte can still be answered: with its own status when it failed with an [`HttpError`](https://www.hyperfrontend.dev/docs/libraries/server/#api-HttpError) that can be written, the 413 of a body reader piped into it for one, annotated with its code and not reported; else with a 500 and a `stream-failed` event. One that fails later has its socket destroyed and its `stream-failed` event carries the code of an [`HttpError`](https://www.hyperfrontend.dev/docs/libraries/server/#api-HttpError) as its [`cause`](https://www.hyperfrontend.dev/docs/libraries/server/#api-FailureEvent-prop-cause). The client then sees a transfer cut short: chunked framing without its last chunk, or fewer bytes than declared. An HTTP/1.0 client reading a body without a declared length to the close cannot tell a cut transfer from a whole one, and neither can a proxy that speaks HTTP/1.0 upstream, which passes it on as complete. So a proxy in front of the kernel must speak HTTP/1.1 upstream; nginx's [`proxy_http_version`](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_http_version) defaults to 1.0, and `proxy_http_version 1.1` is the setting to make.
- **The source's silence.** A stream that gives no byte for the stream idle bound, the route's [`streamIdleTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-RouteOptions-prop-streamIdleTimeoutMs) or else the service's, is destroyed: before a head the client gets 503 `stream-idle`, rendered as a failure, and the connection is kept by the ordinary rule of a head; after it the socket is destroyed and the outcome is `write-failed`. Either way one failure event `stream-idle` names the request. The period starts with the pump and again after each chunk of at least one byte the response took; an empty chunk does not count. Who is waited on decides which bound counts: while the writer waits for the client to take bytes, the write timeout, and the period is stopped; while the kernel waits on the client for the request body, the request ceiling and the body idle bound, and a period that began, ended or saw a wait on the client begin only starts again; otherwise the service's own source or its own reader of the body is the one that stalled, and the stream idle bound cuts. So a source that stops at the instant its request ends is cut between one and two periods later.
- **Waits.** After a write the socket did not take at once, the writer waits for it to drain, and after the last write for the response to finish. Each wait is bounded by the write timeout and ended by the end of the exchange. When the bound passes, the outcome is `write-stalled` and the socket is destroyed. The operating system reports progress only when the client's receive window reopens, so a very slow reader can be cut, and a service with clients on very slow links raises the timeout. A response queued behind an earlier one on its connection has no socket yet and is waiting for the server's own earlier handler, not for the client: its timer is started again, and a response is cut only when it held its socket for a whole period.
- **Last resort.** When Node.js refuses a write although the check passed, the writer removes the headers and cookies already set and tries once to send a plain 500. If that fails too, or a head was already sent, it destroys the socket.

The writer writes nothing once the exchange has an outcome, whoever settled it. Each wait has one bound for the party waited on: the client for the request body (the body idle bound), the client for the response (the write timeout), or the service's own source or reader (the stream idle bound).

### Outcomes and events

The outcome of an exchange is set once; whatever happens after the first cause cannot change it.

| Outcome                                                                               | Set when                                                                                                                                                                                |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`sent`](https://www.hyperfrontend.dev/docs/libraries/server/#api-RequestOutcome)     | The response finished                                                                                                                                                                   |
| `client-closed`                                                                       | The exchange ended before the response finished, or the connection failed                                                                                                               |
| `request-timeout`                                                                     | A request was not received in time: the kernel's request ceiling passed, its body idle bound passed on a body the kernel was reading, or Node.js cut a head that did not arrive in time |
| `write-stalled`                                                                       | A wait for the client passed the write timeout                                                                                                                                          |
| `write-failed`                                                                        | A stream failed or fell silent past the stream idle bound after its first byte, or a write was refused after the head                                                                   |
| [`shutdown`](https://www.hyperfrontend.dev/docs/libraries/server/#api-RequestOutcome) | The shutdown grace ran out with the exchange in flight                                                                                                                                  |

The context's signal aborts for every outcome but the first, and never on a normal completion, a bodiless one included.

One request event is emitted per exchange, at its end: the method, the route's name or else the canonical path, the status of the head that was written or 0, the outcome, the duration and the annotations. The router annotates the route before it dispatches and before it refuses a method, which is what keeps the path of a known route out of the event; a request no route claimed, or one a step refused before a router ran, carries its path. The query never reaches an event. The event has two more members the kernel never sets, the address a request came from and the host it was sent to: a service that stands in front of others adds them in its report function, and the line carries them ahead of the annotations when they are there.

A failure event carries a code and a name. The codes of the package's own are `step-failed`, `invalid-response`, `stream-failed`, `stream-idle`, `write-failed`, `readiness-check-failed`, `request-timeout`, `request-idle`, `header-overflow`, `malformed-request`, `trusted-hops-invalid` and `server-error`, the six a schedule reports, which are listed with [the schedule](#the-schedule), the twelve the identity entry reports, which are listed with [identity](#identity), the two the store entries report, which are listed with [the stores](#the-stores), the four of the lines entry and its opening, which are listed with [shipped lines](#shipped-lines), and the three of a connected shield, `shield-refused`, `shield-malformed` and `shield-unreachable`; any other came from a step through the context. A failure reported with an [`HttpError`](https://www.hyperfrontend.dev/docs/libraries/server/#api-HttpError), by a step or by the kernel, carries that error's code as its cause, since every such error has the same name and the code is what tells one store failure from another: a stream that failed with a 413 after its head reads `failure code=stream-failed name=HttpError ... cause=body-too-large`. A failure of a schedule carries the schedule's name. A request the kernel cut for its time, `request-timeout` or `request-idle`, names its method and its route or path; one Node.js cut for its head names none, since no exchange exists yet. The name is the error's own when the value is an error whose name is a plain identifier, and `unknown` otherwise, so a thrown object parsed from input cannot choose a log field. A sink that throws is ignored, and a promise it returns gets a rejection handler; the sink is never awaited.

A service emits request and failure events and never a turn event, so the sink [`startService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-startService) takes is typed over those two. A schedule emits turn and failure events. A sink that takes every event, as the runner's does, serves both.

### Connections and the drain

The registry tracks every socket from its connection event and knows which exchanges are in flight on each.

Node.js reports a malformed request, a header overflow, its head timeout and plain socket errors through one event, and the registry tells them apart by the error's code. The kernel's own request bounds cut through the same routine, so a connection is reported once whichever bound found it:

| Error                                                                   | Answer                        | Failure event                                    |
| ----------------------------------------------------------------------- | ----------------------------- | ------------------------------------------------ |
| A header block over the size Node.js allows                             | 431                           | `header-overflow`                                |
| A head not received in time, cut by Node.js                             | 408                           | `request-timeout`, with no method, route or path |
| A whole request past its ceiling, cut by the kernel on its clock        | 408                           | `request-timeout`, naming the request            |
| A body the kernel was reading that fell silent past the body idle bound | 408                           | `request-idle`, naming the request               |
| Any other parser error but a client closing in mid-message              | 400                           | `malformed-request`                              |
| A client closing in mid-message, a reset, any other socket error        | None: the socket is destroyed | None                                             |
| A timeout on a connection that never sent a byte                        | None: the socket is destroyed | None                                             |

The answer is a bare status line with `Connection: close` and an empty body, written only when the socket is writable and no exchange on it has written a head; otherwise the socket is destroyed. The socket is destroyed right after the answer is written, and a connection is reported once however many errors its parser raises. These answers, the 417 of an unknown expectation, the refusals before any step and the writer's last-resort 500 run no step, so no header of a step is on them: neither [`cors`](https://www.hyperfrontend.dev/docs/libraries/server/#api-cors) nor [`headerRules`](https://www.hyperfrontend.dev/docs/libraries/server/#api-headerRules) marks them, and a browser on another origin sees them as a network error.

An HTTP/1.1 request with an Expect value other than `100-continue` arrives through Node's [`checkExpectation`](https://nodejs.org/api/http.html#event-checkexpectation) event, which Node.js would otherwise answer 417 itself and leave the connection open with nothing bounding its body, since Node's own request timer is off. The kernel answers it instead, whatever else is wrong with it: through the boundary and the writer, rendered from `httpError(417, 'expectation-failed')`, with `Connection: close` when the announced body has not arrived, and one request event annotated `failure=expectation-failed`. No step runs for it. Node.js emits that event for HTTP/1.1 only: an HTTP/1.0 request with an unknown expectation reaches the steps.

Node.js itself answers or cuts short some requests, measured on Node.js 24:

- **A request with no host header.** Over HTTP/1.1, Node.js answers 400 itself: no step runs and no event is emitted. Over HTTP/1.0 the steps run and the request's host header is undefined, so a step does not assume the header is present.
- **Bytes after a closing request.** A second request there is a parse error: the exchange in flight, whose handler ran, is answered a bare 400 and ends as a client that left.
- **Ambiguous framing.** A transfer encoding beside a content length, and a repeated content length, are refused.

#### The lingering close

When the head of an answer goes out while its request is still arriving, as for an early 401 or 413, the kernel discards every unread byte of the request, writes the whole answer and holds the response's end. Node.js would otherwise destroy the socket with bytes still arriving, and the operating system's reset can discard the answer before the client reads it. The exchange ends as [`sent`](https://www.hyperfrontend.dev/docs/libraries/server/#api-RequestOutcome) when the last byte of the answer is handed to the socket, with its duration taken then; the hold belongs to the registry, which counts the connection busy until the held end, so neither the request bounds nor an outcome change reach it. The end comes when the request completes, when the connection closes, or when [`lingerMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceOptions-prop-lingerMs) passes, whichever is first. A request that completed closes with no unread bytes and no reset; one still sending at the bound gets the reset it would have had. A drain waits for a held connection and destroys it at the grace.

A bodiless answer, such as a 204 or a 401 with no body, has its head flushed before the hold, since a held end would put nothing on the wire. A client that sent `Expect: 100-continue` and was refused before any `100 Continue` is not held: it may never send its body, and with no body sent there is nothing to reset. Node.js parses and dispatches a request pipelined behind a closing answer, so the head that says `Connection: close` marks its socket, and no step runs for a request that arrives on a marked one.

Closing the handle:

1. The server stops accepting; new connections are refused.
2. The service turns draining: from now on the head of the last exchange in flight on a connection carries `Connection: close`, so a pipelined request already in flight is answered first.
3. Connections with no exchange in flight are destroyed at once, one still sending its head included.
4. Exchanges in flight run on. When the last exchange on a connection ends, the connection is closed. A request that arrives on a connection after its closing head was written runs no step and is not answered: it ends as `client-closed`, annotated `failure=connection-closing`.
5. At the grace, every exchange still in flight gets the outcome [`shutdown`](https://www.hyperfrontend.dev/docs/libraries/server/#api-RequestOutcome), its signal aborts and every remaining socket is destroyed. A handler that ignores the signal keeps running, and its late result is released.
6. The promise resolves when every connection is gone. With nothing open it resolves without waiting for the grace.

The close waits for exchanges only. It does not wait for a handler that outlived its exchange and stops nothing the service started itself.

### Bounds

| Bound                   | Default     | Enforced by                | Meaning                                                                                                                                 |
| ----------------------- | ----------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Body cap                | 65536 bytes | The body readers           | The limit of a buffered or JSON read that names none                                                                                    |
| Head timeout            | 10 seconds  | Node.js                    | Time to a complete header block, then 408                                                                                               |
| Request ceiling         | 60 seconds  | The kernel, on the clock   | Time to receive one whole request from its head's arrival, body included, then 408; a route replaces it                                 |
| Body idle bound         | 60 seconds  | The kernel, on the clock   | Longest silence of the client while the kernel waits on it for a body, then 408; a route replaces it                                    |
| Keep-alive timeout      | 5 seconds   | Node.js                    | Idle time of a kept-alive connection                                                                                                    |
| Write timeout           | 30 seconds  | The writer, on the clock   | Longest wait for the client to take one slice or chunk                                                                                  |
| Stream idle bound       | 60 seconds  | The writer, on the clock   | Longest silence of a stream body while neither client is waited on, then 503 before a head or a cut transfer after; a route replaces it |
| Linger                  | 5 seconds   | The writer, on the clock   | Longest hold of an answer's end while its request still arrives, after the answer's last byte                                           |
| Grace                   | 10 seconds  | The registry, on the clock | How long a close lets requests in flight run                                                                                            |
| Trusted proxy hops      | 0           | The exchange               | Forwarding entries believed, counted from the right, or a function that chooses them per request                                        |
| Route deadline          | None        | The router, on the clock   | Time to a returned response, then 503                                                                                                   |
| Readiness check timeout | 2 seconds   | The step, on the clock     | Time allowed to one run of one check                                                                                                    |
| Start timeout           | 30 seconds  | The runner, on the clock   | Time for the start function to settle                                                                                                   |
| Stop timeout            | 15 seconds  | The runner, on the clock   | Time from the first cause to stop until the close settles                                                                               |
| Forced stop             | 1 second    | The runner, on the clock   | How long after a stop began a repeated signal is ignored                                                                                |
| Flush                   | 2 seconds   | The runner, on the clock   | Longest wait for the two standard streams at the exit                                                                                   |

The last two are fixed; every other bound is an option. The head timeout is checked by Node.js on an interval of five seconds, or of the head timeout when that is shorter, so it can fire that much late; the kernel's bounds fire on time. A whole request is bounded by the head timeout plus the request ceiling. The head of a request is bounded by Node.js at 16 KiB.

Options are checked where they are given. [`startService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-startService), [`cors`](https://www.hyperfrontend.dev/docs/libraries/server/#api-cors), [`health`](https://www.hyperfrontend.dev/docs/libraries/server/#api-health), [`readiness`](https://www.hyperfrontend.dev/docs/libraries/server/#api-readiness), [`route`](https://www.hyperfrontend.dev/docs/libraries/server/#api-route), [`router`](https://www.hyperfrontend.dev/docs/libraries/server/#api-router), [`startSchedule`](https://www.hyperfrontend.dev/docs/libraries/server/#api-startSchedule) and [`resolveRetryPolicy`](https://www.hyperfrontend.dev/docs/libraries/server/#api-resolveRetryPolicy) each throw one TypeError whose first line is `Invalid <name> options:` and whose further lines name one problem each, none of which holds a value that was given. A member of an options object that is no option is one of those problems, in a retry policy and in a route as well, so a mistyped name never leaves a bound at its default. The readers and the declaration of the environment entry are checked the same way. The runner judges a service definition by the same rule and, since it never throws, writes the lines in a `fatal cause=definition` block and exits with code 1.

The bounds of a schedule, and what its stop adds to the stop of a service, are listed with [the schedule](#the-schedule).

The bounds of the identity entry are listed with [identity](#identity).

The bounds of the two store entries are listed with [the stores](#the-stores).

None of these bounds was measured behind an edge proxy or under a supervisor, and several of them meet one.

A proxy in front speaks HTTP/1.1 to the service. Behind one that speaks HTTP/1.0 upstream, as nginx does unless `proxy_http_version 1.1` is set, a stream the kernel cuts after its head reaches the proxy delimited by the close and goes on to the client as a complete response.

A proxy that reuses a connection the service is closing gives sporadic 502s. So [`keepAliveTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceOptions-prop-keepAliveTimeoutMs) goes above the proxy's idle timeout: the proxy then closes an idle connection first and never sends a request on one the service is closing. A proxy that keeps an idle connection longer than the default of five seconds needs the option raised. Node.js closes an idle connection at the value or up to a second after it, depending on its version, while the `Keep-Alive` header it sends states the value.

A stop is bounded three times, each bound inside the next. [`graceMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceOptions-prop-graceMs) stays below [`stopTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceDefinition-prop-stopTimeoutMs), or the runner gives up on a close that is still inside its grace and exits with code 1. The wait a supervisor leaves between terminate and kill stays above the stop timeout plus the flush, or the process is killed before it has written its last line and chosen its exit code: with the defaults that is more than 17 seconds. A container runtime that waits ten seconds by default cuts the default stop short, so either its wait is raised or the grace and the stop timeout are lowered to fit under it.

The listener stops accepting the moment a stop begins, and no option delays that. A proxy that still routes to the instance has its new connections refused, so an instance is taken out of rotation before it is told to stop. The proxies in front are counted for [`trustedProxyHops`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceOptions-prop-trustedProxyHops).

#### The client's address

The address a step reads is the entry of `X-Forwarded-For` the trusted hops point at, counted from the right, or the peer's address with no hops. A service reached both through a gateway and straight from the edge sees two counts, so [`trustedProxyHops`](https://www.hyperfrontend.dev/docs/libraries/server/#api-TrustedProxyHops) also takes a function, called once per request, synchronously, with the frozen copy of the headers every step reads. The function must decide on something the client cannot forge, such as a secret header compared in constant time; counting the entries of the header, or trusting any header a client may set, hands the client its own address.

A function that fails fails closed. When it throws, returns anything but an integer from 0 to 16, or returns a promise, whose rejection is then handled, the request is answered 500 with the failure code `trusted-hops-invalid` and no step runs, so a mistake shows in the first request rather than as every client merged into one address. The failure event of that code, with the error's name, is emitted at most once per minute of the service's clock; each request's own line carries the code.

Until an upstream has no public name, a caller that holds the gateway's key and calls it directly is read at the gateway's hop count.

### The router

A table of named routes is checked once, at construction, and every problem is thrown together, a member of a route that is none of a route among them. Per request the router decides in this order:

1. Every route, of any method, whose pattern matches the path. None: the router delegates inward with nothing added, which is how two routers, or a router and a mounted site, compose.
2. Of those, the routes of the request's method; for a HEAD request with no HEAD route, the GET routes.
3. None: the router annotates the most specific matching route and throws a 405 that lists the methods the path does answer.
4. Otherwise it annotates and dispatches the most specific candidate, with a frozen copy of the request that carries the decoded params.

So 404 means no route knows the path, and 405 means one does under another method. Precedence does not depend on the order of the table: two candidates are compared segment by segment from the left, and at the first position where they differ in kind, static text beats a param and a param beats a wildcard. Two routes of one method that would tie are refused at construction. A trailing slash is significant and never redirected. A route may name QUERY (RFC 10008), which no HEAD request rides, and a table with a QUERY route is refused at construction on a version of Node.js whose HTTP parser does not know the method, since that parser answers 400 before a route is asked.

A route's deadline gives the handler a signal of its own, which aborts when the request's signal aborts or when the deadline passes. Past it the router throws a 503, which the enclosing boundary renders like any failure, and abandons the handler's promise with handlers attached: a late response is released and a late rejection dropped. The handler is told, not stopped.

A route replaces three bounds of the service for its own requests, higher or lower: [`requestTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-RouteOptions-prop-requestTimeoutMs), the ceiling on receiving the whole request, [`readIdleTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-RouteOptions-prop-readIdleTimeoutMs), the bound on a silence of the client while a body is read, and [`streamIdleTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-RouteOptions-prop-streamIdleTimeoutMs), the bound on a silence of the stream that answers it. [`route`](https://www.hyperfrontend.dev/docs/libraries/server/#api-route) writes a bound on the route only when it is set, so a router of an earlier copy, which refuses a member it does not know, still reads every route that sets none. At dispatch, after the route is annotated and before the handler runs, the router hands the bounds the route sets to the exchange, through a receiver the listener puts on the context under the registered symbol `Symbol.for('@hyperfrontend/server/route-bounds')`. The member is enumerable, so that it survives every spread of the context, and an equality check that compares a context the kernel built with a literal sees it. The ceiling counts from the request's arrival, so the time steps took before the route was chosen is part of it, and a route ceiling already passed at dispatch cuts before the handler runs: the handler starts with its signal aborted. A body idle bound already passed by the current silence cuts the same way. A router of a later copy under a listener of an earlier one finds no receiver, and its routes run under the service's bounds without a word.

### Readiness runs

A probe needs one result per check, and the checks are asked concurrently. At most one run of a check is in flight: a probe that arrives while a run is pending joins it. That is not a cache, since a result is never reused once its run has settled. Each run has a signal of its own that aborts at the timeout and for no other reason, because a run is shared and one probe's client leaving must not abort it. A run that timed out answers not ready, and until it settles the check is answered not ready without being called again, so a dependency that hangs costs one pending call and not one per probe.

### Forwarding

A [`forward`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-forward) step sends the request it is given to one upstream and answers with what comes back; [`byHost`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-byHost) chooses that step by the request's host, lower-cased and without its port, and calls the next step for a host its table does not hold. A forward step first sends its upstream's bounds to the listener, as a router does for a route, so the request ceiling, the body idle bound and the stream idle bound of the exchange become the upstream's.

The method and the target pass as received. The framing is always the forwarder's own: a length the kernel admitted is declared and held exactly, a chunked body is sent chunked, and a request with no body declares a zero length where its method may carry one, so a pooled upstream never reads a body as a second request. The hop-by-hop headers, every header the client's connection header names and the client's forwarding headers are removed; the host header becomes the origin's, `X-Forwarded-For` is one entry, the client's address as this service read it and only when it is an IP address, and the key, when the upstream has one, is written under its header. Every other header passes as received, the client's credentials included.

Every body is sent with `Expect: 100-continue` and claimed only on the upstream's `100 Continue`, which is also when the gateway asks its own client for the body. An upstream that refuses first, for a missing key, a declared length past its cap or an unknown route, reaches the client with no body byte forwarded. A declared length past the step's [`maxBodyBytes`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-Upstream-prop-maxBodyBytes) is a 413 before any connection; a chunked body that passes it is a 413, and the upstream sees a reset. The body is piped with the backpressure of both sides, so a slow upstream pauses the client. The claim is the forward step's own read of the body, so it must be the first. The step asks the kernel, through a member of the body that no entry publishes, whether the body is still unread, and answers a request whose body an earlier step read with 500 `body-already-read` before any connection; a body read after that check, by a step that called the next one and then read it, fails the claim the same way. A request whose client left while an earlier step ran is not sent, and a TLS handshake that fails counts as an unreachable upstream.

The answer's status from 200 to 599 and its headers pass, less the hop-by-hop ones; `Set-Cookie` becomes one cookie per line, a header allowed once with differing values is a 502, and the translated answer must pass the kernel's own check of a response. The body is streamed to the writer, which holds it to its declared length.

One timer on the clock, [`answerTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-Upstream-prop-answerTimeoutMs), bounds every wait on the upstream that is not a wait on the client: from the call to its `100` or its answer, while the upstream does not take the body, and from the body's end to the answer. Past it the step answers 504 `upstream-timeout`. An upload longer than the bound to an upstream that reads steadily is not cut: the upload is the client's time. An upstream that cannot be reached is a 502 `upstream-unreachable`, one that closes before its answer a 502 `upstream-closed`, and a head Node's strict parser refuses, an upgrade or a status out of range a 502 `upstream-invalid`. An upstream that closes after the first byte of the answer cuts the client's transfer, annotated `upstream-end=cut`. When the client leaves, a bound passes or the grace ends, the upstream request is destroyed with the exchange.

An upstream that answers after it began to read the body has its answer passed on, annotated `upstream-early`, while the rest of the client's body is dropped and the gateway's lingering close holds its connection. Against a kernel upstream of this release, whose own lingering close keeps reading while it answers, the answer reaches the client. Against any other upstream, the forwarder's write can meet the upstream's reset first, and the client then gets a 502 `upstream-closed` in a share of attempts that depends on timing. Refusals before the claim are not affected.

With [`idleCloseMs`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-Upstream-prop-idleCloseMs) at 0, the default, every request has a connection of its own. Above 0, a step keeps idle connections for that long on its clock, less when the upstream's own keep-alive hint is shorter, and never pools one that carried a request or an answer it did not finish. Nothing is retried, so a request written to a pooled connection as the upstream closes it is a 502; that race is why the default pools nothing. An upstream that closes idle connections sooner than the step's idle close must say so in a keep-alive hint, as a kernel service does, or a request written to such a connection is a 502.

Each request event is annotated with the upstream's name, and with its status and the milliseconds to its head when one arrived (`upstream-status`, `upstream-ms`); a 502 adds `upstream-error`, the network error's code or `unknown`. [`byHost`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-byHost) annotates the host with the table's key.

What forwarding leaves out: WebSocket and any upgrade; retries; caching; a chunked request's trailers; a whole-response bound, so an upstream that drips one byte per idle period holds its exchange; a cap on connections to an upstream; a public host or scheme, since `X-Forwarded-Host` and `X-Forwarded-Proto` are removed; and HTTP/2 or pipelining to the upstream. An upstream must answer `Expect: 100-continue`, or every upload to it is a 504, and one that frames its answer by closing cannot be told from one that died.

### The schedule

[`startSchedule`](https://www.hyperfrontend.dev/docs/libraries/server/#api-startSchedule) runs one function, the turn, on an interval, beside a listener or without one. It returns before anything runs: the first turn starts on a timer of 0 milliseconds, one turn is in flight at a time, and the next is counted from the end of the last, so nothing is caught up after a slow turn. A turn is told to stop through its signal and never stopped: the schedule waits for it. A schedule installs nothing on the process and reads no environment.

A cycle without a lease:

1. With a memory, the record is read once, when the schedule starts: the wall time at which the last completed turn started. A read that fails is reported and counts as no record, since one process running one turn too many is the safe direction.
2. The schedule waits until a turn is due: at once with no record, otherwise one interval after the record.
3. The turn runs, and its retries when the schedule has a retry.
4. After a completed turn with a memory, the start of that turn is written and the next turn is due one interval after that start, as it would be after a restart. In every other case the next turn is due one interval after the turn ended.

A lease keeps the turn in the one process that holds it, and requires a memory and a deadline: without the first it gives exclusion and not one turn per interval, and without the second a turn that hangs holds every replica out for good. A cycle with a lease:

1. The record is read. A read that fails is reported and runs nothing, or each replica would run a turn as the lease came free; the cycle starts again after the lease time.
2. The schedule waits until a turn is due by the record.
3. The lease is asked for. Refused, another replica is running the turn; a call that fails is reported and counts as refused. Either way the cycle starts again after the lease time, which is when a dead holder's lease is gone.
4. The record is read again, because another replica may have completed a turn since the first read. When no turn is due any more, the lease is released and the cycle starts again.
5. The turn runs, and its retries, with the lease renewed every third of its time.
6. After a completed turn come the event, the write and the release, in that order, and the cycle starts again. After a sequence that spent its attempts come the release and a wait of one interval.

#### Turn outcomes

The outcome of a turn is decided once, and its one event is emitted at that moment. Whatever the turn does afterwards changes nothing and emits nothing.

| Outcome                                                                             | Decided when                                                                                      | Failures in a row | What follows                                                                    |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------- |
| [`completed`](https://www.hyperfrontend.dev/docs/libraries/server/#api-TurnOutcome) | The turn returned or resolved, whatever happened meanwhile                                        | Back to 0         | The write to the memory, then the next wait                                     |
| [`failed`](https://www.hyperfrontend.dev/docs/libraries/server/#api-TurnOutcome)    | The turn threw or rejected while the schedule was running                                         | One more          | A retry, or the interval                                                        |
| `timed-out`                                                                         | The deadline passed with the turn unsettled; its signal aborts                                    | One more          | Nothing starts until the turn settles; then a retry, or the interval            |
| [`stopped`](https://www.hyperfrontend.dev/docs/libraries/server/#api-TurnOutcome)   | The turn rejected after the schedule had ended, or its deadline passed while it was being stopped | Unchanged         | Nothing                                                                         |
| `lease-lost`                                                                        | A renewal answered that the lease is another's, or none succeeded before the lease ran out        | Unchanged         | No write, no retry and no release; the cycle starts again once the turn settles |

A turn's signal aborts once, with an error named AbortError whose message is the first cause: `schedule-ended`, `turn-timed-out` or `lease-lost`. The event is emitted before the write to the memory, so a crash between the two repeats one turn after the restart and never loses the line. The schedule adds a failure annotation to a failed turn alone: the code of an [`HttpError`](https://www.hyperfrontend.dev/docs/libraries/server/#api-HttpError) when the turn threw one, otherwise the name of what it threw. A turn the stop cut short rejects because it was told to, and that is no failure.

[`completed`](https://www.hyperfrontend.dev/docs/libraries/server/#api-Schedule) turns true with the first completed turn, of this process or read from the memory and believed, and never turns false; it is already true when the sink is handed the event of the turn that made it so. [`stalled`](https://www.hyperfrontend.dev/docs/libraries/server/#api-Schedule) is true from the deadline of a turn until that turn settles. While it is true the schedule starts nothing, so a service that wants a restart for a turn that ignores its signal reads it in a readiness check of its own.

#### What a record is believed to say

A record is the start of the last completed turn in wall time, so two replicas compare their clocks through it. One rule is applied wherever a record is read:

| The value read               | Without a lease    | With a lease                                                                                        |
| ---------------------------- | ------------------ | --------------------------------------------------------------------------------------------------- |
| None                         | No record          | No record                                                                                           |
| In the past                  | Believed           | Believed                                                                                            |
| Up to one interval ahead     | Counts as now      | Counts as now                                                                                       |
| More than one interval ahead | No record at once  | Counts as now when the value is first read, and as no record once it has stood for a whole interval |
| Neither a time nor nothing   | A read that failed | A read that failed                                                                                  |

A record up to one interval ahead is skew between two clocks. One further ahead is not believed and is reported once per value, as `schedule-memory-ahead`. The two columns differ because one process that reads its own record once must not wait an interval for a record it would read again at every restart, while live replicas that read at every cycle must not answer one another's records with a turn each: for them a record too far ahead is far more often a peer's clock than a stale mistake. A value that changes starts the count again. A believed value never moves the record back behind a turn the process completed itself, and a write is handed the value the schedule last read or wrote, so that a memory that can compare replaces that value and no later one.

#### Retry

A retry policy runs a turn that failed or timed out again sooner than the interval. A sequence is one turn and its retries, and its attempts are counted from 1. After such a turn has settled, and while attempts are left, the next turn starts after the policy's wait for that attempt or after the interval, whichever is shorter. Otherwise the wait is the interval and the next sequence starts at attempt 1. A completed turn ends its sequence, and a turn that was stopped or lost its lease is never retried. The count of failures in a row that an event carries is another number: it counts for the life of the process and is reset by a completed turn alone.

#### The lease

The lease is held from the acquire through every turn and wait of a sequence, and released when the sequence ends, so that a retry stays with the replica that counts its attempts. A renewal is sent every third of the lease time, counted from the answer of the one before, so two are never in flight. The lease is good for its time from the moment the last successful acquire or renewal was sent, and a timer holds that moment.

- **A renewal that is refused** loses the lease at once. One that fails is reported and tried again at the cadence, since an outage is not a loss; when none has succeeded by the time the lease would have run out, it is lost.
- **Lost during a turn**, the turn gets its outcome at that moment. **Lost with no turn in flight**, during the wait of a retry, the second read, the write or a release, nothing is emitted, the wait of a retry is cut and its sequence ends. Either way nothing further is sent to the lease, a release included, and the cycle starts again after the lease time.
- **At a turn's deadline** renewals stop and the lease is kept until the turn settles: a turn that honours its signal keeps the others out while it unwinds, and one that does not loses the lease when it runs out. When the turn settles with an attempt left, the lease is asked for again before the wait of the retry; refused, the sequence ends there.

A lease keeps two turns apart in the ordinary case and is no guarantee. A holder paused for longer than the lease time overlaps the next, and a turn that ignores its signal after it lost the lease runs beside its successor. Replicas that share a memory must agree on wall time to within one interval; beyond that the rule above bounds the damage to two turns per interval. One case it cannot repair: a record written by a clock that was far ahead, read by replicas none of which stays up for a whole interval, is never overruled, and no turn runs until the wall clock reaches that record. Each start then reports `schedule-memory-ahead`, and the remedy is to delete that schedule's record from its memory. After a sequence that spent its attempts no completion is on record, so every other replica finds a turn due and runs a sequence of its own: a failing turn can run up to its attempts on each replica per interval.

#### Schedule failures and bounds

Each failure event of a schedule carries the schedule's name, and no method, route or path.

| Code                                                                       | Reported when                                                                              |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `schedule-memory-read`                                                     | A read rejected, ran out of time, or resolved something that is neither a time nor nothing |
| `schedule-memory-ahead`                                                    | A record more than one interval ahead was read; once per value                             |
| `schedule-memory-write`                                                    | A write rejected or ran out of time                                                        |
| `schedule-lease-acquire`, `schedule-lease-renew`, `schedule-lease-release` | That call rejected or ran out of time                                                      |

A call that ran out of time is named TimeoutError, a value that is no record TypeError, and a record too far ahead RangeError.

| Bound                                             | Default                   | Enforced by                 | Meaning                                                                                     |
| ------------------------------------------------- | ------------------------- | --------------------------- | ------------------------------------------------------------------------------------------- |
| Turn deadline                                     | None                      | The schedule, on the clock  | Time to a settled turn, then `timed-out`                                                    |
| Memory or lease call, while the schedule runs     | 10 seconds, fixed         | The schedule, on the clock  | Longest wait for one call, then it counts as failed and a late answer is dropped            |
| Memory or lease call, once the schedule has ended | 2 seconds, fixed          | The schedule, on the clock  | The same at a stop; a call in flight when the schedule ends is given at most 2 more seconds |
| Lease time                                        | 30 seconds                | The store, on its own clock | How long a holder that died keeps the others out                                            |
| Lease renewal                                     | A third of the lease time | The schedule, on the clock  | The gap between two renewals                                                                |
| Interval                                          | Required                  | The schedule, on the clock  | At most 366 days; a wait longer than one timer holds is a chain of timers                   |

A wait is a number of milliseconds fixed when it starts and spent timer by timer. The clock is never read to count it down, so a wall clock that is set moves no wait.

#### Closing a schedule

A schedule ends when it is closed or when the signal it was given aborts, and a schedule started on a signal that has already aborted is ended from birth: no timer, no read, no turn and no event. From the end on no turn starts. With `U` for the time a turn takes to unwind after its signal aborted, which is milliseconds for a turn that honours it and at most what is left of its deadline:

| What is in flight when the schedule ends    | What the close waits for                                                                                            |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| A wait between two turns, or before a retry | Nothing: the wait is cut                                                                                            |
| A read, an acquire or a renewal             | Nothing: the call is abandoned, and an acquire that answers yes later is answered with one release nobody waits for |
| A turn                                      | `U`: until the turn settles, or until its deadline when it has one                                                  |
| The write after a turn that completed       | At most 2 seconds                                                                                                   |
| The release of a held lease                 | At most 2 seconds                                                                                                   |

So the close takes `U` with neither a memory nor a lease, `U` and 2 seconds with a memory, and `U` and 4 seconds with both. A turn that resolves during the stop is completed and is written, although the schedule has ended; one that rejects is stopped. A turn given up at its deadline may still be running, so its lease is not released and runs out by itself. Every call the schedule abandons keeps a rejection handler, so a store that is closed after the schedule cannot turn a late answer into an unhandled rejection, which the runner would count as a fault. After the close has resolved nothing is reported. Awaited from inside its own turn, the close waits on itself until the turn's deadline.

A service closes its schedule and then its listener, the order the runner asks of a close: its own timers and work in flight first. The schedule's part therefore comes on top of the listener's grace, and the sum has to fit under [`stopTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceDefinition-prop-stopTimeoutMs): with the defaults of 10 seconds of grace and 15 seconds to stop, `U` has to stay under 5 seconds with neither a memory nor a lease, under 3 with a memory, and under 1 with both. Each wait in that sum is a worst case: a store that does not answer, a turn that completed during the stop, and a request that takes the whole grace. A service whose turn needs longer to unwind raises the stop timeout. The 2 seconds are a timer, and a store whose calls block the event loop cannot be cut by one: such a store bounds its calls itself.

What a schedule leaves out: a time of day, a cron expression, jitter on the interval, a delay before the first turn, and any policy that turns a failing schedule into a service that is not ready. A service reads [`completed`](https://www.hyperfrontend.dev/docs/libraries/server/#api-Schedule) and [`stalled`](https://www.hyperfrontend.dev/docs/libraries/server/#api-Schedule) and decides that itself.

### Identity

The [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/) entry adds no listener and no pipeline. It exports steps, authenticators and routes for the service contract, and everything it decides, it decides inside one exchange. An authenticator reads one kind of credential off a request and says which it is before it judges; an identity step asks its authenticators and hands the caller it settles on to everything inside it.

An identity step decides in this order:

1. A context that already holds a caller means a second identity step, which is a 500.
2. Every authenticator is asked, in listed order, whether the request carries its kind of credential. The answer comes from the shape of the request alone: the name and scheme of a header, the name of a cookie.
3. An authorization header whose scheme is not one the step ignores, and that no authenticator claimed, is a 401, whatever else the request carries.
4. More than one explicit credential is a 401. Exactly one is read, and no other authenticator is.
5. Otherwise the ambient authenticators that claimed, the ones whose credential a browser attaches by itself, are read in listed order until one identifies the caller or refuses.
6. With nobody, [`requireIdentity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-requireIdentity) answers 401 and [`optionalIdentity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-optionalIdentity) runs the rest of the pipeline without a caller.
7. A caller is checked against the bounds of a principal and frozen, the name of its authenticator is annotated, and the rest of the pipeline runs.

A request that repeats [`Authorization`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Authorization) or `Proxy-Authorization` never reaches an identity step: the listener answers it 400 with the failure code `repeated-credential`, as [a repeated credential](#a-repeated-credential) describes.

A step returns its refusals where a step of a service would throw them, so that the cookies of a reading ride on the answer, such as the line that clears a revoked session; it annotates the failure code itself. A response the step added a cookie to leaves with exactly `Cache-Control: no-store` and without any other header that gives it a lifetime, and [`headerRules`](https://www.hyperfrontend.dev/docs/libraries/server/#api-headerRules) leaves such a response as it is. A step of the service's own that rewrites that header outside the identity step has to do the same.

Any other response to an identified caller that carries no `Cache-Control`, in any spelling, leaves the step with `Cache-Control: private`, whichever authenticator identified the caller and in both forms of the step. A handler that says nothing about caching therefore takes no lifetime from a header rule outside the step, since a rule never loosens a response that has refused a shared cache. A response that carries the header keeps it as the handler wrote it, a deliberate `public, max-age=60` included, and a response to nobody is not touched. A failure a handler throws passes the step as a rejection and is rendered with `no-store` by the boundary. A rule that is to give the answers to callers a lifetime stands inside the identity step, where it has written the header before the step looks.

A sign-in through [`sessionRoutes`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-sessionRoutes), from the first request to the session cookie:

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
sequenceDiagram
    participant Browser
    participant Service
    participant Provider
    Browser->>Service: GET /auth/sign-in
    Service->>Provider: metadata, on first use
    Service-->>Browser: 302 to the provider, with the sealed flow cookie
    Browser->>Provider: authorization request with the state, the nonce and the challenge
    Provider-->>Browser: 302 to the callback with a code, the state and the issuer
    Browser->>Service: GET /auth/callback
    Note over Service: the flow cookie is opened, the state and the issuer compared
    Service->>Provider: the code and the verifier, as the client
    Provider-->>Service: id token
    Service->>Provider: key set, on first use
    Note over Service: signature, issuer, audience, times and nonce are checked
    Note over Service: the admit function says who the person is
    Service-->>Browser: 303, the flow cookie cleared and the session cookie set
```

The flow cookie holds the state, the nonce, the verifier and the return path, sealed, so the service keeps nothing between the two requests. A failure before the state has matched clears nothing, because any site can send a browser to the callback with a state it made up; from then on the answer is this flow's, and every failure carries the line that clears the flow cookie. The session is always new: nothing of a session the browser already held is adopted.

The callback sends the browser to the path the sign-in route sealed from its `?return_to=` parameter: with a 303 for a session cookie that is `SameSite=Lax`, and for one that is `SameSite=Strict` with a page that carries a `Refresh: 0` header, since a browser attaches no such cookie to a redirect of a navigation another site began. That page starts a navigation of the service's own. So with a `SameSite=Strict` session cookie the sign-in route reads the parameter only from a request that carries exactly `Sec-Fetch-Site: same-origin` or `Sec-Fetch-Site: none`, and any other value, a header sent twice or no header begins the flow for `/`: a link on another site cannot bring a person to a path of its choosing with the cookie attached.

The switch that drops the Secure attribute and the `__Host-` prefix from a cookie, [`insecure`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-IdentityProviderOptions-prop-insecure), is for plain http on a loopback host. The relying party refuses it unless its redirect address is plain http on a loopback host. Sessions are built without an address, so nothing holds theirs to one.

A key ring is checked wherever one is handed in: every id it lists must reveal a secret of its own of 32 to 64 bytes, which is the rule the reader holds a text to, so a ring a service builds by hand cannot seal under a secret the reader would refuse.

A sealed value is format 1: a key derived for each cookie from the ring's secret and a random salt, AES-256-GCM for an encrypted value and HMAC-SHA-256 for a signed one, with the version, the kind, the key id, the salt and the cookie's name bound, so a sealed value cannot move between cookies or between kinds.

A bearer token is told from the other signed tokens of its issuer by its audience and by the type in its header, and by nothing else. [`createTokenVerifier`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-createTokenVerifier) accepts a header whose type is JWT or `at+jwt`, and one that names no type at all, because most providers mark their access tokens as a plain JWT, which is also what an id token carries. So the [`audience`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-TokenIssuer-prop-audience) of an API must never be the client id of an application whose id tokens leave a server, such as a single-page or a native application: an id token is a signed token of the same issuer with that audience, and it would verify as an access token. An issuer that marks its access tokens `at+jwt`, as RFC 9068 has it, is listed with [`types`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-TokenIssuer-prop-types) set to `['at+jwt']`. A token of that issuer then has to carry one of the listed types: one with another type, or with none, is refused as `token-type` before any key is fetched, which removes the confusion.

A document fetched from a provider, its metadata or a key set, is cached on the clock. A document younger than the refresh age is used. An older one is still used at once, and a fetch is started beside the request when none is in flight and the cooldown has passed. With no document, or one past its longest stale use, a request waits for the fetch in flight or starts one, and is answered 503 inside the cooldown. A key id the set lacks costs at most one fetch per cooldown, however many requests carry one. The cache headers of the provider's own answer are ignored.

What identity leaves out: users, passwords and sign-up, since the entry is a relying party to a provider a service already has; sign-out at the provider and back-channel logout; and an application that signs in people of any Microsoft Entra tenant. One tenant of Entra works with that tenant's issuer. Entra's shared endpoints, the ones named common and organizations, are refused: their metadata names an issuer with a placeholder in it, which is no issuer a token carries and never equals the configured one, so the document is a failed fetch, reported as `discovery-failed`, and a sign-in answers 503.

#### Identity annotations and reports

A request line gains these annotations, and nothing of a caller: no subject, no tenant and no role.

| Annotation              | Says                                                                                                                                                  | Written by                                                                                         |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `auth=<name>`           | The name of the authenticator that identified the caller                                                                                              | An identity step                                                                                   |
| `failure=<code>`        | The code of a refusal a step returned; a thrown one is annotated by the boundary                                                                      | An identity step, the callback route                                                               |
| `session=<state>`       | What became of a session cookie: `session=expired`, `session=invalid`, `session=unknown-key`, `session=revoked`, `session=ended` or `session=rotated` | [`sessionCookie`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-sessionCookie) |
| `provider_error=<code>` | The registered error code a provider answered with, or `provider_error=other`; its text is never echoed                                               | The completion of a sign-in                                                                        |
| `id_token=<code>`       | The code of the check an id token failed                                                                                                              | The completion of a sign-in                                                                        |

Each failure event carries a code and the error's name, never its message. The module that meets the fault reports it once, and a caller further out does not report it again.

| Code                                                                                           | Reported when                                                                                                                             |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `principal-invalid`                                                                            | A caller an authenticator or a claim mapping returned, or the subject of a new session, fails the bounds below                            |
| `authenticator-invalid`                                                                        | An authenticator returned no valid reading, or an ambient one a caller whose credential is no session                                     |
| `lookup-invalid`                                                                               | A function of the service returned a value of the wrong shape                                                                             |
| `jwks-fetch-failed`                                                                            | A key set could not be fetched, or held no usable key                                                                                     |
| `discovery-failed`                                                                             | The metadata of a provider could not be fetched, or was refused                                                                           |
| `token-exchange-failed`                                                                        | The token endpoint could not be reached                                                                                                   |
| `identity-store-failed`                                                                        | A call to the store rejected                                                                                                              |
| `session-too-large`                                                                            | A due rotation did not fit a cookie, and the session was ended                                                                            |
| `claim-mapping-failed`, `registry-lookup-failed`, `session-refresh-failed`, `admission-failed` | That function of the service threw something that is no [`HttpError`](https://www.hyperfrontend.dev/docs/libraries/server/#api-HttpError) |

When the error a store rejected with is an [`HttpError`](https://www.hyperfrontend.dev/docs/libraries/server/#api-HttpError), the failure event carries that error's code as its cause, as any reported failure does.

A refusal reaches the client as its status and reason phrase and reaches the log as a code, in the annotation `failure=<code>`:

| Status | Codes                                                                                                                                                                                                        |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 400    | `sign-in-flow-missing`, `sign-in-answer-malformed`, `sign-in-state-mismatch`, `sign-in-issuer-mismatch`, `sign-in-flow-spent`                                                                                |
| 401    | unauthenticated, `credential-ambiguous`, `credential-unclaimed`, `key-unknown`, and the codes that start with `token-`, `registry-token-`, `session-` and `forwarded-`, one family for each authenticator    |
| 403    | forbidden, `role-missing`, `scope-missing`, `origin-not-allowed`, `browser-credential`, `sign-in-denied`, `sign-in-not-admitted`                                                                             |
| 404    | hidden                                                                                                                                                                                                       |
| 405    | `method-not-allowed`                                                                                                                                                                                         |
| 500    | `identity-step-repeated`, `identity-step-missing`, `principal-invalid`, `authenticator-invalid`, `lookup-invalid`, `session-too-large`: a fault of the wiring, or of what a function of the service returned |
| 502    | `sign-in-exchange-failed`, `sign-in-token-invalid`                                                                                                                                                           |
| 503    | `identity-unavailable`: a key set, the provider's metadata, its token endpoint, a store or a lookup of the service's own could not be reached                                                                |

A failure to reach what a credential is checked against is always the 503, never a refusal and never a pass. That includes a function of the service's own that throws, and an answer of a provider that passes the size the entry's HTTP client reads: the client cuts it, so to the caller it is an outage.

#### Identity bounds

Every number is an integer option, and a value outside its bounds is refused when the function is called. A member of an options object that is no option is refused in the same error, an issuer's and a nested object's by their path, so a mistyped name never leaves an option at its default.

| Bound                                | Of                                                                                                                                                                                                                                   | Default      | Least and most                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------ | ----------------------------------- |
| Clock tolerance of a token           | [`createTokenVerifier`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-createTokenVerifier), [`createIdentityProvider`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-createIdentityProvider) | 60 seconds   | 0 to 5 minutes                      |
| Longest lifetime of a pinned token   | [`pinnedClaimMapper`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-pinnedClaimMapper)                                                                                                                           | Required     | From 1 second                       |
| Document cooldown                    | A document cache                                                                                                                                                                                                                     | 30 seconds   | 1 second to 1 hour                  |
| Document refresh age                 | A document cache                                                                                                                                                                                                                     | 10 minutes   | The cooldown to 1 day               |
| Document longest stale use           | A document cache                                                                                                                                                                                                                     | 1 day        | The refresh age to 7 days           |
| Document fetch timeout               | A document cache                                                                                                                                                                                                                     | 5 seconds    | 100 milliseconds to 30 seconds      |
| Document size                        | A document cache                                                                                                                                                                                                                     | 262144 bytes | 1024 to 1048576 bytes               |
| Session idle lifetime                | [`createSessions`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-createSessions)                                                                                                                                 | 1 hour       | 1 minute to the absolute lifetime   |
| Session absolute lifetime            | [`createSessions`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-createSessions)                                                                                                                                 | 12 hours     | 1 minute to 30 days                 |
| Session rotation age                 | [`createSessions`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-createSessions)                                                                                                                                 | 5 minutes    | 1 second to below the idle lifetime |
| Sign-in flow lifetime                | [`createIdentityProvider`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-createIdentityProvider)                                                                                                                 | 10 minutes   | 1 minute to 1 hour                  |
| Token exchange timeout               | [`createIdentityProvider`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-createIdentityProvider)                                                                                                                 | 10 seconds   | 100 milliseconds to 30 seconds      |
| Forwarded principal lifetime         | [`createPrincipalForwarder`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-createPrincipalForwarder)                                                                                                             | 30 seconds   | 1 second to 5 minutes               |
| Clock tolerance of a forwarded value | [`forwardedPrincipal`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-forwardedPrincipal)                                                                                                                         | 10 seconds   | 0 to 1 minute                       |
| Longest lifetime a receiver accepts  | [`forwardedPrincipal`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-forwardedPrincipal)                                                                                                                         | 5 minutes    | 1 second to 5 minutes               |

Fixed bounds on input, which are no options: an authorization header of 8192 characters, a bearer token of 8192, an id token of 32768, a cookie value of 4096, a cookie line of 4096 bytes, a service key of 512 characters, a forwarded header of 8192 for the signer and for the reader, a state of 512, a code of 2048, a return path of 1024, a client secret of 1024 and a token answer of 65536 bytes. A key set holds at most 64 keys, a verifier 16 issuers, a step 8 authenticators, a set of service keys 32 and a ring 4.

A revocation is kept thirty days and one minute, counted on the store's clock, whatever the lifetimes of the instance that wrote it: the longest absolute lifetime a session may have and a margin of one minute. Replicas whose clocks disagree by more than that minute can let a session of the full thirty days outlive its revocation by the difference.

A principal has bounds of its own, which are what a directory has to fit. Every string of one is visible ASCII without a space: an issuer and a subject of 1 to 255 characters, a tenant of 1 to 128, at most 64 roles of 1 to 64 each, a credential id of 1 to 128, and at most 64 scopes of 1 to 128 each. So a group named Domain Users and a person in 80 groups both fail the check of a caller, which is a 500 and not a refusal: the admit function of a sign-in, the mapping of a token's claims and a refresh of roles filter and cut what a directory returns. No part can hold a space, so the two keys that join them with one, [`identityKey`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-identityKey) and [`credentialKey`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-credentialKey), read one way only.

A clock whose time is below 1000000000000 is refused when a function is called with it, since everything here compares against Unix time in milliseconds.

### The stores

The [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/) entry is six interfaces, a built-in of each in memory and of two on plain files, and four helpers built on a key-value store. The [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) entry is four of those interfaces in one SQLite file, and the store of lines in another. Neither adds a listener or a pipeline: a service opens its stores in its start function and closes them last, after its schedules and its listener, so that no request in flight meets a closed store.

Four rules hold for every operation of every interface but the store of lines, whose own follow [below](#the-store-of-lines):

1. The first argument is the tenant, except for the lease of jobs and the two operations that end one, which work across tenants. A tenant is only ever compared: where a built-in needs a path, it uses the tenant's SHA-256.
2. An operation returns a promise and never throws synchronously. An argument outside its rule, a full volume and a closed store are all rejections.
3. A rejection of a store's own is a [`StoreError`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-StoreError), which is an [`HttpError`](https://www.hyperfrontend.dev/docs/libraries/server/#api-HttpError): a handler that does not catch it answers 503, 507 or 500 through the boundary.
4. A time is whole milliseconds read from the store's own clock. No operation takes a time from its caller, so a lifetime is always a duration, and expiry follows that clock in both directions: a clock set forwards ends entries early, and one set back lets an entry that expired read as present again.

One conformance suite per interface runs against every built-in of it, in memory, on files and in SQLite, so code written against an interface runs on any of them. A compare-and-set, a take, a write against a document's version and the lease of a job are indivisible everywhere. In memory an operation runs to its end in one synchronous section before its promise exists. In SQLite it is one statement or one write transaction on a synchronous engine, and no transaction spans two operations or an await.

The two file built-ins take no lock. [`fileAuditLog`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-fileAuditLog) keeps one JSON lines file per tenant, named by the hash of the tenant. An append catches up with the file, writes its line in one write, with a line feed in front and a nonce inside, and reads what was accepted since: the first line accepted under the next id is the record, and it is this append's only when it carries its nonce. Otherwise another writer took the id and the append writes again, up to 64 times, then rejects with `store-busy`. A line a killed writer cut short is passed over by every reader. A reader keeps the byte offset of every accepted record, built by reading the file once at a tenant's first use, in pieces of 1 MiB, and extended by what was appended since. A log keeps the readers of the 1024 tenants used most recently and builds one it dropped again at that tenant's next use. A read with a filter parses every record from its cursor until the page is full, on the calling thread: one that matches little in a log of a few hundred thousand records takes a second or more, as does building a reader of that size.

An audit log is append-only by its interface, which has no update and no delete, and makes no claim of tamper evidence. The file log refuses with `store-corrupt` the damage it can see, which is a gap in the ids, a line of another tenant, a file shorter than it was and an accepted line that no longer reads as a record; a rewrite that keeps the ids in order is read back as it stands, as is a changed row of the SQLite log.

[`directoryBlobStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-directoryBlobStore) writes a body to a temporary file under `.incoming` while it hashes it, flushes that file, sets its modification time to the store's clock and puts it in place with a hard link, which refuses a blob that is already there and so keeps its first created time; on a volume that refuses links it renames. A blob is a file named by its digest, in a directory named by the digest's first two characters, under one named by the hash of the tenant. The first write of a store removes the temporary files a killed process left more than a day before.

[`rateLimit`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-rateLimit) keeps a token bucket as one entry of a key-value store, `rate/<name>/<SHA-256 of the subject's key>` under the subject's tenant, and moves it with a read and a compare-and-set. The entry lives as long as an empty bucket takes to fill, so an entry that expired and a full bucket are the same thing and an idle subject costs nothing. Requests of one subject take turns inside a process and never race each other; a write lost to another process reads the bucket again, up to 32 times, after which the request is refused with a second to wait. The time written with a count is the later of the process's clock and the time already stored, so a bucket's time never moves back: of two processes whose clocks disagree, the one behind refills nothing until its clock passes the stored time, and the difference is counted as time passed at most once. A store rejection of status 503, or one that is no store error, is an outage: the request that met it reports it, the requests then waiting on that subject share the verdict without a call each, and [`whenUnavailable`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-RateLimitOptions-prop-whenUnavailable) decides between a 503 and a pass. A rejection with `store-full` is reported and shared the same way and is a 503 whatever that option says, because a client can fill a bounded store and a full one must not switch the limit off. A store error of status 500 is a fault of the service or of the file and is thrown on as it is.

[`storeMemory`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-storeMemory) keeps a schedule's record as the entry `schedule/<name>`, the decimal text of a time with no expiry, written by a compare-and-set against what the schedule last read. [`storeLease`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-storeLease) keeps a lease as the entry `lease/<name>`, whose value names the holder and whose lifetime is the lease time, so the store's clock ends the lease of a holder that died and no process compares its clock with another's. A holder is a random id unless a service gives one, and one that is given must differ in every replica: a holder that asks again is answered that it holds, so two replicas under one name both do. [`tenantTextStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-tenantTextStore) binds a key-value store to one tenant and to text of visible ASCII, which is the store of three functions the identity entry takes.

#### One SQLite file

[`openSqliteStores`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/#api-openSqliteStores) is synchronous, so a start function fails readably ahead of the started line. It opens in this order, and a failure closes the handle before one of five errors with an upper-case code is thrown, so a refused open leaves no file beside the database:

1. The handle is opened, and its busy timeout is the configured one or 5 seconds, whichever is larger, until the open ends: two processes that open a new file together meet at the check of the file, at the journal statement and at the migration, where a wait of 0 would fail one of them.
2. One read transaction says whether the file is the stores' own. A file with a table and another application id is refused before anything of it is changed.
3. Write-ahead logging is asked for, and asked again while the engine answers that the file is held. A volume that cannot give it, such as a network share, is refused. Under it two processes on one file each see the other's committed rows at once, and a reader is not held up by a writer.
4. The flush setting is applied.
5. The migration runs in one write transaction: it reads the file's schema number and the lowest schema number whose release can still use the file, refuses a file a newer release changed beyond reading, and runs each script it has above the file's number. A script only adds, so the release before it keeps working on the file.
6. The busy timeout is set to the configured value.

The file carries an application id, a schema number and the lowest schema number whose release can still use it, kept as the row readable_from of its meta table. Because the migration is one write transaction, two processes that open a new file together run the first script once, and a script holds the write lock while it runs: one that can take longer than the busy timeout on a production file is deployed with the previous process stopped. A script only adds a table, an index or a column that may be null, so the release before it keeps working on the new schema, beside the new process and after a rollback restarts it, and a file of a later schema that a release can still read is opened and used as it is. A change that removes or renames is two releases: one that stops using the thing, and one whose script drops it and raises the lowest readable schema to its own number. Every release below that one then refuses the file by name, with the error for a newer schema, and a rollback past it needs the backup taken before the deploy.

A statement is prepared once per handle and its parameters are always bound. Every operation runs to its end on the calling thread before its promise exists, so a write that meets another process's write lock blocks the event loop for at most [`busyTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/#api-SqliteOptions-prop-busyTimeoutMs) and then rejects with `store-busy`. What the engine throws is mapped in one function: a held lock to `store-busy`, a full volume to `store-full`, a damaged file or one that is no database to `store-corrupt`, a call after the close to `store-closed` and anything else to `store-failed`. The engine's own message never leaves that function.

The stores run two schedules of the kernel, `store-sweep` and `store-reaper`, with no deadline, memory, lease or retry: a statement cannot be interrupted, and a missed turn costs disk and never a wrong answer. A sweep deletes expired key-value entries 500 rows at a time, with a timer of 0 milliseconds between two batches so that requests are served, and at most 1000 batches a turn. A reaper marks dead the jobs whose lease ran out on their last attempt, hands back the others whose lease ran out, and deletes dead jobs past their retention. Of their events the sink the stores were given is handed every failure, every turn that did not complete, and a reaper's turn that marked a job dead; a completed turn is dropped. Two processes on one file each run both, and the second finds nothing left.

The close raises a flag before it awaits anything, so every operation called after it rejects with `store-closed`; then it closes the two schedules, then the file. Once it has resolved, the two files the engine keeps beside the database, named after it with `-wal` and `-shm` at the end, are gone, and its directory can be removed at once.

#### The store of lines

A [`LineStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-LineStore) holds the lines of many writers. It differs from the other interfaces in three ways. Its first argument is a writer and not a tenant, since an operator reads across all of them. A line carries the time its writer gave it, since a batch arrives after its lines were written. And it forgets: a trim removes what is older than a moment, then, when more lines are left than the store may hold, the oldest lines of each writer beyond its share. One writer that floods the store therefore pushes out its own history and nobody else's. Writers that are all within their share lose nothing, even above the count, so the share is the count divided by the number of writers. Both count lines and not bytes. A writer whose clock runs ahead is trimmed late by age, and by count like any other.

The text a query looks for is compared as it is, so a percent sign finds a percent sign. A window includes its first moment and not its last. Lines of one time keep the order they arrived in.

[`openSqliteLineStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/#api-openSqliteLineStore) keeps them in a file of its own, with an application id of its own, so neither opener accepts the other's file and schema 1 of the four stores stays what it is. It opens as the four stores do, in the same order and with the same errors. The lines are indexed by time and by writer and time, both in the order a query answers, so a query sorts nothing; one that looks for text reads the lines of its window until the limit is full, on the calling thread. A trim finds the newest line of each writer beyond its share in the turn that counted, then deletes that line and the older ones, 500 at a time with a timer of 0 milliseconds between two batches: two trims that overlap look for the same line, and neither reaches the share. It runs no schedule: the service that opens it decides when it forgets.

#### Store failures and bounds

A store rejects with one of eleven codes. The list may grow in a minor release, so a `switch` over a code keeps a default branch.

| Status | Codes                                                                                                                                                      |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 500    | `store-argument-invalid`, `store-cursor-invalid`, `store-value-too-large`, `store-value-invalid`, `store-digest-mismatch`, `store-corrupt`, `store-failed` |
| 503    | `store-busy` and `store-unavailable`, each with `Retry-After: 1`, and `store-closed`                                                                       |
| 507    | `store-full`                                                                                                                                               |

Four of them a client can cause, by an argument, a cursor, a size or a digest, and they are a 500 on purpose: only the service knows whether a cursor or a digest came from the request, and a service that passes one through catches the code and answers 400 or 422 itself. No built-in rejects with `store-unavailable`, which is an adapter's. A failure of a body stream handed to a blob store is passed on as it is, so a request body cut by its limit reaches the boundary as its own error.

Where a store's code shows follows from its being an [`HttpError`](https://www.hyperfrontend.dev/docs/libraries/server/#api-HttpError). One that escapes a handler is on the request's line as its status and its code and emits no failure event, whatever its status, since a thrown error of that kind is a failure a step chose: a corrupt file shows as a 500 on request lines and nowhere a sink of failure events looks. One that fails a scheduled turn is that turn's failure annotation. One a step or the kernel reports is the cause of that failure event. One a start function rejects with is printed by the runner by its name and its message, which is the code.

The store entries report two failure events of their own:

| Code                      | Reported when                                                                                                                                                                    | By                                                                                                           |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `rate-limit-store-failed` | The store of a rate limit could not answer or was full; reported by the request that met it, with the store's code as the cause                                                  | [`rateLimit`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-rateLimit), through the context |
| `store-corrupt`           | A lease met a job whose stored payload does not parse; the job is marked dead in the same transaction with no attempt and no delivery counted, and the other jobs are handed out | The SQLite job queue, to the sink the stores were given                                                      |

A request the rate limit refuses is a 429 with the code `rate-limited` and `Retry-After`, annotated `limit=<name>`. One refused for an outage or for a full store is a 503 with the code `rate-limit-unavailable` and `Retry-After: 1`, and one passed through an outage is annotated `limit-skipped=<name>`. An outage therefore doubles the log: each request that meets one reports `rate-limit-store-failed` beside its own line, and a service that minds leaves that code out in its report function. The `store-corrupt` event of a lease says nothing of the job, whose row is kept as a dead one for the retention, where an operator reads it.

Every number below is an integer option, and a value outside its bounds is refused when the function is called, with one line per problem. A member of an options object that the function does not know is refused in the same error, on a line that names it, so a mistyped option is never left at its default without a word; the third argument of [`storeLease`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-storeLease) is held to its one member the same way. The argument that stands in for a clock, a random source or the file access is read by the names it documents and is not checked.

| Bound                    | Of                                                                                                                                                                                                                                                  | Default                 | Least and most         |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ---------------------- |
| Value size               | [`memoryKeyValueStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-memoryKeyValueStore), [`openSqliteStores`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/#api-openSqliteStores)                           | 262144 bytes            | 1 to 16777216 bytes    |
| Entries held             | [`memoryKeyValueStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-memoryKeyValueStore)                                                                                                                                         | 100000                  | 1 to 10000000          |
| Purge of expired entries | [`memoryKeyValueStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-memoryKeyValueStore), on a write; [`openSqliteStores`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/#api-openSqliteStores), by the sweep | 60 seconds              | 1 second to 1 day      |
| Records per tenant       | [`memoryAuditLog`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-memoryAuditLog)                                                                                                                                                   | 10000                   | 1 to 1000000           |
| Tenants with a log       | [`memoryAuditLog`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-memoryAuditLog)                                                                                                                                                   | 1000                    | 1 to 1000000           |
| Blob size                | [`memoryBlobStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-memoryBlobStore)                                                                                                                                                 | 64 MiB                  | From 1 byte            |
| Bytes held               | [`memoryBlobStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-memoryBlobStore)                                                                                                                                                 | 256 MiB                 | From 1 byte            |
| Blob size                | [`directoryBlobStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-directoryBlobStore)                                                                                                                                           | 1 GiB                   | From 1 byte            |
| Document size            | [`memoryMetadataStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-memoryMetadataStore), [`openSqliteStores`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/#api-openSqliteStores)                           | 262144 bytes            | 1 to 16777216 bytes    |
| Documents held           | [`memoryMetadataStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-memoryMetadataStore)                                                                                                                                         | 100000                  | 1 to 10000000          |
| Payload size             | [`memoryJobQueue`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-memoryJobQueue), [`openSqliteStores`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/#api-openSqliteStores)                                     | 65536 bytes             | 1 to 1048576 bytes     |
| Jobs held                | [`memoryJobQueue`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-memoryJobQueue)                                                                                                                                                   | 100000                  | 1 to 10000000          |
| Attempts of a job        | [`memoryJobQueue`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-memoryJobQueue), [`openSqliteStores`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/#api-openSqliteStores)                                     | 5                       | 1 to 100               |
| Busy timeout             | [`openSqliteStores`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/#api-openSqliteStores), [`openSqliteLineStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/#api-openSqliteLineStore)                    | 500 milliseconds        | 0 to 60 seconds        |
| Reaper interval          | [`openSqliteStores`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/#api-openSqliteStores)                                                                                                                                        | 60 seconds              | 1 second to 1 day      |
| Dead job retention       | [`openSqliteStores`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/#api-openSqliteStores)                                                                                                                                        | 7 days                  | 0 to ten years         |
| Requests per period      | [`rateLimit`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-rateLimit)                                                                                                                                                             | Required                | 1 to 1000000           |
| Period                   | [`rateLimit`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-rateLimit)                                                                                                                                                             | Required                | 1 millisecond to 1 day |
| Burst                    | [`rateLimit`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-rateLimit)                                                                                                                                                             | The requests per period | 1 to 1000000           |

Fixed bounds, which are no options: a tenant of 1 to 128 characters, a key or a document id of 1 to 256, a page of 1 to 200 entries and 50 when none is asked for, a lifetime or a delay of at most ten years, a job's lease of at most a day and of at most 100 jobs, the key of a rate limit's subject of 1 to 1024 characters, a lease's holder of 1 to 64. With 1024 requests of one subject deciding or waiting in one process the next is refused with a second to wait, and a bucket that would take more than ten years to fill is refused when the limit is built. The SQLite stores bound nothing but sizes: past the volume a write rejects with `store-full`.

An argument is held to an alphabet as well as a length, and one outside its rule rejects with `store-argument-invalid` before anything is read or written, in a message that is the code and never holds the value:

| Argument                         | Rule                                                                                                                                                                                                     |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A tenant                         | 1 to 128 characters from `!` to `~`: the wide class an identity provider may issue, since a tenant is only ever compared and never put in a path or a key                                                |
| A key, the id of a document      | 1 to 256 characters of `A-Z a-z 0-9 . _ : / @ + = ~ -`, compared exactly                                                                                                                                 |
| A collection, a queue            | A lower-case letter, then up to 62 of `a-z 0-9 -`                                                                                                                                                        |
| A digest                         | The SHA-256 of the bytes as 64 lower-case hexadecimal characters                                                                                                                                         |
| A prefix                         | Up to 256 characters of the key alphabet, or up to 64 hexadecimal characters for digests                                                                                                                 |
| A lifetime, a delay              | An integer of milliseconds, a lifetime from 1 and a delay from 0                                                                                                                                         |
| The lease of a job               | An integer from 1 to 86400000 milliseconds                                                                                                                                                               |
| A value of the key-value store   | Bytes within the store's bound; over it the code is `store-value-too-large`                                                                                                                              |
| A document, the payload of a job | Anything that has a JSON text within the store's bound. What is stored is that text, and what is read is that text parsed: a member that is `undefined` is gone and `NaN` is `null` when it is read back |
| The writer of a line             | A letter or a digit, then up to 63 of `A-Z a-z 0-9 . _ : -`                                                                                                                                              |
| Lines                            | At most 10000 in one append, each of at most 262144 characters, over which the code is `store-value-too-large`, at a whole number of milliseconds since the epoch. One faulty line refuses the batch     |
| A query of lines                 | A limit from 1 to 10000, which may not be omitted, and a text of at most 1024 characters                                                                                                                 |
| A cursor                         | Text the same store gave for the same kind of read; anything else is `store-cursor-invalid`                                                                                                              |
| An options or a query object     | Only the members its operation knows. One more rejects, whatever it is set to, so a lifetime or a filter under a mistyped name is never left out silently.                                               |

The options of a write, of an enqueued job and of a lease of jobs, the query of a listing and of a read of the audit log, the pair a read matches an actor by and an audit entry are each held to their members, and a retry policy to its fields. The actor of an audit entry is not: it may hold more than its six values, and a record keeps the six.

What a deployment has to respect, since nothing in the code can check it:

- **The file audit log is for a local volume and never a network share.** On a volume that emulates appending, a record can be lost after its writer resolved, and nothing detects it. An append that rejects after its line landed has written its record, so a caller that tries again writes it twice.
- **A rate limit by address gets a key-value store of its own, never the one identity uses.** A full store refuses the rate limit and the identity entry alike, so a flood of addresses that fills a shared store refuses every sign-in, single-use mark and revocation with 503. Identity alone can reach that bound, so each store is sized from its own sum. A memory store holds 100,000 entries by default: a revocation marker lives 30 days, so about 3,300 revocations a day fill it, and a forwarded principal's single-use record lives about 100 seconds, so about 1,000 forwarded requests a second do.
- **The store of a rate limit holds more entries than the distinct subjects expected while one bucket fills.** A subject keeps one entry for the time an empty bucket takes to fill, which is the burst times the period over the limit, and a full store refuses every new subject with 503 whatever [`whenUnavailable`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-RateLimitOptions-prop-whenUnavailable) says. A subject a client can mint, such as a username it types, a key it guesses or a whole IPv6 address, goes behind a coarser limit first, such as one by address prefix.
- **A SQLite store behind a schedule's memory or lease keeps its busy timeout at or below 2000.** A synchronous call cannot be cut by a timer, so the 2 seconds a stopping schedule gives such a call are the busy timeout instead. The options cannot see what a store will back, so a larger value is not refused.
- **An open can block for up to 5 seconds per statement** on another process's lock, or for the busy timeout where that is longer. The configured value applies from the end of the open.
- **A SQLite file is for one machine.** Two processes may open it, at a deploy and as two replicas on one volume, and expiry then follows one wall clock. A store that holds single-use entries or revocations is opened with `synchronous: 'full'`, or one committed just before a power loss can come back.
- **A backup blocks the event loop for as long as the copy takes**, so it is called from a scheduled turn at a quiet hour.
- **Files and the database are created with the process's own mode mask.** That holds for the files of the audit log, the files of the blob directory and the SQLite file. A deployment that shares the machine sets the mask, or the mode of the directory, and the blob directory is writable by the deployment alone.

### The runner

[`runService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-runService) takes a process through four phases and keeps exactly one timer pending from the call of the start function to the exit, so a process it runs ends only through its exit:

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
stateDiagram-v2
    [*] --> booting: the definition is sound, listeners added
    booting --> exiting: release, immutable section or environment refused (78)
    booting --> exiting: the start function failed or resolved no service (1)
    booting --> running: the start function resolved, started line written
    booting --> stopping: signal, disconnect, fault or start timeout
    running --> stopping: signal, disconnect or fault
    stopping --> exiting: close() settled, stop timeout or forced
    exiting --> [*]: both streams flushed, listeners removed, process ended
```

| Phase    | Pending timer                                                             | What ends it                                                                                                      |
| -------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| booting  | The start timeout, once the start function runs                           | The start function settling, or a first cause to stop                                                             |
| running  | The hold: the longest timer Node.js takes, armed again each time it fires | A first cause to stop                                                                                             |
| stopping | The stop timeout                                                          | The started service's `close()` settling, the timeout, or a repeated signal a second or more after the stop began |
| exiting  | The flush deadline of two seconds                                         | The write callbacks of both streams and the flush of the sink, or the deadline                                    |

The boot runs in a fixed order and a failure at one step runs none of the later ones: the definition is judged, the listeners are added, a built service's release is checked, the immutable section is frozen, the environment is checked, the sink of the lines is opened, the start function is called and the started line is written. A faulty definition is reported before any listener is added.

The hold exists because nothing of the runner's would otherwise keep the event loop alive: a service that holds nothing itself, such as one with no listener, would end with code 0 right after its started line, unasked and unclosed.

A first cause to stop writes the stopping line, aborts the signal the start function was given, and arms the stop timeout. A service that was running is closed at once; one that was booting is closed when its start function resolves, without a started line, and a start function that fails after it was told to stop is not a second failure. The stop timeout counts from that first cause, so it has to hold the whole grace of the service. A request the grace cuts is no failure of the stop: the close still resolves, the cut shows only as a request event with the outcome [`shutdown`](https://www.hyperfrontend.dev/docs/libraries/server/#api-RequestOutcome), and the exit code stays what it was. A fault is an uncaught exception or an unhandled rejection: the first begins a stop with exit code 1, so requests in flight keep the service's grace. While stopping, a fault writes its block, makes the exit code 1 and changes nothing else; only the first eight write a block, because with standard error closed each block comes back as one more fault. A fault whose value is the same as the one before it is ignored, since one rejection can reach both listeners.

After an uncaught exception the service therefore keeps draining, for at most the stop timeout, where Node.js advises against resuming. Ending at once would cut every request in flight for one bad background task; the bound and exit code 1 are the answer. Losing standard output is a fault like any other: a reader that closes its end turns the next line into one, which costs the clean exit code and not the drain.

The exit happens once. The runner arms the flush deadline, writes the pending fatal block, and asks standard output and then standard error for a callback on an empty write. The sink of the lines, when the service has one, is flushed beside them. When all have answered, or at the deadline, it removes its listeners, ends the process with the code and resolves its promise. The listeners stay installed through the flush on purpose: a signal or a fault that arrives during it is ignored there, where without them it would fall to the defaults of Node.js and change the exit code. From the moment the exit begins nothing more is written. A stop can therefore take the stop timeout and then the flush, 17 seconds with the defaults, and a supervisor that kills sooner ends a process that was still stopping.

#### Exit codes

| Code | Meaning                                                                                               |
| ---- | ----------------------------------------------------------------------------------------------------- |
| 0    | Stopped because it was asked to, by a signal or a closed IPC channel, and nothing failed on the way   |
| 78   | This deployment cannot start as it is: its release, its immutable section or its environment is wrong |
| 1    | Everything else: a start that failed or ran out of time, a fault, a stop that failed or was forced    |

A process that exited with code 78 will do so again until the deployment changes, which is what the code tells a supervisor. The three codes and the form of the started line are the contract; the wording of a detail line is for people.

#### Lines

The runner writes whole lines on standard output, one write each, and blocks on standard error, one write per block:

```text
started   = "started" [" port=" port] [" release=" sha256]
stopping  = "stopping cause=" ("signal signal=" signal / "disconnect" / "fault" / "start-timeout")
stopped   = "stopped"
fatal     = "fatal cause=" cause [" name=" name] [" code=" code] [" signal=" signal], then detail lines
port      = a decimal integer from 1 to 65535
sha256    = 64 lowercase hexadecimal characters
signal    = "SIGINT" / "SIGTERM" / "SIGBREAK"
cause     = "definition" / "release" / "immutable" / "environment" / "start-failed" / "start-timeout"
          / "uncaught-exception" / "unhandled-rejection" / "stop-failed" / "stop-timeout" / "forced"
turn      = "turn schedule=" value " outcome=" outcome " ms=" integer " failures=" integer [" since=" integer] *(" " name "=" value)
failure   = "failure code=" value " name=" value [" method=" value] [" route=" value / " path=" value] [" schedule=" value] [" cause=" value]
outcome   = "completed" / "failed" / "timed-out" / "stopped" / "lease-lost"
value     = a bare word of letters, digits and "_.:/@+-", or a quoted text cut at 256 units with every other character escaped
```

The started line is written once, when the start function has resolved: it says nothing about readiness. It carries the port when the started service has one, and the digest of the release manifest when the service is built. A reader takes both with `^started(?: port=([1-9][0-9]{0,4}))?(?: release=([0-9a-f]{64}))?$`. The stopped line is written when the started service's `close()` has resolved; a stop that had nothing to close, or whose close failed, ran out of time or was forced, writes none.

Every event given to the context's [`report`](https://www.hyperfrontend.dev/docs/libraries/server/#api-RunContext-prop-report) function is one more line on standard output, as [`formatEvent`](https://www.hyperfrontend.dev/docs/libraries/server/#api-formatEvent) writes it. The turn of a schedule and a failure are two of those lines; a field that is absent is left out, as the time since the last completion is on a schedule's first turn, and a turn's annotations follow in the order of each name's first write. A detail line of a fatal block is a list item (`  - ...`), a stack frame (`    at ...`) or, ahead of the started line only, a line of an error's message.

| Fatal cause         | Written when                                                                 | Exit code |
| ------------------- | ---------------------------------------------------------------------------- | --------- |
| definition          | The definition cannot be run; one list item per problem                      | 1         |
| release             | A built service's stamp, manifest or directory fails the release check       | 78        |
| immutable           | A built service runs with another immutable section than it was built with   | 78        |
| environment         | A variable is missing or malformed; one list item per problem, never a value | 78        |
| start-failed        | The start function threw, rejected or resolved nothing that can be closed    | 1         |
| start-timeout       | The start function did not settle in time; a stop follows                    | 1         |
| uncaught-exception  | A fault; a stop follows unless one is under way                              | 1         |
| unhandled-rejection | A fault; a stop follows unless one is under way                              | 1         |
| stop-failed         | The started service's `close()` threw or rejected                            | 1         |
| stop-timeout        | The close did not settle within the stop timeout                             | 1         |
| forced              | A signal was repeated a second or more after the stop began                  | 1         |

#### Shipped lines

A definition with a [`lines`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceDefinition-prop-lines) member has every line written from then on handed to the sink the member returned, after the stream took it: a fatal block line by line, an event as its one line. What a boot writes before its environment has loaded goes to the streams alone, since the sink is built from that environment. Without the member nothing changes.

The sink is contained. The function receives, beside the values, a report function of its own: what it is given is written to standard output and never handed to the sink, at any time and while the process exits too, so a sink can tell its own faults without shipping them. A function that throws, or returns neither a sink nor `null`, costs the service its shipped lines and one line on standard output, `failure code=lines-failed`, and the service starts. A write that throws or rejects is ignored. The exit waits for the flush no longer than for its streams, so a store that hangs delays an exit by two seconds at most and changes no exit code.

[`shipLines`](https://www.hyperfrontend.dev/docs/libraries/server/lines/#api-shipLines) is the sink of the [`/lines`](https://www.hyperfrontend.dev/docs/libraries/server/lines/) entry. It keeps one queue and one call at a time:

| Bound                     | Value                        | Past it                                                                                      |
| ------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------- |
| A line                    | 8192 UTF-16 units            | The line is cut. A unit takes at most six bytes of JSON text, so one line always fits a call |
| A call                    | 500 lines and 256 KiB        | The rest goes in the next call                                                               |
| The wait of a line        | 1 second                     | The batch is sent                                                                            |
| The time of a call        | 10 seconds                   | The call is aborted and counts as failed                                                     |
| The lines unsent          | 5000, and 4 MiB              | The oldest are dropped, `lines-dropped` is reported                                          |
| The pause after a failure | Doubles from 2 to 30 seconds |                                                                                              |
| A flush                   | 1.5 seconds                  | The call is aborted, the flush resolves                                                      |

Any status outside 200 to 299 is a failure, `lines-refused`, and so is a call that brings no answer, `lines-unreachable`. The batch goes back to the front of the queue, except for 400, 413 and 422, which judge the batch: sent again it would be refused again, and it would hold up every line behind it. A 401 is tried again, since a key often reaches a store after it reached the writer. A redirect is not followed, because it would carry the key elsewhere. Delivery is at least once for a batch whose answer was lost and at most once for every other: the store has no name for a batch to tell a repeat by, and the repeat carries the same times.

The three codes go to the report function the shipper was given, each distinct fault once until the store takes a batch again, so a key that is refused is told behind an outage too. A line written to the same sink while that function runs is dropped, so a failure to ship is not shipped even where the function ends in the sink.

A key is held to the characters of base64 and base64url, none of which the line format escapes, so the key stands in a line as it is and is masked there. A value is cut at 256 units before the shipper sees it, so one cut inside the key keeps the part ahead of the cut. The queue keeps no timer that holds the process open.

#### What is printed of a thrown value

Of a thrown value the runner prints the name when the value is an error with a plain identifier for a name, its code when that is upper-case text, as in `code=EADDRINUSE`, and up to twelve stack frames. A value that is not an error prints as `name=unknown` and nothing of itself.

The message is printed only ahead of the started line. There it is what explains a failed start, and the kernel's own construction errors are written to be read. Once requests are served a message can quote one, since a parser's error repeats its input, so after the started line no message is printed and no line of one: the frames say where, the name and the code say what.

The value is taken apart defensively, since reading a property of a foreign value can throw. The stack of an error begins with a header that holds its message, and a message can hold lines shaped like frames, so the header is located and cut before any line is taken as a frame; a stack in which the message cannot be located gives no frames.

Three ways for text to reach a log are left:

- **A message printed ahead of the started line can hold a secret.** The mask protects a secret until a start function reveals it; after that an error raised by the call it was given to may quote it.
- **A message replaced after its stack was read.** When the new message is the first line or lines of the old one, the header still seems to be located, and a later line of the old message that is shaped like a frame is printed as one.
- **A process started with `--unhandled-rejections=warn`**, on the command line or through the Node.js options variable. Under it Node.js prints a rejection's whole message itself, beside the runner's block, so a service is never started with that flag.

#### Causes to stop

| Cause         | From                                                                                                                                                    | Exit code when the stop goes well |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| signal        | An interrupt, terminate or break signal                                                                                                                 | 0                                 |
| disconnect    | The process's IPC channel closed                                                                                                                        | 0                                 |
| fault         | An uncaught exception or an unhandled rejection                                                                                                         | 1                                 |
| start timeout | The start function did not settle in [`startTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceDefinition-prop-startTimeoutMs) | 1                                 |

Only the first cause begins a stop. A start that ran out of time is stopped as any service that is still booting: the signal aborts and the start function has the stop timeout to settle. A start function that ignores the signal therefore holds a failed boot for both times, 45 seconds unless set.

While a service stops, a closed IPC channel is ignored. A repeated signal is ignored for the first second, since a terminal delivers an interrupt to the whole foreground group, and after that ends the process at once with `fatal cause=forced`.

#### Signals by platform

|                               | Linux and macOS                                           | Windows                                                          |
| ----------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------- |
| Interrupt (SIGINT)            | Ctrl+C in a terminal, or sent by a process; begins a stop | Ctrl+C in a console; begins a stop                               |
| Terminate (SIGTERM)           | What supervisors send; begins a stop                      | Never delivered: Windows has no such signal                      |
| Break (SIGBREAK)              | Not listened to                                           | Ctrl+Break in a console; begins a stop                           |
| A signal from another process | Delivered                                                 | Ends the process at once; no listener runs                       |
| A closed IPC channel          | Begins a stop                                             | Begins a stop: the one graceful stop another process can ask for |

A process started with an IPC channel, as a forked child is, stops gracefully when its parent disconnects or dies, on every platform. On Windows a console event and a closed channel are the only graceful stops: a supervisor that ends the process tree ends the service.

The runner acts on what reaches its process and on nothing else, so the start command of a service is `node <main>`, with nothing between the supervisor and the process. A wrapper such as a package script may keep the signal to itself, and the service then never learns that it was asked to stop.

### The build protocol

A service that runs from source needs none of this. A build tool that writes a service into a directory binds the code to that directory through three things:

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
sequenceDiagram
    participant Build as build tool
    participant Kernel as sealServiceBuild
    participant Main as built main
    participant Runner as runService
    participant Dir as output directory

    Build->>Kernel: the immutable section
    Kernel-->>Build: seal: a statement, the section's digest, the registration key
    Build->>Dir: the main, with the statement at its top
    Build->>Dir: hf-release.json, listing every other file
    Main->>Main: on load, the statement leaves a frozen stamp: its directory and the digest
    Main->>Runner: the definition
    Runner->>Runner: read the stamp
    Runner->>Dir: read hf-release.json as strict UTF-8, parse it in canonical form
    Runner->>Dir: verify: every listed file by size and SHA-256, and no file that is not listed
    Runner->>Runner: compare the digest of the definition's section with the stamp's
    Runner-->>Main: started line with the digest of hf-release.json, or exit 78
```

- **The seal.** [`sealServiceBuild`](https://www.hyperfrontend.dev/docs/libraries/server/#api-sealServiceBuild) returns one JavaScript statement for the top of a CommonJS main. The statement holds no path: it reads the main's own directory when the main is loaded, so a build does not depend on where it was made. The digest is the SHA-256 of the section as `JSON.stringify` writes it, with the keys in their own order, and a section that is no JSON value is refused.
- **The stamp.** The statement registers a frozen object on the global object under a registered symbol. The runner's own code holds the text of that symbol's key, so the stamp is found only by a main that reaches the runner.
- **The release check.** With a stamp, the runner refuses to boot unless the manifest beside the main parses in its canonical form, the directory holds exactly the listed bytes, and the section the definition carries hashes to the stamp's digest. A definition without a section skips the last comparison. A failure to read the directory is reported by the error's name and code, never as a verdict on a file.

The check runs ahead of the environment, so a wrong release reads no variable. Each refusal is exit code 78: starting the same directory again will not help. The digest of the manifest's bytes goes into the started line, where an operator compares it with what the build printed.

What this establishes is that the running code is the build that was made: a partial or mixed deployment, a file changed afterwards and a section that differs between build and boot are caught. It is not a defence against someone who can write to the directory, who can rewrite the main that holds the check. It also makes the output directory read-only by contract, since a file written beside the main is a file the manifest does not list.

The immutable section is frozen through its plain objects and arrays before the start function runs, from source as well as built, so a write to it throws in strict code. A value already frozen is not descended into, which is what ends a cycle, and an object of another class is left as it is.

### One request of the static server

A GET for a script, from a client that accepts brotli, through the listener that [`startStaticServer`](https://www.hyperfrontend.dev/docs/libraries/server/#api-startStaticServer) installs:

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
sequenceDiagram
    participant Client
    participant Listener as listener
    participant Guard as method guard
    participant Compression as compression
    participant Rules as header rules
    participant File as file step
    participant Disk as site root

    Client->>Listener: GET /app.js (Accept-Encoding: br)
    Listener->>Guard: request, context
    Guard->>Compression: next()
    Compression->>Rules: next()
    Rules->>File: next()
    File->>File: decode, refuse hidden segments, confine to the root
    File->>Disk: stats of the path and of each directory below the root, no link followed
    Disk-->>File: a regular file, no link above it
    File->>Disk: stored path of the root and of the file
    File->>File: refuse a stored name that is hidden
    File->>File: weak entity tag, compare with If-None-Match
    File->>Disk: read
    File-->>Rules: 200, type, length, entity tag (records the file path)
    Rules->>Rules: fold the rules that match the stored path over the headers
    Rules-->>Compression: 200 with the folded headers
    Compression->>Compression: negotiate, compress or reuse the cached bytes
    Compression-->>Guard: 200, Content-Encoding: br, Vary, new length
    Guard-->>Listener: response value
    Listener-->>Client: status, headers, body (no body for HEAD)
```

### The file step

The file step is terminal: it never calls the rest of the pipeline. Its answers, in the order they are decided:

| Condition                                                                                                                             | Answer                                              |
| ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| The path carries a malformed percent-encoding                                                                                         | 400                                                 |
| A segment is a dotfile or names the config file                                                                                       | 404                                                 |
| The decoded path resolves outside the root                                                                                            | 403                                                 |
| The path has no trailing slash and names a directory with an `index.html`, reached through no symlink and stored under no hidden name | 301 to the slashed form, query string kept          |
| The path is not a regular file (missing, a directory, or a symlink), or passes through a symlinked directory                          | 404                                                 |
| A name the file is stored under below the root is a dotfile or names the config file                                                  | 404                                                 |
| `If-None-Match` matches the entity tag under weak comparison                                                                          | 304 with the entity tag and no body                 |
| Otherwise                                                                                                                             | 200 with the content type, length, entity tag, body |

A URL ending in a slash resolves to that directory's `index.html`. The entity tag is weak and derived from the file's size and modification time, so it changes when a deployment replaces the file and costs no read. The redirect location is rebuilt from the resolved path, one encoded segment at a time, so a request that writes an authority into its URL is never answered with a location off this origin.

### The header rule fold

The header-rules step lets the file step answer first, then folds the plan's rules over the response headers in order. The fold itself is [`applyHeaderRules`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-applyHeaderRules) in the policy entry, which takes rules, a path and the headers a response already carries; the step only chooses the path.

1. A rule matches when the path starts with its prefix and ends with its suffix; a bound that is absent matches everything. The path is the served file's path relative to the root when the request reached a file, so a suffix of `.html` covers a directory URL, and the request path otherwise.
2. Each header of a matching rule replaces the header of the same name, compared without regard to case, so a later rule overrides an earlier one a header at a time and no header is ever present under two spellings. A header keeps the position it first took.
3. A rule's `Content-Length`, `Content-Encoding`, entity tag, `Transfer-Encoding` or [`Trailer`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Trailer) header is skipped, and so is its [`Connection`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Connection), `Keep-Alive`, [`Upgrade`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Upgrade) or [`TE`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/TE) header, in the static server and in a service alike.
4. An answer with a status of 400 or above takes no cache header of a rule as written. A rule's `Cache-Control`, [`Expires`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Expires), `Surrogate-Control`, `X-Accel-Expires` and any header whose name ends in `-Cache-Control` are skipped for it, so the lifetime written for a file is never given to the 404 answered in its place. When a rule that matches the path names one of them, the answer carries `Cache-Control: no-store` instead, in the place the header first took, so a rule that forbids caching is never loosened for an error. When no matching rule names one, the answer carries no cache header. Every other header of a matching rule is taken. A 200, a 304 and a 301 take every header of a matching rule.

A header policy follows the file that is served, not the spelling that reached it. On a file system that ignores letter case, `/HOST/index.html` reaches `host/index.html`, and a Windows short name or another Unicode normalisation reaches a file the same way. So the rules are matched against the file's path below the stored root, every link resolved and every name as its directory lists it. The file step looks up the stored path of the root and of the file once for each request that reaches a file, because it judges what is hidden by the same names, and the header rules and the compression cache read its answer instead of asking again. Each request is looked up afresh, so a root that is a link can be pointed at a new release while the server runs. Nothing is looked up for an answer that serves no file, except the index of a directory before a redirect to it.

The lookup turns a file into a 404 only when a name it is stored under is hidden. When it has no answer, or the stored file does not sit below the stored root, the file is served and the rules are matched against the path as resolved from the request. That is the stored path wherever the file system tells spellings apart, because no link below the root is followed. The bounds themselves are compared letter for letter, so a rule is written the way the directory lists the name.

The method guard answers before the header-rules step is reached, so it folds the same rules over its own 405, matched against the request path and with the cache headers treated as for any other error. Every answer of the built-in steps therefore carries the plan's headers; what a custom step answers by itself does not.

In a service the same fold is the step [`headerRules`](https://www.hyperfrontend.dev/docs/libraries/server/#api-headerRules), matched against the canonical request path. There the response has a say of its own, because a handler writes a `Cache-Control` where the file step writes none. A response whose `Cache-Control` carries the directive `no-store` or [`private`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Cache-Control#private) has refused a shared cache, and no rule loosens it: the value is read as directives separated by commas, without regard to letter case, to the whitespace around a directive or to an argument. Such a response keeps the header as it was written and takes no cache header of a rule, whatever its status and whether or not it sets a cookie, and it takes every other header of a matching rule. Every failure the kernel renders says `no-store`, so each leaves this way. A rule can only tighten such a response: where the rules that match the path end on a `Cache-Control` that carries `no-store`, the response leaves with `Cache-Control: no-store`. A response that says nothing about caching, or carries neither directive, takes the cache headers of a rule like any other header, so a handler whose answer belongs to one caller says [`private`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Cache-Control#private) or `no-store`. A step of the identity entry says [`private`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Cache-Control#private) for a handler that said nothing to a caller it identified, so a rule placed outside that step gives such an answer no lifetime.

### The policy expansion

A declared policy field is not a separate mechanism. [`expandHeaderPolicy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-expandHeaderPolicy) turns each into one rule that matches every path, and places them ahead of the authored rules so that an authored rule still overrides any header they set:

| Order | Source                                                                                                                    | Rule                                                                                                                                        |
| ----- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | [`embedders`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-ServeConfig-prop-embedders)                 | `Content-Security-Policy: frame-ancestors` with the sources as written, and `X-Frame-Options` for an empty list, `'none'` or `'self'` alone |
| 2     | [`permissionsPolicy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-ServeConfig-prop-permissionsPolicy) | `Permissions-Policy` with the features as written; no rule for an empty record                                                              |
| 3     | [`isolation`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-ServeConfig-prop-isolation)                 | The opener, embedder and resource policies                                                                                                  |
| 4     | [`headers`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-ServeConfig-prop-headers)                     | The authored rules, unchanged                                                                                                               |

Because the fold replaces whole values and `frame-ancestors` has no fallback directive, the expansion and the validators both judge every authored rule that sets `Content-Security-Policy` once embedders are declared. A value in which no comma-separated policy names the directive is refused for any rule. A rule that matches every path is also refused unless each of its lists equals the declared one token for token, since it would otherwise replace the declared list everywhere. A bounded rule with a list of its own is how one area of a site gets a different answer, and the report-only header is never judged.

Both judgements read a rule the way a browser and the fold do. A directive holding any character other than ASCII whitespace and visible ASCII is discarded whole by a browser, so [`frameAncestorsOf`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-frameAncestorsOf) reads it as absent. A prefix that is empty or `/` and a suffix that is empty exclude no path, so [`matchesEveryPath`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-matchesEveryPath) reads a rule carrying only those as a rule for every path. [`expandHeaderPolicy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-expandHeaderPolicy) runs the config validator over the four fields it reads, so a caller that never validated gets the same refusals and no rule built from unchecked input.

A source is checked against a grammar narrower than the one browsers accept: a scheme, a host of lowercase labels with an optional leading `*.` over at least two of them, and an optional port. Anything that would permit every origin, carry a path or depend on the page's own scheme is refused, and no message repeats the entry it is about. The [policy entry's page](./src/policy/README.md) lists each refusal.

### Compression

The compression step encodes a response only when all of these hold: the status is 200, there is a body of at least 1024 bytes, the content type is text, JavaScript, JSON, SVG or XML, no rule set `Cache-Control: no-transform`, and the client accepts brotli or gzip. Brotli is preferred and runs at quality 4. Compressed bytes are cached per file and encoding and reused while the file is stored where it was and its entity tag is unchanged, so a static deployment compresses each asset once per encoding. An entry is keyed by the served root, the file's path below it as the file system stores it, and the encoding, so the many spellings a volume that ignores letter case accepts for one file share one entry and cannot grow the cache. The entry also keeps the whole path the file was stored under: when a root that is a link is pointed at a new release, each file is compressed again and replaces the entry of the old release, even where the two files agree in size and modification time. Those two are all the entity tag holds, so a file replaced where it is stored by one that matches in both is the one change the cache cannot see, as a client's conditional request cannot: until the server restarts, a conditional request still answers 304 and a compressed answer still carries the old bytes. `Content-Length` is rewritten to the encoded size.

A 200 of a compressible type carries `Vary: Accept-Encoding` whether or not it was encoded, so a body under the threshold and a client that accepts neither encoding are marked too, and so are a HEAD and a 304 for such a file. The value is merged into whatever a rule already put there. A HEAD is never encoded and keeps the identity length. A response that a rule marked `no-transform` is returned untouched.

### Failure

A step that throws is answered with 500 and one line on the log sink. The 500 carries the header rules that match the request path, then `Cache-Control: no-store` whatever a rule set, so a fault is never cached under a lifetime written for the file. The other headers that give a response a lifetime are left off it for the same reason: [`Expires`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Expires), which a cache that reads no `Cache-Control` goes by, and `Surrogate-Control`, `X-Accel-Expires` and any targeted field whose name ends in `-Cache-Control`, such as `CDN-Cache-Control`, each of which a cache that reads it ranks above `Cache-Control`. The 400, 403, 404 and 405 of the built-in steps take none of these lifetimes either, nor a rule's `Cache-Control` as written, and neither does the 400 the listener answers before any step to a request that carries [`Authorization`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Authorization) or `Proxy-Authorization` more than once. One whose path a rule gave any of these headers is marked `Cache-Control: no-store` as the 500 is, and one under rules that name none for its path is sent with no cache header. A response Node.js refuses to write, such as one whose header bytes are illegal, is logged and answered with the same 500 once the headers already set and the reason phrase taken from the refused status are removed, so the failure never goes out under a file's length, entity tag or status text. When the rule headers are themselves what Node.js refuses, which a validated config rules out, the 500 is sent with no header at all. No single request takes the server down. A request Node.js cannot parse never reaches the listener: Node.js answers it itself with a bare 400, 408 or 431, which carries none of the plan's headers. [`listen`](https://www.hyperfrontend.dev/docs/libraries/server/#api-listen) rejects with the bind error instead of letting a refused port become an uncaught exception, and removes its error listener once the port is bound.

## Core Interfaces

The asynchronous contract and the runner, from the root entry:

```ts
import type { Readable } from 'node:stream'
import type { EnvironmentContract, EnvironmentShape, EnvironmentValues } from '@hyperfrontend/server/environment'
import type { LineSink } from '@hyperfrontend/server/lines'

interface ServiceRequest<Params extends object = RouteParams> extends StaticRequest {
  readonly path: string
  readonly query: QueryView
  readonly params: Params
  readonly body: RequestBody
}

interface ServiceResponse {
  readonly status: number
  readonly headers: Readonly<Record<string, string>>
  readonly cookies?: readonly string[]
  readonly body: Buffer | Readable | null
}

interface BaseContext {
  readonly signal: AbortSignal
  readonly client: ClientInfo
  annotate(name: string, value: string | number | boolean): void
  report(code: string, error: unknown): void
}

type StepContext<Needs extends object = NoContext> = BaseContext & Needs
type StepResult = ServiceResponse | Promise<ServiceResponse>
type Next<Adds extends object = NoContext> = (...extra: NoContext extends Adds ? [extra?: Adds] : [extra: Adds]) => Promise<ServiceResponse>

type Step<Needs extends object = NoContext, Adds extends object = NoContext> = (
  request: ServiceRequest,
  context: StepContext<Needs>,
  next: Next<Adds>
) => StepResult

type Handler<Needs extends object = NoContext, Params extends object = RouteParams> = (
  request: ServiceRequest<Params>,
  context: StepContext<Needs>
) => StepResult

interface ServiceHandle {
  readonly port: number
  readonly url: string
  close(): Promise<void>
}

interface StartedService {
  readonly port?: number
  close(): Promise<void>
}

interface RunContext {
  readonly signal: AbortSignal
  readonly report: (event: ServiceEvent) => void
}

interface LinesContext {
  readonly report: (event: ServiceEvent) => void
}

interface ServiceDefinition<Shape extends EnvironmentShape> {
  readonly environment: EnvironmentContract<Shape>
  readonly start: (values: EnvironmentValues<Shape>, context: RunContext) => StartedService | Promise<StartedService>
  readonly lines?: (values: EnvironmentValues<Shape>, context: LinesContext) => LineSink | null
  readonly immutable?: JsonValue
  readonly startTimeoutMs?: number
  readonly stopTimeoutMs?: number
}
```

A [`ServiceRequest`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceRequest) is structurally a [`StaticRequest`](https://www.hyperfrontend.dev/docs/libraries/server/#api-StaticRequest) and every [`StaticResponse`](https://www.hyperfrontend.dev/docs/libraries/server/#api-StaticResponse) is a [`ServiceResponse`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceResponse), which is what lets the static pipeline run as a step of a service. A [`ServiceHandle`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceHandle) is structurally a [`StartedService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-StartedService), so a service whose only resource is its listener returns the handle from its start function.

The synchronous contract, the serving plan and the policy:

```ts
import type { IncomingHttpHeaders } from 'node:http'
import type { PolicyIssueCode, ServeConfig } from '@hyperfrontend/server/policy'

interface StaticRequest {
  readonly method: string
  readonly url: string
  readonly headers: IncomingHttpHeaders
}

interface StaticResponse {
  readonly status: number
  readonly headers: Readonly<Record<string, string>>
  readonly body: Buffer | null
}

interface ServeStepContext {
  readonly config: ResolvedServeConfig
  filePath?: string
}

type ServeStep = (request: StaticRequest, context: ServeStepContext, next: () => StaticResponse) => StaticResponse

interface ResolvedServeConfig {
  readonly root: string
  readonly port: number
  readonly host?: string
  readonly headers: readonly ServeHeaderRule[]
  readonly log: boolean
  readonly sourcePath?: string
}

interface ServeHeaderRule {
  prefix?: string
  suffix?: string
  headers: Record<string, string>
}

type HeaderPolicy = Pick<ServeConfig, 'embedders' | 'permissionsPolicy' | 'isolation' | 'headers'>

interface PolicyIssue {
  readonly code: PolicyIssueCode
  readonly path: string
  readonly message: string
}

interface StaticServerHandle {
  readonly port: number
  readonly url: string
  close(): Promise<void>
}
```

The step and server contracts are exported from the root entry; [`ResolvedServeConfig`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-ResolvedServeConfig), [`ServeConfig`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-ServeConfig), [`ServeHeaderRule`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-ServeHeaderRule), [`HeaderPolicy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-HeaderPolicy) and [`PolicyIssue`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-PolicyIssue) from the [`/policy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/) entry. The context's file path is the one field a static step writes: the file step records what it resolved, and the header-rules and compression steps read it.

The forward entry's options and steps:

```ts
import type { Secret } from '@hyperfrontend/server/environment'

interface Upstream {
  readonly origin: string
  readonly name: string
  readonly plainHttpHosts?: readonly string[]
  readonly key?: Secret
  readonly keyHeader?: string
  readonly answerTimeoutMs?: number
  readonly requestTimeoutMs?: number
  readonly readIdleTimeoutMs?: number
  readonly streamIdleTimeoutMs?: number
  readonly maxBodyBytes?: number
  readonly idleCloseMs?: number
}

type ForwardDeps = ClockDeps
type HostTable<Needs extends object = NoContext> = Readonly<Record<string, Step<Needs>>>
type TrustedProxyHops = number | ((headers: Readonly<IncomingHttpHeaders>) => number)

declare function forward<Needs extends object = NoContext>(upstream: Upstream, deps?: ForwardDeps): Step<Needs>
declare function byHost<Needs extends object = NoContext>(table: HostTable<Needs>): Step<Needs>
```

[`TrustedProxyHops`](https://www.hyperfrontend.dev/docs/libraries/server/#api-TrustedProxyHops) is exported from the root entry, the rest from the forward entry.

## Links

- [README](./README.md): what the package is for, installation, a first service and a first static server.
- [environment](./src/environment/README.md): the entry that declares the environment a service reads.
- [forward](./src/forward/README.md): the entry that sends a request on to another service.
- [identity](./src/identity/README.md): the entry that says who is calling.
- [lines](./src/lines/README.md): the entry that ships a process's lines to a private store.
- [manifest](./src/manifest/README.md): the entry that writes, parses and verifies a release manifest.
- [policy](./src/policy/README.md): the entry that describes a serve config as data.
- [store](./src/store/README.md): the entry that holds the state a service keeps.
- [shield](./src/shield/README.md): the entry that keeps hostile clients out.
- [sqlite](./src/store/sqlite/README.md): the entry that keeps four of the stores in one SQLite file, and the store of lines in another.
