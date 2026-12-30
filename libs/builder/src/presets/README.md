# presets

Build the predicate that tells the builder which packages belong to your workspace, from a shared scope or from a list of names.

[`byPrefix`](https://www.hyperfrontend.dev/docs/libraries/builder/presets/#api-byPrefix) matches every package whose name starts with a scope, such as `@my-scope/`. [`byNames`](https://www.hyperfrontend.dev/docs/libraries/builder/presets/#api-byNames) matches an explicit list, for packages that no single prefix captures. Pass either as [`isWorkspacePackage`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-BuildConfig-prop-isWorkspacePackage); the [architecture guide](https://www.hyperfrontend.dev/docs/libraries/builder/architecture/#where-each-import-ends-up) shows what that changes.
