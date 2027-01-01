# @hyperfrontend/ui-utils

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-ui-utils" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-ui-utils" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/ui-utils">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/ui-utils/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/ui-utils/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/ui-utils/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <!-- ALL-CONTRIBUTORS-BADGE:END -->
  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/ui-utils/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/ui-utils">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/ui-utils/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/AndrewRedican/hyperfrontend">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/ui-utils/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/ui-utils/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/ui-utils/tree-shaking.svg" alt="Tree Shakeable">
  </a>
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/utils/ui/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/ui-utils-overlay/hero.gif" alt="The quick start run a step at a time beside a host page: a style element joins the head, an overlay joins the body and outlines a third-party widget, stays on it while the widget grows and the page scrolls, and the three returned teardowns remove the listeners, the overlay and the style element">
  </a>
</p>

DOM utilities that hand back their own teardown, for embeds, overlays and scripts that run without a framework.

👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/utils/ui/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/utils/ui/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Fui-utils)

## What is @hyperfrontend/ui-utils?

Plain functions over plain DOM nodes, for code that cannot bring a framework or would rather not: an embed on someone else's page, a debug overlay, a script-tag snippet, a canvas experiment. They cover the chores you would otherwise write by hand there, such as creating and showing elements, injecting styles, following another element's size and waiting for a node to render.

Anything that attaches something to the page returns the function that detaches it.

### Key Features

- **[Stylesheets that leave with your widget](https://www.hyperfrontend.dev/docs/libraries/utils/ui/style/#api-addStylesheet)** - Inject CSS from a string or a style map and get back the function that removes it
- **[Elements with a lifecycle](https://www.hyperfrontend.dev/docs/libraries/utils/ui/element/#api-createElement)** - Attach, detach, show and hide, with an opacity transition when you pass a duration
- **[Overlays that follow a node you do not own](https://www.hyperfrontend.dev/docs/libraries/utils/ui/element/#api-syncElementDimensions)** - Copy its size and position onto yours through every resize and scroll, even before it has rendered
- **[Waiting for late nodes](https://www.hyperfrontend.dev/docs/libraries/utils/ui/element/#api-getElementAsync)** - Poll for an element that has not rendered yet, with a function that cancels the wait
- **[Gestures](https://www.hyperfrontend.dev/docs/libraries/utils/ui/event/#api-createGestureListener)** - Escape and pinch-out behind one listener, removed by one call
- **[Audio unlock](https://www.hyperfrontend.dev/docs/libraries/utils/ui/audio/#api-setupAudio)** - An [`AudioContext`](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext) that starts on the click or tap browsers require first
- **[CSS selector builder](https://www.hyperfrontend.dev/docs/libraries/utils/ui/selector/#api-CssSelector)** - Chainable parts that reject a malformed name as you add it
- **[Color conversion](https://www.hyperfrontend.dev/docs/libraries/utils/ui/color/)** - Hex, RGB and CSS color strings in both directions, with alpha

### Architecture Highlights

Every entry point imports on its own, so `import { hexToRgb } from '@hyperfrontend/ui-utils/color'` costs the color conversions and nothing else, which matters when an embed has a few kilobytes to spend. The only dependencies are other hyperfrontend utility packages.

## Why Use @hyperfrontend/ui-utils?

Without a framework, the alternative is hand-written DOM code, and it leaks in predictable ways: a [`<style>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/style) tag that outlives the widget it styled, a [`ResizeObserver`](https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserver) nobody disconnected, a poll still running after its element showed up. Mount the widget again and each of those doubles, as the animation above shows. Here every call that attaches something gives you its remover, so teardown is a list of functions you already hold.

It is not a component framework: there is no state, rendering or reactivity. Once a widget needs those, mount one.

## Installation

```bash
npm install @hyperfrontend/ui-utils
```

## Quick Start

An overlay pinned to a third-party element, removed again without a trace:

```typescript
import { createElement, syncElementDimensions } from '@hyperfrontend/ui-utils/element'
import { addStylesheet } from '@hyperfrontend/ui-utils/style'

const [, removeStyles] = addStylesheet(
  {
    '.hf-hint': { position: 'fixed', opacity: '0', outline: '2px solid #f0f' },
  },
  'hf-hint'
)

const hint = createElement('div', { className: 'hf-hint' })
hint.attachTo(document.body)

// follow a node you do not own, through every resize and scroll
const stopTracking = syncElementDimensions('#third-party-widget', hint.ref)
hint.show(200) // fades in over 0.2s, already in place

// teardown leaves the page as you found it
stopTracking()
hint.detachFromParent()
removeStyles()
```

## API Overview

Each entry point below is a separate import, and the root entry re-exports them all.

| Entry                                                                            | What it holds                                                                                                               |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| [`/element`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/element/)     | Elements with attach, detach, show and hide; waiting for elements and following their size                                  |
| [`/style`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/style/)         | Runtime stylesheets, and style objects turned into CSS text or applied to elements                                          |
| [`/component`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/component/) | A run-once wrapper that builds a single styled element, such as a toast container                                           |
| [`/event`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/event/)         | Escape and pinch-out gestures, and a synthetic mousedown at page coordinates                                                |
| [`/audio`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/audio/)         | An [`AudioContext`](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext) started by the user's first click or tap |
| [`/selector`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/selector/)   | A CSS selector builder and the validators behind it                                                                         |
| [`/color`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/color/)         | Hex and RGB conversion, and darker, more transparent variations of a color                                                  |
| [`/mobile`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/mobile/)       | Mobile browser detection from the user agent                                                                                |
| [`/time`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/time/)           | A promise delay and a UTC timestamp formatter                                                                               |
| [`/misc`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/misc/)           | A short, non-cryptographic string hash                                                                                      |

Functions that wait for an element, such as [`getElementAsync`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/element/#api-getElementAsync), [`syncElementDimensions`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/element/#api-syncElementDimensions) and [`setupAudio`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/audio/#api-setupAudio), take the element or a selector for one that has not rendered yet. Every export, option and type is in the [API reference](https://www.hyperfrontend.dev/docs/libraries/utils/ui/#api-reference), listed under its entry point.

## Compatibility

Built for the browser. [`/color`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/color/), [`/misc`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/misc/), [`/time`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/time/) and the [`CssSelector`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/selector/#api-CssSelector) builder need no DOM, so they also run in Node.js and web workers.

<!-- hf:media start id="runtimes" scene="runtimes-ui-utils" asset="runtimes" docs="#compatibility" alt="Runs in evergreen browsers, with partial support in Node.js 18 or later and in web workers" -->

| Environment     | Supported |
| --------------- | :-------: |
| Node.js >= 18   |    ⚠️     |
| Modern Browsers |    ✅     |
| Web Workers     |    ⚠️     |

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
<script src="https://unpkg.com/@hyperfrontend/ui-utils"></script>

<!-- jsDelivr -->
<script src="https://cdn.jsdelivr.net/npm/@hyperfrontend/ui-utils"></script>

<script>
  const { createElement, hexToRgb, rgbToHex } = HyperfrontendUIUtils
</script>
```

**Global variable:** [`HyperfrontendUIUtils`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/)

## Part of hyperfrontend

This library is part of the [hyperfrontend](https://github.com/AndrewRedican/hyperfrontend) monorepo.

The documentation is also published as plain [Markdown](https://www.hyperfrontend.dev/docs/libraries/utils/ui.md), indexed with the rest of the site in [llms.txt](https://www.hyperfrontend.dev/llms.txt).

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
