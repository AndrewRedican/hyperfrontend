# weak-map

A factory for the `WeakMap` constructor, captured when the module is first evaluated, so a script that replaces the global later cannot change your maps.

The map it returns still calls the live `WeakMap.prototype` methods. Like every `built-in-copy` entry, it holds the originals only if you [import it before untrusted code](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/).
