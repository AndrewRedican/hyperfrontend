# browser

The string-utils functions built on the Web encoding APIs (`TextEncoder`, `TextDecoder`, `atob` and `btoa`), for browsers and web workers.

Malformed base64 makes the decoders throw a [`SyntaxError`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SyntaxError), as [`Uint8Array.fromBase64`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Uint8Array/fromBase64) does, in this entry and in the Node.js one. The four built-ins come from [`@hyperfrontend/immutable-api-utils`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/), captured when it loads, so replacing those globals afterwards does not change this entry's behaviour; tampering before that point is not covered.
