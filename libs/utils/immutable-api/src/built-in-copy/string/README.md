# string

Copies of `String.fromCharCode`, `String.fromCodePoint` and `String.raw` taken when the module is first evaluated, so a later replacement cannot change them.

Only these statics are captured. Methods called on a string value, such as `slice()` or `replace()`, come from the live `String.prototype`. Like every `built-in-copy` entry, it holds the originals only if you [import it before untrusted code](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/).
