# Changelog

All notable changes to this project will be documented in this file.

## [0.8.5](https://github.com/AndrewRedican/hyperfrontend/compare/a96ed18f21cce5d110ba03d41a1ff6a0821dc62d...919a269d5e97e75bd8dd5e6b649a20b1e1392f4f) - 2026-12-30

### Dependency Updates

- **lib-project-scope:** decode big-endian utf-16 as big-endian
- **lib-project-scope:** match glob patterns in polynomial time

## [0.8.4](https://github.com/AndrewRedican/hyperfrontend/compare/47ed6807d2c979c2aef0a873419b6d9a3ce12baf...43aba60ed62340048b50b1ad27e3e9344236c49a) - 2026-12-27

### Bug Fixes

- let bundlers drop the help text never read

### Dependency Updates

- **lib-data-utils:** let bundlers drop the depth traversal never read
- **lib-immutable-api-utils:** let bundlers drop namespaces never read

## [0.8.3](https://github.com/AndrewRedican/hyperfrontend/compare/05a2e53f30784dc39a6f8071d70fb046bbb67a93...b38a6c72356aac4a9eeb334419f2c2628176b732) - 2026-12-25

### Bug Fixes

- let bundlers drop module constants never read
- keep the pre-pass worker out of the dependencies entry

## [0.8.2](https://github.com/AndrewRedican/hyperfrontend/compare/718263b7ff587a4b250b641884a379de0893874f...4125d237787ced28ced477b4facbdcf881df975d) - 2026-12-24

### Dependency Updates

- **lib-forge:** let bundlers drop host schemes and tables never read

## [0.8.1](https://github.com/AndrewRedican/hyperfrontend/compare/21da40f96e9417c902e8baa3fdf200be2e9c7c35...44925b1890bee8315888290454e5875fa4ce98e3) - 2026-12-21

### Bug Fixes

- remove the output of a failed build
- minify on the rollup worker's own thread

### Dependency Updates

- **lib-project-scope:** mark scoped loggers and caches pure
- **lib-logging:** mark the default logger pure
- **lib-immutable-api-utils:** let unused built-in captures shake out

## [0.8.0](https://github.com/AndrewRedican/hyperfrontend/compare/2265c166bf6507fd0a1fa72e0331d80cb91b2b24...8d749ae67ef0b05bc4c95fc6936207f993cf0c18) - 2026-12-12

### Breaking Changes

- **BREAKING** require node 22.24 or later
- **BREAKING** **lib-versioning:** require node 22.24 or later
- **BREAKING** **lib-forge:** require node 22.24 or later
- **BREAKING** **lib-project-scope:** require node 22.24 or later

### Features

- **BREAKING** require node 22.24 or later

### Dependency Updates

- **BREAKING** **lib-versioning:** require node 22.24 or later
- **BREAKING** **lib-forge:** require node 22.24 or later
- **BREAKING** **lib-project-scope:** require node 22.24 or later
- **lib-forge:** add the forge service with its registry, sign-in, tokens and git transport
- **lib-forge:** add the forge entry with the push event and the capabilities forge lacks

## [0.7.5](https://github.com/AndrewRedican/hyperfrontend/compare/bdd9c9c1a4f231b20b7c26d83c01824a620b88cb...5b8d8ebab3942cc18d81a3f82fb4d722821425f2) - 2026-12-07

### Dependency Updates

- **lib-versioning:** accept declared hosts when inferring a repository
- **lib-forge:** add a client of the run-state service
- **lib-versioning:** build host addresses on the forge model
- **lib-forge:** add host contracts and a model of host addresses

## [0.7.4](https://github.com/AndrewRedican/hyperfrontend/compare/b5eefe8d581c111792730f9d42dcbce5ce8c24e7...26bc4bfd43c5b267e36406c600203c603df7c169) - 2026-11-09

### Bug Fixes

- resolve tsc beside the builder before the workspace root

## [0.7.3](https://github.com/AndrewRedican/hyperfrontend/compare/6cfa324760214038890a3a4212fed76a840fa38e...998de01185d0dd0a73bb3c4fff5ca8d33b06703e) - 2026-11-07

### Bug Fixes

- run the rollup worker on the main thread only

### Dependency Updates

- **lib-workspace:** add the build, test, typecheck, e2e and publish executors

## [0.7.2](https://github.com/AndrewRedican/hyperfrontend/compare/53020db1cc2866f0363c72c738ac1dcb671bfaf2...e1fedeaec2e4a890fb7767750298f48de3434cbe) - 2026-11-05

### Dependency Updates

- **tool-package:** let the version batch inherit the commit window
- **tool-package:** release a library the graph rebuilds
- **lib-project-scope:** double trailing backslashes in quoteForCmd without a backtracking regex
- **tool-package:** declare operating systems in make-publishable output
- **tool-package:** quote the e2e and publish executors' npm spawns for cmd.exe
- **lib-project-scope:** add shimCommand for starting windows cmd shims
- **lib-project-scope:** probe file system case sensitivity on every platform
- **lib-project-scope:** export isMac and isLinux beside isWindows

