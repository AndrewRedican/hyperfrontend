# object

Copies of the `Object` statics taken when the module is first evaluated, plus wrappers that call `Object.prototype` methods without trusting the value inspected.

[`hasOwn`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/object/#api-hasOwn) applies the captured `Object.prototype.hasOwnProperty`, so it answers correctly for a value that shadows that method or has no prototype; it gives the same answer as [`objectHasOwn`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/object/#api-objectHasOwn), the copy of `Object.hasOwn`. [`typeTag`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/object/#api-typeTag) applies the captured `Object.prototype.toString` and returns a tag such as `[object Array]`, but that tag honours `Symbol.toStringTag`, which a value, or a write to `Object.prototype`, can set. The package root exports this entry's namespace as [`SafeObject`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/object/#api-SafeObject).

Like every `built-in-copy` entry, it holds the originals only if you [import it before untrusted code](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/).
