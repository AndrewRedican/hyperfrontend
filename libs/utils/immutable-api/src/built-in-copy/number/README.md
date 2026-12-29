# number

Copies of the `Number` constants and checks, and of the global `parseInt()`, `parseFloat()`, `isNaN()` and `isFinite()`, taken when the module is first evaluated.

Two pairs share a name and differ in coercion. [`isNaN`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/number/#api-isNaN) and [`isFinite`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/number/#api-isFinite) here are `Number.isNaN` and `Number.isFinite`, which never coerce; the global forms, which do, are [`globalIsNaN`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/number/#api-globalIsNaN) and [`globalIsFinite`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/number/#api-globalIsFinite). `Number.NaN` is exported as [`NUMBER_NaN`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/number/#api-NUMBER_NaN).

Like every `built-in-copy` entry, it holds the originals only if you [import it before untrusted code](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/).
