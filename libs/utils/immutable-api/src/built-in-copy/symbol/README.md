# symbol

A wrapper for the `Symbol` function and copies of `Symbol.for`, `Symbol.keyFor` and the well-known symbols, taken when the module is first evaluated.

The well-known symbols carry a `symbol` prefix, such as [`symbolIterator`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/symbol/#api-symbolIterator). Like every `built-in-copy` entry, it holds the originals only if you [import it before untrusted code](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/).
