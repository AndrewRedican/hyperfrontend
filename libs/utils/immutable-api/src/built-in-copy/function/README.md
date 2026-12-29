# function

A factory for the `Function` constructor and copies of `Function.prototype` and its `.call()`, `.apply()` and `.bind()`, captured when the module is first evaluated.

[`createFunction`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/function/#api-createFunction) compiles source text like `new Function`, so a Content Security Policy without `unsafe-eval` blocks it. [`functionCall`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/function/#api-functionCall), [`functionApply`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/function/#api-functionApply) and [`functionBind`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/function/#api-functionBind) are unbound methods: invoke them on a function through a captured `Reflect.apply`. [`functionPrototype`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/function/#api-functionPrototype) is the prototype object itself, not a copy, so a write to it stays visible.

Like every `built-in-copy` entry, it holds the originals only if you [import it before untrusted code](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/).
