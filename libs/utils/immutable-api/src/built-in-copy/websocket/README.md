# websocket

A factory for the `WebSocket` constructor and copies of its ready-state constants, captured when the module is first evaluated.

On a runtime without a `WebSocket` global (Node.js before 22) the module still imports: the ready-state constants hold the values the WebSocket standard fixes, and [`createWebSocket`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/websocket/#api-createWebSocket) throws a `TypeError`. The sockets it returns still use the live `WebSocket.prototype` methods, `send()` among them.

Like every `built-in-copy` entry, it holds the originals only if you [import it before untrusted code](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/).
