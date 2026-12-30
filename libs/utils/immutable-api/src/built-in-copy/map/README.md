# map

A factory for the `Map` constructor and a copy of `Map.groupBy`, captured when the module is first evaluated.

[`mapGroupBy`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/map/#api-mapGroupBy) is `undefined` on runtimes older than ES2024 (Node.js before 21). The factory protects construction only: the map it returns calls `Map.prototype.get` and `Map.prototype.set` as they stand when called. Like every `built-in-copy` entry, it holds the originals only if you [import it before untrusted code](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/).
