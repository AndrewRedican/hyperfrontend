# dom

The preload that gives a suite a browser-shaped global: a jsdom window copied onto `globalThis` before the suite's own setup modules run.

## Overview

Node has no environment concept, so a DOM is a preload. Hand the entry to Node after the hooks preload, and it installs the window when imported:

```bash
node --import @hyperfrontend/testing/hooks \
  --import @hyperfrontend/testing/dom \
  --test 'src/**/*.browser.spec.ts'
```

Through the runner, an environment declaring [`dom`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-TestEnvironment) gets the same preload before its own [`setupFiles`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-TestEnvironment), so a setup module may assume `document` exists. Install jsdom, an optional peer dependency, in a project that uses this entry.

[`installDom`](https://www.hyperfrontend.dev/docs/libraries/testing/dom/#api-installDom) creates one window for an empty document at `http://localhost/`, with [`pretendToBeVisual`](https://github.com/jsdom/jsdom#pretending-to-be-a-visual-browser) on, so `requestAnimationFrame` exists and the document reports itself visible. It copies the window's properties onto the process global, then points `window` and its aliases, such as self and top, at that global.

### What stays Node's

Only what jsdom owns is copied. Everything in the table keeps Node's implementation even though jsdom defines its own.

| Kept from Node                                                                                | Why                                                                                                                                                                                                                                                                   |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The ECMAScript intrinsics (`Array`, `Object`, `Promise`, `Error` and the rest)                | A jsdom window has a realm of its own. Copying its intrinsics across would make every `instanceof` in the process disagree with itself. The set is derived from a bare `node:vm` context rather than listed, so a future language addition is excluded automatically. |
| `setTimeout`, `clearTimeout`, `setInterval`, `clearInterval`, `queueMicrotask`, `performance` | These are what the fake clock behind [`jest.useFakeTimers`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi) replaces. A jsdom copy would leave the clock driving nothing.                                                                          |
| `crypto`                                                                                      | Node's WebCrypto implements `subtle`; jsdom's supplies only getRandomValues. Keeping Node's is what gives a browser suite a working `crypto.subtle` with no further override.                                                                                         |
| `URL`, `URLSearchParams`                                                                      | `node:url` recognises its own class and not the one jsdom exports.                                                                                                                                                                                                    |
| `atob`, `btoa`                                                                                | jsdom's implementations delegate to the global of the same name. A copy on the global would resolve to itself and recurse until the stack is exhausted.                                                                                                               |

## Design

Each name has one slot, because the values are copied onto the process global and `window` points back at it. A spy installed on [`window.getComputedStyle`](https://developer.mozilla.org/en-US/docs/Web/API/Window/getComputedStyle) is the function that code calling the bare name reaches, and a listener added through the global hears an event dispatched at `window`. The few window properties that throw when read outside a browsing context are skipped.
