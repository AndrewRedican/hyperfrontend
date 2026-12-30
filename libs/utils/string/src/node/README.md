# node

The string-utils functions built on the `Buffer` global, for Node.js servers, scripts and CLIs.

Malformed base64 makes the decoders throw a [`SyntaxError`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SyntaxError), as [`Uint8Array.fromBase64`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Uint8Array/fromBase64) does, in this entry and in the browser one. `Buffer` is read from the global at each call, so replacing it changes this entry's behaviour. [`utf8StringToUint8Array`](https://www.hyperfrontend.dev/docs/libraries/utils/string/#api-utf8StringToUint8Array) and [`base64ToUint8Array`](https://www.hyperfrontend.dev/docs/libraries/utils/string/#api-base64ToUint8Array) copy out of Node.js's shared buffer pool, so each result has an exact-size `ArrayBuffer` of its own, as in the browser.
