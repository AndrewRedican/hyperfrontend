# Architecture

How [`@hyperfrontend/features`](https://www.hyperfrontend.dev/docs/libraries/features/) turns a host page and a feature app into one session: a contract, a frame the host owns, and a package the host installs.

[`@hyperfrontend/nexus`](https://www.hyperfrontend.dev/docs/libraries/nexus/) carries the messages. This package owns everything around the channel: the frame and its size, whether the feature is alive, how a session closes, and the build that packages a feature for its hosts.

---

## System overview

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
flowchart LR
    subgraph FeatureTeam["FEATURE TEAM"]
        direction TB
        Src["feature.config.* + contract"]
        App["feature app<br/>createFeature()"]
    end
    Shell["shell package<br/>runtime + contract + URL"]
    subgraph HostTeam["HOST TEAM"]
        Page["host page"]
    end
    Src -->|"hf build"| Shell
    Shell -->|"npm install"| Page
    Page <-->|"one nexus channel:<br/>contract messages only"| App
```

The feature team builds its app with the hostee SDK and runs `hf build`, which writes a shell package: the host runtime, the contract and the feature's URL, in one package that installs nothing else. The host team installs it and opens the feature in a display mode. At runtime the host page loads the feature from its own URL, and the two talk over one channel. The contract is all they share, so neither side imports the other's code.

---

## Design principles

1. **The contract is the only coupling.** Each side lists what it emits and what it accepts in a [`FeatureContract`](https://www.hyperfrontend.dev/docs/libraries/features/#api-FeatureContract). A send outside the sender's own contract throws in the sender's frame, and so does a payload that fails the entry's [`schema`](https://www.hyperfrontend.dev/docs/libraries/features/#api-ActionDescription-prop-schema). An inbound type the receiver does not accept is dropped, and an inbound payload that fails its schema is dropped with an `invalid-payload` error. Only a required action or an incompatible version refuses a connection, so a contract can grow one side at a time.
2. **The host owns presentation; the feature declares what it supports.** The feature lists its display modes once, in `feature.config.*`. The host picks one per open and decides the frame's size; the feature never sizes its own frame.
3. **A shell is self-contained.** A host installs one package and inherits no transitive installs: the contract is inlined and the feature's direct dependencies are bundled.
4. **Security is chosen, and fails closed.** `protocol: 'none'` is the default for local work, and `hf build` refuses it unless it is explicit and paired with `--allow-open`. A side that cannot run the chosen protocol is refused rather than downgraded to plaintext.
5. **Capability flows from the host.** The feature declares the browser [`permissions`](https://www.hyperfrontend.dev/docs/libraries/features/#api-FeatureConfig-prop-permissions) it needs, the build bakes them into the shell and discloses them in `metadata.json`, and the host may replace the list. Containment through [`sandbox`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-ShellOptions-prop-sandbox) is the host's decision alone and is never baked.
6. **Nx is optional.** The SDK, the CLI and the dev server need no build tool. The Nx generators and executors under `/nx/*` delegate to the same CLI, using the workspace's `@nx/devkit` when it is installed.

---

## The runtime stack

A session runs on four packages, and each documents its own layer. A shell bundles the layers its session uses, so a host installs none of them by name.

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
flowchart TB
    Host["host page<br/>shell handle"] --> Features
    Feature["feature app<br/>feature handle"] --> Features
    Features["@hyperfrontend/features<br/>frame · presentation · liveness · closing"]
    Features --> Nexus["@hyperfrontend/nexus<br/>broker · channel · handshake · contracts"]
    Nexus -->|"when a protocol is chosen"| Protocol["@hyperfrontend/network-protocol<br/>hello exchange · sealed frames · replay rejection"]
    Protocol --> Crypto["@hyperfrontend/cryptography<br/>ECDH · HKDF · AES-GCM · PBKDF2"]
    Nexus --> Wire["postMessage"]
    Protocol --> Wire
```

| Package                                                                                             | Owns                                                                                               |
| --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| [`@hyperfrontend/features`](https://www.hyperfrontend.dev/docs/libraries/features/)                 | The frame and its size, display modes, the watchdog, the close exchange, the shell build           |
| [`@hyperfrontend/nexus`](https://www.hyperfrontend.dev/docs/libraries/nexus/)                       | One broker per window, one channel per counterpart, the handshake, origin pinning, contract checks |
| [`@hyperfrontend/network-protocol`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/) | The per-session keys, the wire format, sealing, opening and replay rejection                       |
| [`@hyperfrontend/cryptography`](https://www.hyperfrontend.dev/docs/libraries/cryptography/)         | The primitives, taken from the platform's Web Crypto API or `node:crypto`                          |

The [Nexus architecture](https://www.hyperfrontend.dev/docs/libraries/nexus/architecture/) and the [network protocol architecture](https://www.hyperfrontend.dev/docs/libraries/network-protocol/architecture/) describe their layers in depth.

With a protocol chosen, every product message crosses the wire sealed, and the handlers on both sides see only plaintext:

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
sequenceDiagram
    participant Host as HOST
    participant HostSec as Envelope (host)
    participant FeatureSec as Envelope (feature)
    participant Feature as FEATURE

    Host->>HostSec: send('DATA', payload)
    Note over HostSec: next counter, seal with AES-GCM
    HostSec->>FeatureSec: postMessage (sealed frame)
    Note over FeatureSec: reject a replayed counter, open
    FeatureSec->>Feature: on('DATA', payload)
```

The envelope and the primitives have browser and Node.js entry points with the same API, so a server-side counterpart can speak the protocol a browser feature speaks.

---

## Opening a session

<p align="center">
  <img width="640" height="360" src="https://www.hyperfrontend.dev/media/feature-session/hero.gif" alt="A feature window docks into a slot on a host page; three dots cross the wire between them and it turns solid; the host measures the slot and the feature fills it; beats pulse from the feature once a second; then one order-placed message crosses">
</p>

The host mounts the frame hidden, and both sides run the nexus [handshake](https://www.hyperfrontend.dev/docs/libraries/nexus/architecture/#the-handshake). Either side may start first, and unanswered frames are retried, so neither depends on the other having loaded. Messages sent before the handshake completes wait in a queue. When it completes, the session opens on both sides, the queue flushes, the host reveals the frame and announces the display mode and the frame's size.

The handshake is where a session can be refused. Each side refuses a counterpart that:

- sends a contract that is not valid;
- does not emit an [`accepted`](https://www.hyperfrontend.dev/docs/libraries/features/#api-FeatureContract-prop-accepted) type it marks `required: true`;
- presents an incompatible contract [`version`](https://www.hyperfrontend.dev/docs/libraries/features/#api-FeatureContract-prop-version): a different major, or below `1.0.0` a different minor, or anything that is not valid semver;
- cannot run the chosen security protocol.

A side without a version passes the version check, so unversioned peers keep connecting. On the feature side, the [`version`](https://www.hyperfrontend.dev/docs/libraries/features/hostee/#api-FeatureOptions-prop-version) option of [`createFeature`](https://www.hyperfrontend.dev/docs/libraries/features/hostee/#api-createFeature) takes precedence over the contract's own.

A refusal ends the attempt on both sides at once: the host destroys the mount, and the feature's `ready()` rejects. A counterpart that never answers ends it at the deadline, [`openTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-ShellOptions-prop-openTimeoutMs) on the host and [`readyTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/features/hostee/#api-FeatureOptions-prop-readyTimeoutMs) on the feature. Each outcome reaches your code as an error event, and the [host page](https://www.hyperfrontend.dev/docs/libraries/features/host/#errors) lists their reasons.

With a sealed envelope, only the handshake travels in plaintext. Every product message leaves sealed, queued ones included, and a plaintext product message arriving on a sealed channel is dropped. A session the counterpart never confirms, as with a mismatched [`v4`](https://www.hyperfrontend.dev/docs/libraries/features/#api-SecurityProtocol) key, closes with `reason: 'security-unconfirmed'`.

---

## Display modes

![Four display modes side by side, grouped in two pairs. Under "An iframe in your page": embedded, where the feature fills a container inside the host's page and the host reports its size; and dialog, where a clear pane covers the host's page and the feature draws its own box in the middle of it. Under "A window of its own": popup, where the feature opens in a browser window in front of the host's and the browser owns its size; and standalone, where the feature opens in a new tab and nothing needs coordinating.](https://www.hyperfrontend.dev/media/feature-display-modes/figure.webp)

The feature declares the modes it supports in [`display.modes`](https://www.hyperfrontend.dev/docs/libraries/features/#api-DisplayConfig-prop-modes), the first being its default. The build bakes the list into the shell, which carries only those mounts, so an undeclared mode is a type error, a runtime throw and absent from the bundle.

In the two iframe modes the host is the only authority on the frame's size. It measures the space it gives the feature and reports exact pixels: first in the announcement that opens the session, then on every change. The hostee SDK sizes the feature's document to match. Both iframe modes are transparent, with a matching `color-scheme` on each side, so a feature can be any shape and blend into the host's page.

Dialog changes who draws, not who decides. The frame is a clear pane over the host's whole viewport, and the feature draws its own box and backdrop inside it. A press on the backdrop or an Escape inside the frame reaches the host as a dismiss signal, and the host's [`dialogBackdrop`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-ShellOptions-prop-dialogBackdrop) setting decides what follows.

In the window modes, the browser and the visitor own the window once it opens, and no size crosses. The feature is still hosted there, because the window that opened it is its host. Only a direct visit, with no parent and no opener, reads `hosted: false`.

---

## Liveness

<p align="center">
  <img width="640" height="360" src="https://www.hyperfrontend.dev/media/feature-watchdog/hero.gif" alt="A three-segment ring on the host beside the seated feature, with the watchdog state inside it: beats keep it empty and healthy; three silent ticks fill it and turn it red as suspect; a beat clears it; the feature dims with a closed eye and silent ticks fill nothing while it is unobservable; it reopens, and three more silent ticks reach suspect again">
</p>

The feature sends a heartbeat and reports whether its page is visible. The host's watchdog judges the feature in four [`HeartbeatState`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-HeartbeatState) values, which the shell reports through its [`status`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-ShellHandle) event:

- [`healthy`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-HeartbeatState): beats are arriving.
- [`unobservable`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-HeartbeatState): one of the two pages is hidden, and a hidden page's timers are throttled, so silence proves nothing. The state holds until a beat arrives.
- [`suspect`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-HeartbeatState): beats stopped while both pages were visible. The [`UnresponsivePolicy`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-UnresponsivePolicy) runs once per episode, and a beat returns the feature to healthy.
- [`gone`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-HeartbeatState): the session closed.

A feature has to start beating within a few seconds of the session opening, or a slow first paint reads the same as a hang.

No web API tells a page that the renderer of its frame was killed, which phones do routinely. A crashed frame and a stalled one are both present and silent. The [`reopen`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-UnresponsivePolicy) policy answers with time: it waits a grace a stalled frame would need to beat again, replaces the mount if the silence holds, and backs off across attempts. [`ReopenOptions`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-ReopenOptions) holds the tuning, and [detecting an unresponsive feature](https://www.hyperfrontend.dev/docs/guides/detect-unresponsive-feature/) puts the states to work.

---

## Closing

<p align="center">
  <img width="640" height="360" src="https://www.hyperfrontend.dev/media/feature-flush-window/hero.gif" alt="A seated feature holding a draft with an amber marker; the host presses close and a shutter descends part way across the wire and stops; the draft crosses through the gap and lands on the host with a check; the acknowledgement crosses back, the shutter completes and the feature fades out of its slot">
</p>

`close()` on either side proposes the close. The other side receives [`closing`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-ShellHandle) while the channel still delivers: its chance to send unsaved work. Then it acknowledges, and each side fires one [`close`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-ShellHandle). A close that is never acknowledged completes at a deadline. The feature declares unsaved work with `setDirty(true)`, and the host reads it as [`isDirty`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-ShellHandle-prop-isDirty) before it decides to close. `destroy()` closes at once. [Closing a feature without losing work](https://www.hyperfrontend.dev/docs/guides/close-a-feature-without-losing-work/) builds this end to end.

A feature that reloads itself ends its session but keeps its mount. The shell keeps the frame and your subscriptions, the session closes with `{ reason: 'peer-reload' }`, and opens again once the new document connects. Pending requests reject and [`isDirty`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-ShellHandle-prop-isDirty) resets, so send anything the session needs again.

---

## Shell generation

`hf build` turns a feature project into a package a host installs and nothing else. The generators only stage files in a virtual tree; the CLI owns every write to disk.

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
flowchart LR
    subgraph Inputs["FEATURE PROJECT"]
        direction TB
        Cfg["feature.config.*<br/>name · version · url<br/>display · permissions · protocol"]
        Con["*.contract.{json,ts,js}"]
    end

    subgraph Gen["hf build: generators"]
        direction TB
        G1["entry source<br/>contract inlined · types narrowed<br/>to the declared modes"]
        G2["package.json"]
        G3["README.md<br/>usage · protocol · permissions"]
        G4["metadata.json"]
    end

    subgraph Out["PUBLISHABLE ARTIFACT"]
        direction TB
        Bundle["ESM + CJS bundle<br/>dependencies inlined"]
        Tar["npm pack → tarball"]
    end

    Cfg --> Gen
    Con --> Gen
    Gen --> Bundle --> Tar
    Tar -.->|"host installs one package"| HostApp["host app<br/>createFeatureShell()"]
```

What the build bakes becomes the shell's defaults, and the host may override each one: the feature's URL, its default display mode, the per-mode sizes, the declared [`permissions`](https://www.hyperfrontend.dev/docs/libraries/features/#api-FeatureConfig-prop-permissions) and the security protocol. The contract and the set of modes are not defaults: the shell applies them after the host's options, so it always speaks its feature's contract and mounts only the modes that feature declared.

`metadata.json` restates the shell's name, version, URL, contract, modes, protocol and permissions, so a registry or a reviewer can inspect a shell without unpacking its bundle. `hf-release.json` lists every other file of the package by size and SHA-256, so the digest of that one file identifies the bytes of a shell where its name and version cannot. [Naming a build by its content](https://www.hyperfrontend.dev/docs/guides/name-a-build-by-its-content-and-check-every-copy/) shows how to check a copy against it.

---

## The control plane

Both sides share one channel. Product traffic is whatever the contract declares. Everything the SDK needs for itself travels on the same channel under the reserved `__hf:` prefix and is filtered out before your handlers run, so a contract must not declare a type that begins with it.

| Type              | Direction     | Carries                                                                                                                                 |
| ----------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `__hf:present`    | host → hostee | The display mode, the frame's initial size, and the agreed dialog box geometry. First message after open.                               |
| `__hf:viewport`   | host → hostee | A later change to the frame's usable space, in exact pixels. Iframe modes only.                                                         |
| `__hf:beat`       | hostee → host | The heartbeat the watchdog counts.                                                                                                      |
| `__hf:visibility` | hostee → host | The feature page's visibility, so silence while hidden is not read as failure.                                                          |
| `__hf:dirty`      | hostee → host | Whether the feature holds unsaved work ([`setDirty`](https://www.hyperfrontend.dev/docs/libraries/features/hostee/#api-FeatureHandle)). |
| `__hf:dismiss`    | hostee → host | A backdrop press or in-frame Escape in dialog mode. A signal only: it tears nothing down.                                               |
| `__hf:request`    | either        | A correlated request envelope.                                                                                                          |
| `__hf:response`   | either        | The correlated answer to one request.                                                                                                   |

Requests are the one control type you use directly, through `request()` and `handle()` on either handle. One handler answers each request type, every request carries a deadline ([`timeoutMs`](https://www.hyperfrontend.dev/docs/libraries/features/#api-RequestOptions-prop-timeoutMs)), and a request still pending when the session ends rejects rather than hanging.

---

## Links

- [Microfrontends from first principles](https://www.hyperfrontend.dev/articles/microfrontends-from-first-principles): why the boundary is drawn here, derived from scratch.
- [Security Model](https://www.hyperfrontend.dev/docs/core-concepts/security): the trust model, the browser, protocol and operator split, and the status of every control.
- [Package overview](./README.md): installation and quick start.
- Entry pages: [host](./src/host/README.md), [hostee](./src/hostee/README.md), [CLI](./src/cli/README.md), [server](./src/server/README.md), [generators](./src/generators/README.md).
- Guides: [embedding a shipped feature](https://www.hyperfrontend.dev/docs/guides/embed-a-shipped-feature/), [composing independent features](https://www.hyperfrontend.dev/docs/guides/compose-independent-features/), [troubleshooting a secured channel](https://www.hyperfrontend.dev/docs/guides/troubleshoot-a-secured-channel/).
- [`@hyperfrontend/nexus`](https://www.hyperfrontend.dev/docs/libraries/nexus/): the messaging layer this package builds on.
