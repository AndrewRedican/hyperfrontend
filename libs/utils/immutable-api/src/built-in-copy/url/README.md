# url

Factories for `URL` and `URLSearchParams` and copies of the `URL` statics, captured when the module is first evaluated.

Statics the runtime lacks are not filled in: [`canParse`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/url/#api-canParse) is `undefined` before Node.js 18.17 and [`parseURL`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/url/#api-parseURL) before Node.js 22.1, while [`createObjectURL`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/url/#api-createObjectURL) and [`revokeObjectURL`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/url/#api-revokeObjectURL) throw an `Error` where their static is missing. Like every `built-in-copy` entry, it holds the originals only if you [import it before untrusted code](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/).