## [0.7.1](https://github.com/AndrewRedican/hyperfrontend/compare/f37ceab9d2cfb0e0bf05743be43c593842126850...1f922d33dad2e3cf7f8c525c5d99a69ac2508094) - 2026-11-01

### Bug Fixes

- keep platform-restricted packages external
- keep chunks a bare side-effect import reaches

## [0.7.0](https://github.com/AndrewRedican/hyperfrontend/compare/69ac32113adab2e85b7e6f30548dde9783e45084...88748aaa668a66fede2a04f4aa4b84a0fe6e4588) - 2026-10-31

### Features

- fail the build on a declaration alias cycle between entries

## [0.6.0](https://github.com/AndrewRedican/hyperfrontend/compare/39ff2bee8839058dfa45401b99b370470aa79521...c81187334a0bdb05c27f5bd7b81e2dedc6b909d9) - 2026-10-31

### Features

- list every third-party package the output inlines in THIRD_PARTY_LICENSES.md

### Bug Fixes

- reproduce dependency license texts in THIRD_PARTY_LICENSES.md

## [0.5.4](https://github.com/AndrewRedican/hyperfrontend/compare/0fddb51472b558e4512b21a3a2e59747730085ff...2faa3ba57520a4e3248ea899da0d5266eb3c9a01) - 2026-10-25

### Bug Fixes

- build browser bundles from one entry, refuse several

### Performance

- skip type checking in workers that drop diagnostics

## [0.5.3](https://github.com/AndrewRedican/hyperfrontend/compare/48c68a5121e56df2ff34e82df2c97002142a8538...63818b0b6230c4909ee5c020b8c2e18ffa293273) - 2026-10-23

### Bug Fixes

- inline dynamic imports into each library entry bundle

## [0.5.2](https://github.com/AndrewRedican/hyperfrontend/compare/07570357d738e1194aee2d1387253432b0add3c8...7a5eed4290fa24dc4a4942c8199fae010dd93aaf) - 2026-10-22

### Bug Fixes

- strip lint pragmas from bundled dependency code

## [0.5.1](https://github.com/AndrewRedican/hyperfrontend/compare/5d6aaa1c9353303f77b6ac186afba9720b948d84...28ab8c85dd6b02b45c755c6ddbd19adc54645fe8) - 2026-10-14

### Bug Fixes

- build the bin descriptor's output dir natively
- keep resolved workspace dependency paths native
- drop type diagnostics computed without path mappings
- retry report directory removal on transient windows locks

## [0.5.0](https://github.com/AndrewRedican/hyperfrontend/compare/5a49a82851e6018aa9921fd9b0d94fb5d025220f...793105a4c3e18eaa043e6b7307f95ba143b9fdcf) - 2026-10-11

### Breaking Changes

- **BREAKING** stop loading the rollup worker from the bundle/rollup entry
- **BREAKING** emit index.mjs and index.cjs for module outputs

### Features

- **BREAKING** emit index.mjs and index.cjs for module outputs

### Bug Fixes

- keep core modules external without module.isBuiltin
- **BREAKING** stop loading the rollup worker from the bundle/rollup entry
- expose the crypto global to the rollup worker on node 18
- run the tsc entry script on node for declaration emit

## [0.4.1](https://github.com/AndrewRedican/hyperfrontend/compare/3475cc3f9d8075353173717ca5d15eecb9041924...9cb8baf39ab84f10d5585969ad5afb8bd299def0) - 2026-10-04

### Bug Fixes

- split worker stderr on crlf line endings
- rewrite only native separators to forward slashes
- walk up to package.json from native windows paths
- guard bundled deps against native windows paths

## [0.4.0](https://github.com/AndrewRedican/hyperfrontend/compare/f65ad13fb8e8290b672395bad080716f97b8c849...8bb06270342477b052ffe0afc6ef758aa70dfcdf) - 2026-10-04

### Breaking Changes

- **BREAKING** fail the build on a declared export it cannot publish

### Bug Fixes

- **BREAKING** fail the build on a declared export it cannot publish

## [0.3.0](https://github.com/AndrewRedican/hyperfrontend/compare/41325ecf9b3f15f597cddadd5fbe6ab68f59eab7...5c5b6e17fffdbb24234b5eaf5929d48f6d036e32) - 2026-10-02

### Features

- clean only an owned output and add the clean option

## [0.2.2](https://github.com/AndrewRedican/hyperfrontend/compare/a638efc58ce78e9a84dd21992e7f5c675bd5e7f6...adf0a4f77dece2be855e7ab88185a4fe84e7b16b) - 2026-09-14

### Bug Fixes

- bind a rollup-renamed import before looking its base name up by owner
- strip the source-only manifest fields from the emitted package
- omit a source export the build cannot map instead of aliasing it to the root
- refuse to clean an output path outside the workspace

## [0.2.1](https://github.com/AndrewRedican/hyperfrontend/compare/725db1b4556be686fd460b69424229a7d5ac5a63...7b6cf80e7cfba3085e9d938d6298f5775f3401eb) - 2026-09-03

