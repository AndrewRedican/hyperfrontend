# browser

The browser entries compose each protocol with the Web Crypto API and the browser text codec, for pages, frames and web workers.

They need a secure context. Web Crypto's `crypto.subtle` exists only on HTTPS or localhost: on a page served over plain HTTP a protocol cannot create its key pair, so `hello()` rejects, and [`createData`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-createData) cannot hash a schema.

The usual transport is `postMessage`. A sealed frame owns its buffer, so pass `[frame.buffer]` as the transfer list to move it instead of copying it. Across windows, name the target origin when you post, and check the message event's origin before you hand its data to the channel.
