# browser

Browser bindings of the cryptography API, backed by the Web Crypto API on `globalThis.crypto`.

- Browsers expose `crypto.subtle` only in a secure context (HTTPS or localhost); outside one, every call that needs it fails.
- The entry imports safely where there is no `crypto` global, as in server-side rendering. The first call that needs it throws, and the error points Node.js code to [`/node`](https://www.hyperfrontend.dev/docs/libraries/cryptography/node/).
- The IIFE and UMD bundles carry this binding as the [`HyperfrontendCryptography`](https://www.hyperfrontend.dev/docs/libraries/cryptography/browser/) global.
