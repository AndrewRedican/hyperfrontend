# messaging

A copy of `structuredClone` and factories for `MessageChannel` and `BroadcastChannel`, captured when the module is first evaluated, plus posting helpers.

Each capture is `undefined` where the runtime lacks the global. The `postMessageTo*` helpers are not captures: they call the target's own `postMessage` when they run, so a patched prototype reaches them. What they add is a fixed call shape; [`postMessageToWindow`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/messaging/#api-postMessageToWindow) requires a target origin rather than letting it default.

Like every `built-in-copy` entry, the captures hold the originals only if you [import it before untrusted code](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/).
