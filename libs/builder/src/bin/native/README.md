# native

Turn an already-built CJS bin bundle into a self-contained native binary with Node's single-executable application (SEA) support and [postject](https://www.npmjs.com/package/postject).

[`buildNativeBin`](https://www.hyperfrontend.dev/docs/libraries/builder/bin/native/#api-buildNativeBin) throws unless the bin builds the CJS format, which the binary embeds, then:

1. Skips, with an info log, when the host is not one of the bin's [`sea.platforms`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-SeaConfig-prop-platforms): a binary for each platform comes from a build on that platform.
2. Writes the SEA config ([`generateSeaConfig`](https://www.hyperfrontend.dev/docs/libraries/builder/bin/native/#api-generateSeaConfig)) and has Node.js turn it into a preparation blob ([`generateSeaBlob`](https://www.hyperfrontend.dev/docs/libraries/builder/bin/native/#api-generateSeaBlob)).
3. Copies the host's Node.js binary ([`resolveHostBinary`](https://www.hyperfrontend.dev/docs/libraries/builder/bin/native/#api-resolveHostBinary)) to `<outputPath>/bin/<name>.<platform>-<arch>`, with `.exe` on Windows, and injects the blob in a child process ([`dispatchInjectWorker`](https://www.hyperfrontend.dev/docs/libraries/builder/bin/native/#api-dispatchInjectWorker)).
4. Strips the macOS signature the injection invalidated ([`removeCodesign`](https://www.hyperfrontend.dev/docs/libraries/builder/bin/native/#api-removeCodesign)), so the unsigned binary still runs.
5. Deletes the config and the blob, leaving only the binary.

[`applyCodesign`](https://www.hyperfrontend.dev/docs/libraries/builder/bin/native/#api-applyCodesign) signs a macOS binary afterwards: ad hoc by default, which is enough to run it locally, or with an identity you pass.

The binary is not added to `package.json#bin`: the package's command stays the JavaScript bin, which runs on Node.js on every platform. Because [`build`](https://www.hyperfrontend.dev/docs/libraries/builder/#api-build) reflects `package.json#files` from the output directory, the binary built on the publishing host ships inside the package unless [`files`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-BuildConfig-prop-files) is set explicitly.
