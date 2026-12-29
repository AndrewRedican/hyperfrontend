# package

Run the package phase: write the output `package.json`, copy assets and, for a build that inlines third-party code, collect their licences.

The `exports` map is built from the [`FormatOutputs`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-FormatOutputs) the bundle phase returned. `THIRD_PARTY_LICENSES.md` is written whenever the build inlines a third-party package, unless [`thirdPartyLicenses`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-BuildConfig-prop-thirdPartyLicenses) is `false`; set it to `true` to list the published dependencies even when nothing is inlined. `package.json#files` is not written here: [`build`](https://www.hyperfrontend.dev/docs/libraries/builder/#api-build) reflects it from the output directory after the bin phase.
