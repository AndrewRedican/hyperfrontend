# dependencies

Bundle each third-party dependency once per output format and point every entry's import of it at that single copy through a relative path.

A per-format pre-pass writes each dep into `_dependencies/<dep>/`, and an externalize plugin reroutes the imports.

`resolveBundledDeps(packageJsonPath, { isWorkspacePackage, include, exclude })` derives the third-party dep set from the project's `package.json#dependencies`. It subtracts [`peerDependencies`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-PackageJson-prop-peerDependencies), which stay external, TypeScript, which is never bundled, and any package matching the workspace predicate, which [`resolveWorkspaceBundledDeps`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/dependencies/#api-resolveWorkspaceBundledDeps) pre-passes from its sources instead. It then applies the caller's [`include`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/dependencies/#api-ResolveBundledDepsOptions-prop-include) / [`exclude`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/dependencies/#api-ResolveBundledDepsOptions-prop-exclude) overrides: [`exclude`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/dependencies/#api-ResolveBundledDepsOptions-prop-exclude) always wins over [`include`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/dependencies/#api-ResolveBundledDepsOptions-prop-include), and neither can bring back a peer, a workspace dep or TypeScript.

[`createExternalizeBundledDepsPlugin`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/dependencies/#api-createExternalizeBundledDepsPlugin) is that plugin: it rewrites an import of a bundled dependency, or of one of its subpaths, to a relative import of `_dependencies/<dep>/index.<ext>`, for the JavaScript bundles and for the declarations.

`runPrePass(jobs, { workerPath, monitor })` runs each dependency and format in a forked Node.js process of its own, strictly one at a time, because concurrent workers would multiply peak memory. It throws with the failed job's context when a worker exits non-zero or writes no report.
