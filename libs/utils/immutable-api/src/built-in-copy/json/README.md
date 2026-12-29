# json

Copies of `JSON.parse` and `JSON.stringify` taken when the module is first evaluated, so a script that replaces them later cannot change your serialisation.

The copies still read the live prototypes: serialising calls any `toJSON()` method a value inherits, including one added to `Object.prototype`, and parsed objects inherit from `Object.prototype`. Like every `built-in-copy` entry, it holds the originals only if you [import it before untrusted code](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/).
