# browser

The string-utils functions built on the Web encoding APIs (`TextEncoder`, `TextDecoder`, `atob` and `btoa`), for browsers and web workers.

Malformed base64 makes the decoders throw an [`InvalidCharacterError`](https://developer.mozilla.org/en-US/docs/Web/API/DOMException#invalidcharactererror), as `atob` does. The four built-ins come from [`@hyperfrontend/immutable-api-utils`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/), captured when it loads, so replacing those globals afterwards does not change this entry's behaviour; tampering before that point is not covered.
