# assets

Copy a list of asset specs, each picking files by explicit list or glob, into the build output during the package phase.

Nothing is copied by default, a README or licence file included: list every file the package should ship in [`assets`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-BuildConfig-prop-assets). A name in an explicit [`files`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-AssetSpec-prop-files) list that does not exist is skipped without an error, and a spec whose [`condition`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-AssetSpec-prop-condition) returns `false` for the source `package.json` is skipped whole.
