# node

The string-utils functions built on the `Buffer` global, for Node.js servers, scripts and CLIs.

The decoders skip characters outside the base64 alphabet instead of throwing, unlike the browser entry's. `Buffer` is read from the global at each call, so replacing it changes this entry's behaviour. [`utf8StringToUint8Array`](https://www.hyperfrontend.dev/docs/libraries/utils/string/node/#api-utf8StringToUint8Array) and [`base64ToUint8Array`](https://www.hyperfrontend.dev/docs/libraries/utils/string/node/#api-base64ToUint8Array) copy out of Node.js's shared buffer pool, so each result has an exact-size `ArrayBuffer` of its own, as in the browser.
