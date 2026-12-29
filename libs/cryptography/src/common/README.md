# common

Helpers that run unchanged in the browser and in Node.js because they never touch a platform crypto API.

Import from here in code that runs in both environments (shared validators, framework-agnostic packages) to avoid pulling a platform binding into the bundle. Everything that needs `SubtleCrypto` or a secure random source lives in [`/browser`](https://www.hyperfrontend.dev/docs/libraries/cryptography/browser/) and [`/node`](https://www.hyperfrontend.dev/docs/libraries/cryptography/node/).
