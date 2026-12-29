# Architecture

How [`@hyperfrontend/server`](https://www.hyperfrontend.dev/docs/libraries/server/) handles a request, runs the process around it, and limits how long each part may take.

A service is built in three layers:

- **[The runner](#the-runner)**, [`runService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-runService), starts the process, stops it when asked, and chooses its exit code.
- **[The listener](#one-exchange-of-a-service)**, [`startService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-startService), accepts connections, checks each request, and writes each response.
- **[Steps](https://www.hyperfrontend.dev/docs/libraries/server/#api-Step)** turn a request into a response. Your routes are steps, and so are the built-ins such as [`health`](https://www.hyperfrontend.dev/docs/libraries/server/#api-health) and [`cors`](https://www.hyperfrontend.dev/docs/libraries/server/#api-cors).

The static server works the same way, with fewer parts. The other entries, such as [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/) and [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/), give you steps and helpers to use inside these layers. For installation and a first service, see the [package overview](./README.md).

## System Overview

![The three layers of a service, one inside the next. The runner, runService, is the outer wall. It checks the release and the environment at boot, runs the schedules, and ends the process with exit code 0 when asked to stop, 78 for a bad deployment, or 1 for anything else. Inside it, the listener, startService, takes a request in as an empty ring. A check at the way in can refuse the request before any step. The request then passes through the steps health, cors and router, any of which may answer. The response leaves as a filled ring, past a timer, because every wait has a limit.](https://www.hyperfrontend.dev/media/server-layers/figure.webp)

### Three ways to answer a request

![Three columns, one per way, joined by a brace and a plus sign. The file handler has one root folder, no symlinks, a content type and the directory index. The static server is all of that, plus GET and HEAD only, compression, header rules, hidden dotfiles and conditional requests. The service is all of the static server, plus asynchronous steps, a router, body limits, streams, events and a graceful stop.](https://www.hyperfrontend.dev/media/server-three-ways/figure.webp)

Each way keeps everything the one before it does.

- **[File handler](https://www.hyperfrontend.dev/docs/libraries/server/#api-createStaticHandler)**, built by [`createStaticHandler`](https://www.hyperfrontend.dev/docs/libraries/server/#api-createStaticHandler) or [`serveFile`](https://www.hyperfrontend.dev/docs/libraries/server/#api-serveFile). It serves files from one folder and writes straight to a Node.js response, so it fits inside a request handler you already have.
- **[Static server](#one-request-of-the-static-server)**, built by [`createServeListener`](https://www.hyperfrontend.dev/docs/libraries/server/#api-createServeListener) or [`startStaticServer`](https://www.hyperfrontend.dev/docs/libraries/server/#api-startStaticServer). It serves a built site with the headers your plan declares.
- **[Service](#one-exchange-of-a-service)**, built by [`startService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-startService) or [`runService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-runService). It runs your own steps and routes, and finishes the requests in flight before it stops.

The static pipeline can also run inside a service, as a single step, through [`staticFiles`](https://www.hyperfrontend.dev/docs/libraries/server/#api-staticFiles). That works because the types line up: a [`ServiceRequest`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceRequest) is also a [`StaticRequest`](https://www.hyperfrontend.dev/docs/libraries/server/#api-StaticRequest), and a [`StaticResponse`](https://www.hyperfrontend.dev/docs/libraries/server/#api-StaticResponse) is also a [`ServiceResponse`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceResponse). In the same way, a [`ServiceHandle`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceHandle) is also a [`StartedService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-StartedService), so a start function with nothing to close but its listener can return the handle directly.

## Design Principles

1. **A response is a value until the listener writes it.** A step returns a status, headers and a body, and may change the response of the steps after it. Only the listener writes to the socket. So a step can be tested as a plain function, and a step that throws never leaves a response half written.

2. **Calling the next step always gives you a response.** A failure below becomes a response at [the boundary](#the-boundary), so `next()` never rejects. A step that adds a header to the response adds it to error responses too, with no try/catch.

3. **An error's message never leaves the process.** The client gets the status's standard reason phrase. The log gets a code and the error's name. For a failure you choose, throw [`httpError`](https://www.hyperfrontend.dev/docs/libraries/server/#api-httpError) with a status and a code.

4. **Every step sees the same path.** The listener decodes [the request target](#the-request-target) once, and refuses one that could be read two ways. So a guard and a route can never disagree about which path a request names.

5. **Data flows inward through a frozen context.** A step adds typed data when it calls the next step. The steps after it see the addition, and the steps before it never do. Nothing is kept in module state, so two services in one process, or two copies of the package in one bundle, cannot interfere.

6. **Only [`runService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-runService) touches the process.** [`startService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-startService) installs no listener on the process, reads no environment and writes to no stream. File reads, server creation, the event sink and every timer, including the clock, can be replaced. So a whole service can run in a test with no port, no disk and no real time.

7. **Every problem is reported at once, and no value is repeated.** Options, serve configs, environments and service definitions are checked when they are passed in. One error lists every problem. An unknown option name is a problem too, so a typo never leaves a setting at its default.

8. **The server owns the headers that describe the body and the connection.** It computes the length, the encoding and the entity tag from the bytes it sends, and decides the framing and whether a connection stays open. A header rule that sets one of these is ignored. A `Content-Security-Policy` rule that would drop the `frame-ancestors` directive a config's embedders declare is refused when the config loads, never patched.

## Module Composition

Each entry has one job, and plugs into one of the layers above:

| Entry                                                                                | What it gives you                                                          | Where it plugs in                                                                                                                            |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| root                                                                                 | The runner, the listener, the built-in steps, schedules, the static server | All three layers                                                                                                                             |
| [`/environment`](https://www.hyperfrontend.dev/docs/libraries/server/environment/)   | A declaration of the variables a service reads                             | The runner checks it before the start function runs                                                                                          |
| [`/manifest`](https://www.hyperfrontend.dev/docs/libraries/server/manifest/)         | The manifest of a built release                                            | The runner checks it before the environment                                                                                                  |
| [`/lines`](https://www.hyperfrontend.dev/docs/libraries/server/lines/)               | A sink that ships what the runner prints                                   | The runner, through the definition's [`lines`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceDefinition-prop-lines) member |
| [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/)         | Authenticators, identity steps and sign-in routes                          | [Steps](#identity-in-the-pipeline)                                                                                                           |
| [`/shield`](https://www.hyperfrontend.dev/docs/libraries/server/shield/)             | Steps that keep hostile clients out                                        | Steps, before and after the router                                                                                                           |
| [`/forward`](https://www.hyperfrontend.dev/docs/libraries/server/forward/)           | A step that sends a request on to another service                          | A step, with its upstream's limits                                                                                                           |
| [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/)               | Store interfaces, built-in stores, a rate limit                            | [Opened by the start function](#the-stores), used by steps and schedules                                                                     |
| [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) | The same stores in one SQLite file                                         | The same, on Node.js 24 or later                                                                                                             |
| [`/policy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/)             | A serve config and the header rules it expands to                          | The static server's plan                                                                                                                     |

No entry re-exports another, and no entry imports [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/). So it is the only entry that needs Node.js 24.

## Data Flow

### One exchange of a service

An exchange is one request and its response:

1. The listener reads the head, decodes [the request target](#the-request-target), and refuses some requests [before any step](#answers-no-step-sees).
2. The steps run in order, each with a frozen request and context. The body is read only when a handler asks for it.
3. Whatever happens below, [the boundary](#the-boundary) hands the listener one response value.
4. The writer sends it, with [a limit on each wait](#bounds) for the client or for a stream.
5. One request event goes to the sink, with the exchange's [outcome](#outcomes-and-events).

### The request target

The listener decodes the path once, before any step, and never cleans it up. Instead it answers 400 to:

- a target that does not start with a slash, or holds a character outside visible ASCII;
- a segment that is badly encoded or not UTF-8;
- a segment that decodes to `.` or `..`, or holds a slash, a backslash, a control character, a line or paragraph separator, or a bidirectional control character;
- an empty segment anywhere but at the end.

A trailing slash is kept, so `/a/` and `/a` are different paths, and no route redirects one to the other. The raw target is still on the request. Browsers already encode paths this way, so normal clients are unaffected.

### The boundary

The boundary wraps every call to the rest of a pipeline, including the listener's call to the first step:

| What happened below                                                                                                              | What the caller gets                                                               | What is logged                                        |
| -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------- |
| A valid response was returned                                                                                                    | That response                                                                      | Nothing                                               |
| An [`HttpError`](https://www.hyperfrontend.dev/docs/libraries/server/#api-HttpError) was thrown                                  | Its status and headers, the reason phrase as plain text, `Cache-Control: no-store` | Its code, on the request's line                       |
| Anything else was thrown                                                                                                         | The same, as a 500                                                                 | A failure event `step-failed` with the name           |
| A stream body that failed with an [`HttpError`](https://www.hyperfrontend.dev/docs/libraries/server/#api-HttpError) was returned | That error, as if it were thrown; the stream is destroyed                          | Its code, on the request's line                       |
| Any other invalid response, or a stream already read or failed, was returned                                                     | The same 500; the stream is destroyed                                              | A failure event `invalid-response` or `stream-failed` |

A response is valid when its status is from 200 to 599, Node.js accepts its headers, none is spelled twice or controls the connection, and its body is empty, a buffer, or a stream nobody has read. A step may call the next step only once. If no step answers, the pipeline answers 404.

### Answers no step sees

The listener answers these itself, and no step runs. So [`cors`](https://www.hyperfrontend.dev/docs/libraries/server/#api-cors) and [`headerRules`](https://www.hyperfrontend.dev/docs/libraries/server/#api-headerRules) add nothing to them, and a browser on another origin sees a network error.

| Request                                                                                                                                              | Answer | Failure code                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ----------------------------- |
| [`Authorization`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Authorization) or `Proxy-Authorization` sent more than once              | 400    | `repeated-credential`         |
| A host header sent more than once                                                                                                                    | 400    | `repeated-host`               |
| A transfer coding other than chunked alone                                                                                                           | 501    | `unsupported-transfer-coding` |
| Chunked framing on HTTP/1.0                                                                                                                          | 400    | `malformed-framing`           |
| An [`Expect`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Expect) other than `100-continue`                                            | 417    | `expectation-failed`          |
| A request the [`trustedProxyHops`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceOptions-prop-trustedProxyHops) function failed on | 500    | `trusted-hops-invalid`        |
| A header block over the size Node.js allows                                                                                                          | 431    | `header-overflow`             |
| A head, or a whole request, that did not arrive in time                                                                                              | 408    | `request-timeout`             |
| A body that fell silent while the listener read it                                                                                                   | 408    | `request-idle`                |
| Any other request the parser refuses                                                                                                                 | 400    | `malformed-request`           |
| A reset, a client that closed mid-message, or a connection that never sent a byte                                                                    | None   | None: the socket is destroyed |

Node.js itself also refuses ambiguous framing, and an HTTP/1.1 request with no host header.

### Outcomes and events

Each exchange gets one outcome. The first cause decides it.

| Outcome                                                                               | Set when                                                                    |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| [`sent`](https://www.hyperfrontend.dev/docs/libraries/server/#api-RequestOutcome)     | The response finished                                                       |
| `client-closed`                                                                       | The client left, or the connection failed, before the response finished     |
| `request-timeout`                                                                     | The request did not arrive in time                                          |
| `write-stalled`                                                                       | The client took longer than the write limit to read                         |
| `write-failed`                                                                        | A stream failed or fell silent after its first byte, or a write was refused |
| [`shutdown`](https://www.hyperfrontend.dev/docs/libraries/server/#api-RequestOutcome) | The grace period ran out with the exchange in flight                        |

The request's signal aborts for every outcome but [`sent`](https://www.hyperfrontend.dev/docs/libraries/server/#api-RequestOutcome). The request event names the route, never the path of a known route, and never logs the query string. A failure event holds a code and the error's name, never its message. The listener's own codes are `step-failed`, `invalid-response`, `stream-failed`, `stream-idle`, `write-failed`, `readiness-check-failed`, `request-timeout`, `request-idle`, `header-overflow`, `malformed-request`, `trusted-hops-invalid` and `server-error`. Schedules, [identity](https://www.hyperfrontend.dev/docs/libraries/server/identity/#annotations), [forwarding](https://www.hyperfrontend.dev/docs/libraries/server/forward/#failures), [shipped lines](https://www.hyperfrontend.dev/docs/libraries/server/lines/) and the [shield](https://www.hyperfrontend.dev/docs/libraries/server/shield/) list their own.

### Connections and the drain

When a service closes:

1. It stops accepting connections, and closes idle ones at once.
2. Requests in flight keep running. Each connection's last response carries `Connection: close`.
3. When [`graceMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceOptions-prop-graceMs) runs out, requests still in flight end as [`shutdown`](https://www.hyperfrontend.dev/docs/libraries/server/#api-RequestOutcome): their signal aborts and their socket is destroyed.

The close waits for requests only, not for work a handler started that outlives its request.

An answer sent while the request body is still arriving, such as an early 401 or 413, is not followed by an immediate close. The listener reads and drops the rest of the body for up to [`lingerMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceOptions-prop-lingerMs), so the client reads the answer instead of a reset.

### Bounds

![One exchange on a kept-alive connection, in five stretches: head, body, steps, response and idle. Each row is one option and its bar covers the stretches it limits. headersTimeoutMs limits the head, until the header block arrives. requestTimeoutMs limits the body, until the whole request arrives. readIdleTimeoutMs limits each pause while the client sends the body. A route's timeoutMs limits the body and the steps, until the route returns its answer. streamIdleTimeoutMs limits each pause of your stream, and writeIdleTimeoutMs each wait for the client to read, during the response. keepAliveTimeoutMs limits the idle stretch, until the next request begins. requestTimeoutMs, readIdleTimeoutMs, timeoutMs and streamIdleTimeoutMs can be set per route.](https://www.hyperfrontend.dev/media/server-bounds/figure.webp)

Every limit has a default, listed with its option in [`ServiceOptions`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceOptions) and [`RouteOptions`](https://www.hyperfrontend.dev/docs/libraries/server/#api-RouteOptions). A route's limits apply only to requests a router sends to it. The request limit still counts from the moment the request arrived. Node.js enforces [`headersTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceOptions-prop-headersTimeoutMs) and [`keepAliveTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceOptions-prop-keepAliveTimeoutMs) itself, and checks the first only every few seconds. Every other limit runs on the service's clock, fires on time, and follows a clock a test replaces.

A route's [`timeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-RouteOptions-prop-timeoutMs) answers 503 and aborts the handler's signal, but cannot stop the handler: one that ignores its signal keeps running after its response is gone. A service sets no cap on connections or pipelined requests, no limit on how long a whole response takes, and no minimum upload rate. Those are the proxy's to set.

Three settings must fit around the proxy and the supervisor. The guide [Run a service under a supervisor and a proxy](https://www.hyperfrontend.dev/docs/guides/run-a-node-service-under-a-supervisor-and-a-proxy/) walks through each one.

- Set [`keepAliveTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceOptions-prop-keepAliveTimeoutMs) higher than the proxy's idle timeout. Otherwise the proxy reuses connections the service is closing, and you see random 502s.
- Fit the stop timeouts inside each other, as [the runner](#the-runner) shows: [`graceMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceOptions-prop-graceMs) below [`stopTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceDefinition-prop-stopTimeoutMs), and the supervisor's kill timeout above the stop timeout plus the flush.
- Take the instance out of the proxy's rotation before stopping it. The service refuses new connections from the moment a stop begins.

### Schedules

[`startSchedule`](https://www.hyperfrontend.dev/docs/libraries/server/#api-startSchedule) runs one function, the turn, on an interval, beside a service or alone. One turn runs at a time, and the interval counts from the end of the last one. To stop a turn, the schedule aborts the turn's signal and waits for it.

- **A memory** keeps when the last completed turn started, so the interval survives a restart.
- **A lease** lets one replica of several run each turn. It needs a memory, so replicas respect the interval, and a turn deadline, so a hung turn cannot keep every replica out.

#### Turn outcomes

| Outcome                                                                             | What follows                                                                           |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [`completed`](https://www.hyperfrontend.dev/docs/libraries/server/#api-TurnOutcome) | The event is logged, then the memory is written, then the next wait begins             |
| [`failed`](https://www.hyperfrontend.dev/docs/libraries/server/#api-TurnOutcome)    | A retry, or the next interval                                                          |
| `timed-out`                                                                         | Its signal aborts. Nothing starts until it settles; then a retry, or the next interval |
| [`stopped`](https://www.hyperfrontend.dev/docs/libraries/server/#api-TurnOutcome)   | Nothing: the schedule has ended                                                        |
| `lease-lost`                                                                        | No write and no retry; a new cycle once the turn settles                               |

Because the event is logged before the memory is written, a crash between the two repeats one turn after a restart but never loses its log line. A retry waits for the retry policy's delay, or the interval if that is shorter.

#### What a lease does not guarantee

A lease keeps turns apart in the normal case. It is not a lock:

- A holder paused for longer than the lease time overlaps the next holder.
- A turn that ignores its signal after losing the lease runs alongside the next one.
- Replicas must agree on the time to within one interval. A record up to one interval in the future counts as now. One further ahead is reported as `schedule-memory-ahead` and ignored: at once without a lease, and with one only after it has been seen for a whole interval.
- If no replica stays up that long, a record from a clock far in the future is never overruled. Delete that schedule's record from its memory.
- A turn that used up its retries records no completion. So it can run up to its attempts on each replica, once per interval.

#### Schedule failures

Every failure event of a schedule names the schedule. A memory or lease call that does not answer within ten seconds counts as failed.

| Code                                                                       | Reported when                                                                                                                                                                  |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `schedule-memory-read`                                                     | A read failed or returned something that is not a time. Without a lease the schedule acts as if there were no record; with one it runs nothing until one lease time has passed |
| `schedule-memory-ahead`                                                    | A record more than one interval ahead was read; once per value                                                                                                                 |
| `schedule-memory-write`                                                    | A write failed                                                                                                                                                                 |
| `schedule-lease-acquire`, `schedule-lease-renew`, `schedule-lease-release` | That call failed                                                                                                                                                               |

#### Closing a schedule

A service closes its schedules before its listener. Closing waits for the turn in flight to finish once its signal aborts, then gives the memory write and the lease release at most two seconds each. That time comes out of [`stopTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceDefinition-prop-stopTimeoutMs) together with [`graceMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceOptions-prop-graceMs). If your turn needs longer to wind down, raise the stop timeout.

- A turn that completes during the stop is still written to the memory.
- A turn abandoned at its deadline keeps its lease until the lease expires.
- Awaiting the close from inside the schedule's own turn waits until the turn's deadline.

### Identity in the pipeline

An identity step from [`/identity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/) sits among your steps. It asks its authenticators, settles on one caller, and passes that caller inward, frozen, through the context. The steps before it never see a caller.

- Two explicit credentials, such as a token and a key, are refused rather than chosen between. So is an [`Authorization`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Authorization) scheme that no authenticator claims.
- A credential that cannot be checked, because what it is checked against cannot be reached, is a 503. It is never a refusal and never a pass.
- A response that sets a cookie leaves the step with exactly `Cache-Control: no-store`. An answer to an identified caller that says nothing about caching gets [`private`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Cache-Control#private), so a header rule outside the step cannot give it a shared lifetime. A rule meant to let such answers be cached must sit inside the identity step.

The identity page lists [every code by status](https://www.hyperfrontend.dev/docs/libraries/server/identity/#codes-by-status) and [what a log line can carry](https://www.hyperfrontend.dev/docs/libraries/server/identity/#annotations).

### The stores

A service opens its stores in its start function and closes them last, after its schedules and its listener. So no request in flight finds a store closed.

- **Every operation returns a promise** and never throws directly. A store's rejection is a [`StoreError`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-StoreError), which is also an [`HttpError`](https://www.hyperfrontend.dev/docs/libraries/server/#api-HttpError). Uncaught, it answers [500, 503 or 507](https://www.hyperfrontend.dev/docs/libraries/server/store/#failures).
- **Times come from the store's own clock**, so a lifetime is always a duration, never a time the caller gives.
- **Every built-in store passes one shared test suite** for its interface, so code written against an interface works with any of them. Compare-and-set, take, a write against a document's version, and leasing a job are atomic in every one.

How the SQLite file changes between releases is on the [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/#upgrades-and-rollbacks) page.

### The runner

![The life of a service's process under runService, and the timeouts of its stop. Along the top, the runner checks a built service's release, its immutable section and its environment; a failed check exits with 78. Then the start function runs; if it fails, the exit code is 1. When it resolves, the runner prints the started line and the service runs, until a signal, a disconnect or a fault begins the stop, which ends in exit code 0. Below, the stop is drawn again at full width, from the moment it begins and new connections are refused. graceMs, where requests in flight finish, fits inside stopTimeoutMs, where close settles. The flush of the output follows. The supervisor's kill timeout, drawn dashed, must be longer than all of these.](https://www.hyperfrontend.dev/media/server-runner/figure.webp)

[`runService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-runService) checks the service definition first, then a built service's [release](#the-build-protocol), then its environment, and only then calls the start function. Once the start function resolves, it prints the started line, which does not mean the service is ready.

- **A crash** is an uncaught exception or an unhandled rejection. The first one starts a stop with exit code 1, and requests in flight still get the grace period. Losing stdout counts as a crash.
- **The exit happens once.** The runner flushes stdout, stderr and any [log shipping](https://www.hyperfrontend.dev/docs/libraries/server/lines/) sink, waiting at most two seconds, then ends the process.

#### Exit codes

| Code | Meaning                                                                                               |
| ---- | ----------------------------------------------------------------------------------------------------- |
| 0    | Stopped because it was asked to, by a signal or a closed IPC channel, and nothing failed on the way   |
| 78   | This deployment cannot start as it is: its release, its immutable section or its environment is wrong |
| 1    | Everything else: a start that failed or ran out of time, a fault, a stop that failed or was forced    |

A process that exited with 78 will do so again until the deployment changes, which is exactly what the code tells a supervisor. The three codes and the format of the started line are the stable contract. The wording of detail lines is for people and may change.

#### Lines

The runner writes whole lines to stdout, one write each, and fatal blocks to stderr, one write per block:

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

- **The started line** includes the port when there is one, and the release manifest's digest when the service was built. A tool can read both with `^started(?: port=([1-9][0-9]{0,4}))?(?: release=([0-9a-f]{64}))?$`.
- **The stopped line** is printed only when the service's `close()` finished successfully.
- **Event lines.** Every event passed to the context's [`report`](https://www.hyperfrontend.dev/docs/libraries/server/#api-RunContext-prop-report) function becomes one line, formatted by [`formatEvent`](https://www.hyperfrontend.dev/docs/libraries/server/#api-formatEvent).
- **Fatal blocks.** Each detail line is a list item (`  - ...`), a stack frame (`    at ...`), or, before the started line only, a line of the error's message.

| Fatal cause                             | Written when                                                                 | Exit code |
| --------------------------------------- | ---------------------------------------------------------------------------- | --------- |
| definition                              | The definition cannot be run; one list item per problem                      | 1         |
| release                                 | A built service's stamp, manifest or directory fails the release check       | 78        |
| immutable                               | A built service runs with another immutable section than it was built with   | 78        |
| environment                             | A variable is missing or malformed; one list item per problem, never a value | 78        |
| start-failed                            | The start function threw, rejected or resolved nothing that can be closed    | 1         |
| start-timeout                           | The start function did not settle in time; a stop follows                    | 1         |
| uncaught-exception, unhandled-rejection | A fault; a stop follows unless one is under way                              | 1         |
| stop-failed                             | The started service's `close()` threw or rejected                            | 1         |
| stop-timeout                            | The close did not settle within the stop timeout                             | 1         |
| forced                                  | A signal was repeated a second or more after the stop began                  | 1         |

#### What is printed of a thrown value

A fatal block prints the error's name when it is a plain identifier, its code when that is upper-case text, as in `code=EADDRINUSE`, and up to twelve stack frames. A thrown value that is not an error prints as `name=unknown`. The message is printed only before the started line, where it explains a failed start. After that a message might quote part of a request, so it is never printed.

Two ways remain for text you did not mean to log:

- **A start error can quote a secret.** A secret is masked until the start function reveals it, and an error from the call it is passed to may then quote it.
- **`--unhandled-rejections=warn` makes Node.js print the whole message of a rejection itself.** Never start a service with that flag.

#### Causes to stop

| Cause         | From                                                                                                                                                    | Exit code when the stop goes well |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| signal        | SIGINT or SIGTERM, and SIGBREAK on Windows                                                                                                              | 0                                 |
| disconnect    | The process's IPC channel closed                                                                                                                        | 0                                 |
| fault         | An uncaught exception or an unhandled rejection                                                                                                         | 1                                 |
| start timeout | The start function did not settle in [`startTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceDefinition-prop-startTimeoutMs) | 1                                 |

Only the first cause starts a stop.

- A repeated signal is ignored for the first second, because a terminal sends an interrupt to every process in its foreground group. After that, a repeated signal ends the process at once with `fatal cause=forced`.
- A closed IPC channel is ignored while the service is already stopping.
- A hangup signal is left to Node.js, so a service started in a terminal stops at once, without draining, when the terminal closes.
- Windows has no SIGTERM, and a signal from another process ends the process at once. There, a graceful stop comes from Ctrl+C or Ctrl+Break in the console, or from closing the IPC channel.
- The runner only sees signals that reach its own process. So start a service as `node <main>`, with nothing between it and the supervisor. A wrapper such as `npm run` may keep the signal to itself.

### The build protocol

A service that runs from source needs none of this. When a build tool writes a service into a directory, [`sealServiceBuild`](https://www.hyperfrontend.dev/docs/libraries/server/#api-sealServiceBuild) gives it one statement to put at the top of the CommonJS main. The statement holds no path, so the build works wherever it is moved. When the main loads, the statement leaves a stamp of its own directory and of the immutable configuration's digest.

With a stamp, the runner refuses to start, with exit code 78, unless the [release manifest](https://www.hyperfrontend.dev/docs/libraries/server/manifest/) is in its exact canonical form, the directory holds exactly the listed files, and the definition's immutable configuration matches the digest. This proves the running code is the build that was made. It catches a partial or mixed deployment, a file changed afterwards, and configuration that differs between build and start. It does not stop someone who can write to the directory, since they can also rewrite the check. So nothing may write into the output directory.

### One request of the static server

The static server runs its four built-in steps after any of your own, in this order: method guard, compression, header rules, file. The order is behaviour:

- **Header rules run before compression sees the response.** So a rule's `Cache-Control: no-transform` turns compression off, and a rule's content type decides whether a body is compressible.
- **Your own steps see each request first and each response last.** An answer your step returns directly gets no header rules.

Rules are folded onto the response by [`applyHeaderRules`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-applyHeaderRules), and matched against the path of the file actually served. The [`/policy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/) page explains how rules match and which fields expand into which rules.

#### The file step

| Condition                                                                                      | Answer                                     |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------ |
| The path carries a malformed percent-encoding                                                  | 400                                        |
| The path, or the name the file is stored under, holds a dotfile or an `hf-serve.config.*` file | 404                                        |
| The decoded path resolves outside the root                                                     | 403                                        |
| The path names a directory with an `index.html` but has no trailing slash                      | 301 to the slashed form, query string kept |
| The path is missing, not a regular file, or passes through a symlink below the root            | 404                                        |
| `If-None-Match` matches the entity tag                                                         | 304, no body                               |
| Otherwise                                                                                      | 200                                        |

The root itself may be a symlink, as a deploy directory often is. The hidden-name check runs again on the stored name, so a different letter case or a Windows short name cannot reach a hidden file. The entity tag is weak, built from the file's size and modification time. These checks assume only the deployment can write to the root: someone who can swap a folder for a link between a check and the read gets past them, and a hard link is served like any file.

#### Compression

The compression step compresses a response only when all of these hold:

- the status is 200;
- the body is at least 1024 bytes;
- the content type is text, JavaScript, JSON, SVG or XML;
- no rule set `Cache-Control: no-transform`;
- the client accepts brotli or gzip, with brotli preferred.

It never compresses a HEAD. Compressed bytes are cached per file and per encoding, while the file's real path and entity tag stay the same. **A file replaced in place by one with the same size and modification time keeps getting 304s and the old compressed bytes until a restart.** Switching the root symlink to a new release is always seen.

A 200 of a compressible type carries `Vary: Accept-Encoding` whether or not it was compressed, and so do a HEAD and a 304 for such a file.

#### Failure

When a step throws, the static server answers 500 with the header rules that match the path, but always with `Cache-Control: no-store` and no other caching header. So a fault is never cached for as long as the file would have been. [`listen`](https://www.hyperfrontend.dev/docs/libraries/server/#api-listen) rejects when the port cannot be bound, instead of crashing the process. A request Node.js cannot parse never reaches the server's code, and Node.js answers it without the plan's headers.

## Links

- [Package overview](./README.md): what the package is for, how to install it, a first service and a first static server.
- The pages of [environment](./src/environment/README.md), [forward](./src/forward/README.md), [identity](./src/identity/README.md), [lines](./src/lines/README.md), [manifest](./src/manifest/README.md), [policy](./src/policy/README.md), [shield](./src/shield/README.md), [store](./src/store/README.md) and [sqlite](./src/store/sqlite/README.md): what each entry does, its codes and its limits.
- [Guides for this package](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Fserver): building, testing, securing and running a service.
