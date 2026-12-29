# bundle

Run the bundle phase: bundle every entry of a library in each configured format, emit its declarations and hoist what the entries share.

The formats run one after another, each entry in a child process of its own, and the declarations are generated once every bundle is written. The [`FormatOutputs`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-FormatOutputs) it returns are what [`runPackagePhase`](https://www.hyperfrontend.dev/docs/libraries/builder/package/#api-runPackagePhase) builds the `exports` map from. The [architecture guide](https://www.hyperfrontend.dev/docs/libraries/builder/architecture/#where-each-import-ends-up) covers where each kind of import ends up.