### Bug Fixes

- give bundled cjs deps' esm chunks their named exports and module-scope globals
- bound dedupe ownership to entry-reachable modules and classify only free refs

## [0.2.0](https://github.com/AndrewRedican/hyperfrontend/compare/208793adace114439414819cd1cd8ca9e8b121ca...a1f6e3b4e6b9f0ad51c8908b2fb641deed0078e3) - 2026-08-10

### Features

- fail the build on cross-entry type references the target entry never exports

### Bug Fixes

- export the entry types the emitted cross-entry declarations reference

## [0.1.3](https://github.com/AndrewRedican/hyperfrontend/compare/74110dd15151bfc8360ef4edcdb1086cb003c909...a6d9ac8c48d1c3edbb8bf54c5a561fb3cde590da) - 2026-08-02

### Bug Fixes

- declare tslib and the rollup platform bindings for cold installs

## [0.1.2](https://github.com/AndrewRedican/hyperfrontend/compare/6b5a02be62850b0509b9fd71ad9232655cf5fbbf...47a37497608ac765af3efb30f0b5e01950bae425) - 2026-07-05

### Bug Fixes

- strip lint pragmas from non-minified bundle outputs
- anchor the TypeScript include filter to the workspace root

## [0.1.1](https://github.com/AndrewRedican/hyperfrontend/compare/5f116abb8ba6355dfb283fa03b7481e5eb029480...7fb26b6a30c007cd0392f1fc973265c3d25e16dd) - 2026-06-28

### Bug Fixes

- self-locate workers beside the running module to make the builder embeddable

## 0.1.0 - 2026-06-23

### Features

- clean project outputPath before emit, guarded to dist/<project>
- default EsmConfig/CjsConfig.bundleWorkspaceDeps to true when omitted
- wire BuildConfig.verbose into logger level (debug vs error)
- use HEAD in license URLs and fix stale spec-file type errors
- bail require-destructure to namespace from for non-ident/reserved-word export names, fixing invalid const { default } / { foo-bar } chunks
- tighten CJS dep output; prune bare-require demand, emit const bindings, and detructure namespace requires on acylic edges
- strip ordinary comments from _dependencies/** chenks, preserving @__PURE__ and legal annotations
- sweep empty dirs package-wide at end of bundle phase
- recognize pure .bind of global-rooted callees so dead bind-initialized dep exports prune
- tree-shake unread slots from kept frozen-namespace objects across ESM and CJS deps
- recognize aliased pure freezes and @__PURE__ calls so more dead initializers prune
- treat pure Object.freeze of fresh literals as side-effect-free so dead frozen namespaces collapse
- stop shipping JS sourcemaps from prod builds by default
- reflect package.json#files from emitted output as the final build step
- deliver CDN bundle via unpkg/jsdelivr only, drop ./bundle from exports
- add reflective files-allowlist that walks the emitted output tree
- prune dead hoisted dependencies d.ts via type-graph reachability
- strip dead code from hoisted dependencies
- prune unreachable _dependencies chunks for bundle output
- route per-entry workspace-dep imports through _dependencies/ chunks
- hoist workspace deps to _dependencies/, dedup per-entry d.ts via sibling-externalize plugin
- externalize typescript, auto-wire bin, prune orphan d.ts, default licenses, gate tarball via files allowlist
- posject inject workerization
- workerize bin script bundling via dispatchRollupWorker
- set rollup CJS output.interop='compat' to fix default imports of externalized bundled deps
- per-entry rollup workerization
- pipeline-wide memory observability + SEA fuse-split fix
- self-containment via bundleAllDeps + worker-isolated pre-pass
- instrument runBundlePhase with optional memory monitor checkpoints
- add hf-build cli bin
- add preset and build() facade
- add native bin subdomain (Node SEA)
- add bin subdomain (JS)
- add package subdomain
- add bundle subdomain
- add models and memory subpaths
- scaffold publishable library shell

### Bug Fixes

- emit const (not var) require bindings in entry/bin CJS via rollup constBindings
- include \\r in strip-comments blank class so CRLF whole-line comments collapse
- demote native-bin memory/timing diagnostics from log.info to log.debug
- scope orphan-sween bail to dep chunks, stop first-party dynamic imports disabling _dependencies/ prune
- add missing WorkspaceBundleDep / WorkspaceDepHoistPolicy to root barrel
- reScan template substitutions in comment strip to keep backtick polarity, fixing chunk corruption
- flatten shared internal d.ts dirs for libraries without a root entry
- dedup CJS shared internals symmetrically and drop dead hoisted imports
- prune SEA build intermediates after injection so only the runtime binary ships
- recurse orphan-dts prune over whole tree via entry-reachability so dist == shipped
- flatten per-entry d.ts for workspace-only deps and guard orphan-prune against referenced siblings
- preserve internal non-entry src subdirectories when flattening declarations
- add type casting that would otherwise be inferred but rollup typescript plugin is struggling with
- bundle subpath-only workspace deps via granular hoisting default
- route pre-pass _dependencies/ chunks through canonical externalize plugin
