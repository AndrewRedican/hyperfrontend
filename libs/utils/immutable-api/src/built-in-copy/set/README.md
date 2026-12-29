# set

A factory for the `Set` constructor, captured when the module is first evaluated, so a script that replaces the global later cannot change the sets you build.

The set it returns still calls `Set.prototype.add` and `Set.prototype.has` as they stand when called. Like every `built-in-copy` entry, it holds the originals only if you [import it before untrusted code](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/).
