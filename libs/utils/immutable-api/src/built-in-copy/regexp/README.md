# regexp

A factory for the `RegExp` constructor, captured when the module is first evaluated, so a script that replaces the global later cannot change your patterns.

The expressions it returns still use the live `RegExp.prototype` methods, which string methods such as `replace()` also call. Like every `built-in-copy` entry, it holds the originals only if you [import it before untrusted code](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/).
