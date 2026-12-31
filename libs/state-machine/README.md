# @hyperfrontend/state-machine

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-state-machine" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-state-machine" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/state-machine">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/state-machine/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/state-machine/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/state-machine/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <!-- ALL-CONTRIBUTORS-BADGE:END -->
  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/state-machine/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/state-machine">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/state-machine/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/AndrewRedican/hyperfrontend">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/state-machine/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/state-machine/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/state-machine/tree-shaking.svg" alt="Tree Shakeable">
  </a>
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/state-machine/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/state-machine-derived/hero.gif" alt="Four base lamps on the left, inProgress, success, fail and halt, and seven derived names on the right joined to them by faint wires; five action chips fire in turn, start, fail, start, success, start, each dropping a token that flips lamps, and the wires from the lit lamps light the names that hold: inProgress, then failed, then retrying because fail stayed lit, then successful, then restarting because success stayed lit">
  </a>
</p>

A store for the lifecycle of an async operation that derives states like retrying and restarting, which a lone isLoading flag cannot tell apart.

👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/state-machine/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/state-machine/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Fstate-machine) · [**Architecture**](https://www.hyperfrontend.dev/docs/libraries/state-machine/architecture/)

## What is @hyperfrontend/state-machine?

A small store that models one thing: the lifecycle of an async operation. You dispatch start, success and fail, four flags record them ([`inProgress`](https://www.hyperfrontend.dev/docs/libraries/state-machine/models/#api-State-prop-inProgress), [`success`](https://www.hyperfrontend.dev/docs/libraries/state-machine/models/#api-State-prop-success), [`fail`](https://www.hyperfrontend.dev/docs/libraries/state-machine/models/#api-State-prop-fail), [`halt`](https://www.hyperfrontend.dev/docs/libraries/state-machine/models/#api-State-prop-halt)), and selectors name the combinations. A start keeps the previous outcome, so a run after a failure reads as [`retrying`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-retrying) and a run after a success as [`restarting`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-restarting), with no bookkeeping of your own.

It is not a general-purpose store. Reach for Redux, Zustand or XState when you want devtools and time travel, a middleware ecosystem, or statecharts with guards, hierarchy and parallel regions.

```typescript
import { start, success, fail } from '@hyperfrontend/state-machine/actions'
import { derivedState } from '@hyperfrontend/state-machine/selectors'
import { Store } from '@hyperfrontend/state-machine/store'

const store = new Store()
store.subscribe((state) => render(derivedState(state)))

store.dispatch(start()) // inProgress
store.dispatch(fail(new Error('offline'))) // failed, done
store.dispatch(start()) // retrying: running, and the previous attempt failed
store.dispatch(success()) // successful, done
store.dispatch(start()) // restarting: running, with a good result still on screen
```

### Key Features

- **[Derived lifecycle states](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/)** - retrying, restarting, notStarted, paused and cancelled, read from four flags you never set by hand
- **[Edge-triggered events](https://www.hyperfrontend.dev/docs/libraries/state-machine/events/)** - A handler runs once each time its state turns on, not on every dispatch
- **[Async operation wrapper](https://www.hyperfrontend.dev/docs/libraries/state-machine/async-operation/)** - [`AsyncOperation`](https://www.hyperfrontend.dev/docs/libraries/state-machine/async-operation/#api-AsyncOperation) dispatches start, success and fail around a promise-returning function
- **[Late subscribers caught up](https://www.hyperfrontend.dev/docs/libraries/state-machine/lifecycle-aware-component/)** - [`LifecycleAwareComponent`](https://www.hyperfrontend.dev/docs/libraries/state-machine/lifecycle-aware-component/#api-LifecycleAwareComponent) calls a new callback at once when its flag is already on
- **[Coordinated processes](https://www.hyperfrontend.dev/docs/libraries/state-machine/coordinated-async-operation/)** - [`CoordinatedAsyncProcess`](https://www.hyperfrontend.dev/docs/libraries/state-machine/coordinated-async-operation/#api-CoordinatedAsyncProcess) starts, pauses or cancels several processes together
- **No third-party runtime dependencies** - Only two hyperfrontend utility packages, nothing outside the org

### Architecture Highlights

Events fire once per activation: a [`retrying`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-retrying) handler runs when that state turns on, not on every dispatch that leaves it on. Store listeners are the opposite: they run on every dispatch, even one that changes nothing, and each receives a fresh copy of the state, so compare flag values rather than references.

For how the pieces fit together, see the [architecture guide](https://www.hyperfrontend.dev/docs/libraries/state-machine/architecture/).

## Why Use @hyperfrontend/state-machine?

### A loading flag cannot tell a refresh from a first load

An isLoading flag and an error record nothing about the previous run. A refresh looks like a first load, so the spinner covers rows you could have kept on screen. A retry looks like the failure clearing, so the error banner vanishes the moment someone retries. Here those are [`restarting`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-restarting) and [`retrying`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-retrying), and [`notStarted`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-notStarted) stays apart from [`inProgress`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-inProgress), so an empty screen and a loading screen are different renders.

### Nothing to mount, nothing to adapt

There is no provider, hook or framework binding. [`store.subscribe`](https://www.hyperfrontend.dev/docs/libraries/state-machine/store/#api-Store-method-subscribe) returns its own unsubscribe and [`AsyncOperation`](https://www.hyperfrontend.dev/docs/libraries/state-machine/async-operation/#api-AsyncOperation) is a class you can hold in a closure, so both work where a framework store cannot reach: a shared module, an SDK, an embed, a Node process.

### Init races closed by the base class

Anything with a startup step has the same latent bug: something subscribes after initialization finished and never hears about it. [`LifecycleAwareComponent`](https://www.hyperfrontend.dev/docs/libraries/state-machine/lifecycle-aware-component/#api-LifecycleAwareComponent) calls a freshly registered [`onReadyStatusChange`](https://www.hyperfrontend.dev/docs/libraries/state-machine/lifecycle-aware-component/#api-LifecycleAwareComponent-method-onReadyStatusChange) or [`onActiveStatusChange`](https://www.hyperfrontend.dev/docs/libraries/state-machine/lifecycle-aware-component/#api-LifecycleAwareComponent-method-onActiveStatusChange) callback at once if the component is already in that state.

## Installation

```bash
npm install @hyperfrontend/state-machine
```

## Quick Start

### Track an async operation

```typescript
import { AsyncOperation } from '@hyperfrontend/state-machine/async-operation'

// the process returns Promise<void>, so keep its result outside it
let user: User | null = null

const operation = new AsyncOperation(async () => {
  const response = await fetch('/api/user')
  if (!response.ok) throw new Error(`User request failed: ${response.status}`)
  user = await response.json()
})

operation.on('inProgress', () => showSpinner())
operation.on('successful', () => render(user))
operation.on('failed', () => showError())
operation.on('retrying', () => keepErrorBannerUp())
operation.on('restarting', () => keepStaleRowsVisible())

await operation.start() // never rejects: a failure arrives as 'failed'
```

[Track an async task without loading flags](https://www.hyperfrontend.dev/docs/guides/track-an-async-task-without-loading-flags/) renders every state of a real request.

### Catch up a late subscriber

```typescript
import { LifecycleAwareComponent } from '@hyperfrontend/state-machine/lifecycle-aware-component'

class Connection extends LifecycleAwareComponent {
  protected init = async () => {
    this.setInitializing(true)
    await openSocket()
    this.setInitializing(false)
    this.setReady(true)
    return 'success' as const
  }

  public start = async () => {
    if (!this.ready) await this.init()
    this.setActive(true)
    return 'success' as const
  }

  public stop = async () => {
    this.setActive(false)
    return 'success' as const
  }
}

const connection = new Connection()
await connection.start()

// subscribed after the component became ready: called at once with true
connection.onReadyStatusChange((ready) => console.log('ready:', ready))
```

[Make a service safe to use before it is ready](https://www.hyperfrontend.dev/docs/guides/make-a-service-safe-to-use-before-it-is-ready/) builds a complete service on it.

## API Overview

Each module is its own entry point. The root entry re-exports all of them and still tree-shakes.

- [`/async-operation`](https://www.hyperfrontend.dev/docs/libraries/state-machine/async-operation/), [`/coordinated-async-operation`](https://www.hyperfrontend.dev/docs/libraries/state-machine/coordinated-async-operation/) and [`/lifecycle-aware-component`](https://www.hyperfrontend.dev/docs/libraries/state-machine/lifecycle-aware-component/): classes that dispatch for you
- [`/store`](https://www.hyperfrontend.dev/docs/libraries/state-machine/store/), [`/actions`](https://www.hyperfrontend.dev/docs/libraries/state-machine/actions/), [`/reducer`](https://www.hyperfrontend.dev/docs/libraries/state-machine/reducer/) and [`/state`](https://www.hyperfrontend.dev/docs/libraries/state-machine/state/): drive the four flags yourself
- [`/selectors`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/) and [`/models`](https://www.hyperfrontend.dev/docs/libraries/state-machine/models/): read and type state that something else owns
- [`/events`](https://www.hyperfrontend.dev/docs/libraries/state-machine/events/) and [`/state-change`](https://www.hyperfrontend.dev/docs/libraries/state-machine/state-change/): the edge-triggered dispatcher underneath [`AsyncOperation`](https://www.hyperfrontend.dev/docs/libraries/state-machine/async-operation/#api-AsyncOperation)

Every action, selector, event name and type is in the [API reference](https://www.hyperfrontend.dev/docs/libraries/state-machine/#api-reference).

## Limitations

- **Cancel and pause do not stop the work.** They mark the state halted; the promise runs on and its outcome is still recorded. For a real abort, pass an `AbortSignal` into the process yourself.
- **There is no resume.** Only a success or a failure clears the halt flag, so a start after a pause or a cancel reads as [`paused`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-paused) until the run settles.
- **The state carries flags only.** No result or error reaches a handler, so a process keeps its own. [`CoordinatedAsyncProcess`](https://www.hyperfrontend.dev/docs/libraries/state-machine/coordinated-async-operation/#api-CoordinatedAsyncProcess) exposes no state for the group at all.

## Compatibility

<!-- hf:media start id="runtimes" scene="runtimes-state-machine" asset="runtimes" docs="#compatibility" alt="Runs in Node.js 18 or later, evergreen browsers and web workers" -->

| Environment     | Supported |
| --------------- | :-------: |
| Node.js >= 18   |    ✅     |
| Modern Browsers |    ✅     |
| Web Workers     |    ✅     |

<!-- hf:media end -->

| Operating System | Supported |
| ---------------- | :-------: |
| Linux            |    ✅     |
| macOS            |    ✅     |
| Windows          |    ✅     |

### Output Formats

| Format | File                       | Tree-Shakeable |
| ------ | -------------------------- | :------------: |
| ESM    | `index.mjs`                |       ✅       |
| CJS    | `index.cjs`                |       ❌       |
| IIFE   | `bundle/index.iife.min.js` |       ❌       |
| UMD    | `bundle/index.umd.min.js`  |       ❌       |

### CDN Usage

```html
<!-- unpkg -->
<script src="https://unpkg.com/@hyperfrontend/state-machine"></script>

<!-- jsDelivr -->
<script src="https://cdn.jsdelivr.net/npm/@hyperfrontend/state-machine"></script>
```

**Global variable:** [`HyperfrontendStateMachine`](https://www.hyperfrontend.dev/docs/libraries/state-machine/)

## Part of hyperfrontend

This library is part of the [hyperfrontend](https://github.com/AndrewRedican/hyperfrontend) monorepo.

The documentation is also published as plain [Markdown](https://www.hyperfrontend.dev/docs/libraries/state-machine.md), indexed with the rest of the site in [llms.txt](https://www.hyperfrontend.dev/llms.txt).

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
