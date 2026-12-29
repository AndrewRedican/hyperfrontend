# promise

A factory for the `Promise` constructor and copies of its statics bound to it, captured when the module is first evaluated.

[`promiseWithResolvers`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/promise/#api-promiseWithResolvers) is `undefined` on runtimes older than ES2024 (Node.js before 22). The promises the factory and statics return still use the live `Promise.prototype` methods. Like every `built-in-copy` entry, it holds the originals only if you [import it before untrusted code](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/).
