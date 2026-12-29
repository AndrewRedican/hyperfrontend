# typed-arrays

Factories for `ArrayBuffer`, `SharedArrayBuffer`, `DataView` and every typed array, with its `.from()` and `.of()`, captured when the module is first evaluated.

[`createSharedArrayBuffer`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/typed-arrays/#api-createSharedArrayBuffer) throws a `TypeError` where `SharedArrayBuffer` is hidden, as on a page without cross-origin isolation; the module itself still imports there. The arrays the factories return still use their live prototype methods. Like every `built-in-copy` entry, it holds the originals only if you [import it before untrusted code](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/).
