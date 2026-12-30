# json

Write the published `package.json`: the source manifest with its dependencies filtered, its `exports` built from what landed, and its CDN fields resolved.

The `exports` map follows the source manifest's own `exports`: each key it declares is pointed at the formats that were built for that entry, an entry built but not declared stays unpublished, and a declared key whose entry produced no ESM or CJS output fails the build rather than being dropped.

Dependencies bundled into `_dependencies/` are removed from [`dependencies`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-PackageJson-prop-dependencies), and workspace packages too when [`filterWorkspaceDepsFromOutput`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-BuildConfig-prop-filterWorkspaceDepsFromOutput) is set. Fields that describe the source checkout (lifecycle scripts, dev dependencies, the package manager pin and the module type) are dropped unless [`inheritFieldsFrom`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-BuildConfig-prop-inheritFieldsFrom) brings one back, and the manifest always declares `sideEffects: false`.

[`synthesizePackageJson`](https://www.hyperfrontend.dev/docs/libraries/builder/package/json/#api-synthesizePackageJson) runs every step; each is also exported for a caller that needs only some.
