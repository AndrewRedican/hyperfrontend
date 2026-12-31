# Changelog

All notable changes to this project will be documented in this file.

## [0.15.7](https://github.com/AndrewRedican/hyperfrontend/compare/b116187d1eaa8d44674db1a8b25586ba2dc173a1...bdb3cd7ef738bbf8409fc435b239870d671765b9) - 2026-12-31

### Breaking Changes

- **BREAKING** **lib-string-utils:** throw a syntax error on malformed base64 on every platform

### Dependency Updates

- **lib-cryptography:** accept and refuse the same inputs on every platform
- **BREAKING** **lib-string-utils:** throw a syntax error on malformed base64 on every platform

## [0.15.6](https://github.com/AndrewRedican/hyperfrontend/compare/a96ed18f21cce5d110ba03d41a1ff6a0821dc62d...f7a86a23a6540d775bed017eaaab42a7cad2edff) - 2026-12-30

### Breaking Changes

- **BREAKING** **lib-ui-utils:** sync the border box and leave position alone
- **BREAKING** **lib-ui-utils:** hide elements from clicks and assistive tech
- **BREAKING** **lib-ui-utils:** reject style values that can end a declaration
- **BREAKING** **lib-list-utils:** include undefined in the last map key return type

### Dependency Updates

- **lib-ui-utils:** keep synced elements in place through scrolling
- **BREAKING** **lib-ui-utils:** sync the border box and leave position alone
- **lib-ui-utils:** look for an element before the first poll interval
- **BREAKING** **lib-ui-utils:** hide elements from clicks and assistive tech
- **lib-ui-utils:** attach and detach by direct parent only
- **lib-ui-utils:** validate selector names and escape line breaks
- **BREAKING** **lib-ui-utils:** reject style values that can end a declaration
- **lib-ui-utils:** spell the stylesheet and selector errors correctly
- **BREAKING** **lib-list-utils:** include undefined in the last map key return type
- **lib-list-utils:** pop lifo pulls instead of copying the list
- **lib-project-scope:** decode big-endian utf-16 as big-endian
- **lib-project-scope:** match glob patterns in polynomial time
- **lib-project-scope:** follow nested conditions in package exports
- **lib-project-scope:** keep absent package fields out of the manifest
- **lib-project-scope:** print unified diffs that git apply accepts
- **lib-project-scope:** hide what a deleted tree directory held
- **lib-project-scope:** resolve a relative tree root
- **lib-project-scope:** check every symlink along a tree path
- **lib-cryptography:** close a vault safely twice and refuse late calls

## [0.15.5](https://github.com/AndrewRedican/hyperfrontend/compare/47ed6807d2c979c2aef0a873419b6d9a3ce12baf...43aba60ed62340048b50b1ad27e3e9344236c49a) - 2026-12-27

### Dependency Updates

- **lib-testing:** let bundlers drop matchers and key tables never read
- **lib-builder:** let bundlers drop the help text never read
- **lib-network-protocol:** let bundlers drop bound factories never read
- **lib-cryptography:** let bundlers drop bound functions never read
- **lib-data-utils:** let bundlers drop the depth traversal never read
- **lib-immutable-api-utils:** let bundlers drop namespaces never read

## [0.15.4](https://github.com/AndrewRedican/hyperfrontend/compare/05a2e53f30784dc39a6f8071d70fb046bbb67a93...b38a6c72356aac4a9eeb334419f2c2628176b732) - 2026-12-25

### Dependency Updates

- **lib-builder:** let bundlers drop module constants never read
- **lib-builder:** keep the pre-pass worker out of the dependencies entry

## [0.15.3](https://github.com/AndrewRedican/hyperfrontend/compare/718263b7ff587a4b250b641884a379de0893874f...4125d237787ced28ced477b4facbdcf881df975d) - 2026-12-24

### Bug Fixes

- let bundlers drop the frozen tables never read

### Dependency Updates

- **lib-forge:** let bundlers drop host schemes and tables never read
- **lib-server:** let bundlers drop module constants never read
- **lib-server:** forward requests to services chosen by host

## [0.15.2](https://github.com/AndrewRedican/hyperfrontend/compare/1a04a4f96068dbc7f94944e657a64f19237e066b...44925b1890bee8315888290454e5875fa4ce98e3) - 2026-12-21

### Dependency Updates

- **lib-builder:** remove the output of a failed build
- **lib-builder:** minify on the rollup worker's own thread
- **lib-nexus:** let bundlers drop unused exports and the default broker
- **lib-testing:** let unused matchers and blocks shake out
- **lib-project-scope:** mark scoped loggers and caches pure
- **lib-questions:** mark the prompt constant objects pure
- **lib-network-protocol:** mark error codes and versions pure
- **lib-cryptography:** mark load-time configs and subtle pure
- **lib-ui-utils:** mark the stylesheet registries pure
- **lib-json-utils:** mark the escape table pure
- **lib-logging:** mark the default logger pure
- **lib-immutable-api-utils:** let unused built-in captures shake out

## [0.15.1](https://github.com/AndrewRedican/hyperfrontend/compare/21da40f96e9417c902e8baa3fdf200be2e9c7c35...bc2c1ad2a66d5e6a718844388bc2e870e7b7ece6) - 2026-12-16

### Dependency Updates

- **lib-testing:** name what passed close to its time limit
- **lib-testing:** give a wait twenty seconds by default
- **lib-server:** ship a process's lines and keep them in a store that forgets

## [0.15.0](https://github.com/AndrewRedican/hyperfrontend/compare/f1487eaf529b72111b95fc29074c6be83fdbc770...8d749ae67ef0b05bc4c95fc6936207f993cf0c18) - 2026-12-12

### Breaking Changes

- **BREAKING** **lib-testing:** require node 22.24 or later
- **BREAKING** require node 22.24 or later
- **BREAKING** **lib-builder:** require node 22.24 or later
- **BREAKING** **lib-versioning:** require node 22.24 or later
- **BREAKING** **lib-forge:** require node 22.24 or later
- **BREAKING** **lib-server:** require node 22.24 or later
- **BREAKING** **lib-questions:** require node 22.24 or later
- **BREAKING** **lib-project-scope:** require node 22.24 or later
- **BREAKING** **lib-nexus:** require node 22.24 or later
- **BREAKING** **lib-network-protocol:** require node 22.24 or later
- **BREAKING** **lib-cryptography:** require node 22.24 or later

### Features

- **BREAKING** require node 22.24 or later

### Dependency Updates

- **BREAKING** **lib-testing:** require node 22.24 or later
- **BREAKING** **lib-builder:** require node 22.24 or later
- **BREAKING** **lib-versioning:** require node 22.24 or later
- **BREAKING** **lib-forge:** require node 22.24 or later
- **BREAKING** **lib-server:** require node 22.24 or later
- **BREAKING** **lib-questions:** require node 22.24 or later
- **BREAKING** **lib-project-scope:** require node 22.24 or later
- **BREAKING** **lib-nexus:** require node 22.24 or later
- **BREAKING** **lib-network-protocol:** require node 22.24 or later
- **BREAKING** **lib-cryptography:** require node 22.24 or later
- **lib-server:** accept origin patterns in cors and the environment readers
- **lib-forge:** add the forge service with its registry, sign-in, tokens and git transport
- **lib-forge:** add the forge entry with the push event and the capabilities forge lacks

## [0.14.4](https://github.com/AndrewRedican/hyperfrontend/compare/2265c166bf6507fd0a1fa72e0331d80cb91b2b24...706b4e9bc0962f5ff4dffa024165ef2592591eb3) - 2026-12-09

### Dependency Updates

- **lib-server:** add a shield entry that keeps hostile clients out by reason code

## [0.14.3](https://github.com/AndrewRedican/hyperfrontend/compare/1de61db98e4fb143d671656221295fc1a281fde0...5b8d8ebab3942cc18d81a3f82fb4d722821425f2) - 2026-12-07

### Breaking Changes

- **BREAKING** **lib-server:** bound long requests per route and a silent body or stream

### Dependency Updates

- **lib-versioning:** end generated upper bounds on the lowest prerelease
- **BREAKING** **lib-server:** bound long requests per route and a silent body or stream
- **lib-versioning:** accept declared hosts when inferring a repository
- **lib-forge:** add a client of the run-state service
- **lib-versioning:** build host addresses on the forge model
- **lib-forge:** add host contracts and a model of host addresses

## [0.14.2](https://github.com/AndrewRedican/hyperfrontend/compare/ca32edfc57223a23d14efecdc9170a9b584606f7...573c883bbc8b1c86580e5820eb8a9655745bef5b) - 2026-12-06

### Breaking Changes

- **BREAKING** **lib-server:** refuse unknown options in service and environment

### Dependency Updates

- **BREAKING** **lib-server:** refuse unknown options in service and environment
- **lib-server:** refuse a request that repeats authorization
- **lib-server:** keep private and no-store against header rules
- **lib-time-utils:** wait delays and intervals past the timer ceiling

## [0.14.1](https://github.com/AndrewRedican/hyperfrontend/compare/2d646b297221a943f5b80fa6c4c7bb6308109203...ea1ba0f7797a878aac32d75f63f7cd1bdcdf6bf6) - 2026-12-04

### Breaking Changes

- **BREAKING** **lib-server:** ServiceEvent has a third member, TurnEvent. A sink that reads route, path or method without narrowing on event.type, that narrows with a single test of event.type, or that switches over every event type, no longer compiles until it handles type 'turn'. ServiceDeps.report now takes RequestEvent | FailureEvent: a function typed by it no longer accepts a ServiceEvent. FailureEvent gains two optional fields, schedule and cause, and a failure reported with an HttpError prints cause=<code> at the end of its line. No other line formatEvent writes changes.

### Dependency Updates

- **lib-server:** add the sqlite built-ins of the store entry
- **lib-server:** add the store entry with memory and file built-ins
- **lib-server:** add the identity entry
- **lib-time-utils:** cut a sleep short with an abort signal
- **BREAKING** **lib-server:** report a scheduled turn as a third service event
- **lib-server:** read lists and bounded durations from the environment
- **lib-server:** type guard and chain over a composed step
- **lib-server:** leave a cookie response that says no-store unstored

## [0.14.0](https://github.com/AndrewRedican/hyperfrontend/compare/0ef83980279c5e4c2f7853543e9d363639ce7e5f...83b146140ad8fd5258c00839e933c5977ef96645) - 2026-11-22

### Features

- write hf-release.json into every built shell

### Dependency Updates

- **lib-server:** export the service contract, the runner and the two entries
- **lib-server:** add the service runner
- **lib-server:** add the asynchronous service contract
- **lib-server:** add the release manifest entry
- **lib-server:** add the environment entry
- **lib-server:** judge static paths as stored and clear failed answers
- **lib-server:** skip rule headers that break framing or cache a failure

## [0.13.0](https://github.com/AndrewRedican/hyperfrontend/compare/92d4d378897da6165a87f5ae6334a0e60e9bc229...bf9080f73e8b9dcf9b13c90999ffe05eb16ad5fc) - 2026-11-22

### Features

- serve through the server kernel and its header policy

### Dependency Updates

- **lib-server:** add the server kernel package

## [0.12.2](https://github.com/AndrewRedican/hyperfrontend/compare/bdd9c9c1a4f231b20b7c26d83c01824a620b88cb...344550374035f097ad1bdbac4075c46c756e235d) - 2026-11-16

### Dependency Updates

- **lib-versioning:** read semver ranges the way npm does
- **lib-versioning:** bound caret and tilde comparators by the span they stand for

## [0.12.1](https://github.com/AndrewRedican/hyperfrontend/compare/b5eefe8d581c111792730f9d42dcbce5ce8c24e7...26bc4bfd43c5b267e36406c600203c603df7c169) - 2026-11-09

### Dependency Updates

- **lib-builder:** resolve tsc beside the builder before the workspace root

## [0.12.0](https://github.com/AndrewRedican/hyperfrontend/compare/6cfa324760214038890a3a4212fed76a840fa38e...998de01185d0dd0a73bb3c4fff5ca8d33b06703e) - 2026-11-07

### Features

- pass commands hf does not own to the workspace

### Dependency Updates

- **lib-workspace:** add the build, test, typecheck, e2e and publish executors
- **lib-testing:** install a packed consumer without trusting cached package metadata
- **lib-builder:** run the rollup worker on the main thread only

## [0.11.7](https://github.com/AndrewRedican/hyperfrontend/compare/26d9e6c609557d561dac4ad9179417adc7d3755f...e1fedeaec2e4a890fb7767750298f48de3434cbe) - 2026-11-05

### Dependency Updates

- **tool-package:** let the version batch inherit the commit window
- **tool-package:** release a library the graph rebuilds

## [0.11.6](https://github.com/AndrewRedican/hyperfrontend/compare/07570357d738e1194aee2d1387253432b0add3c8...9efd63cbe268b1103496863894a05adc572641e0) - 2026-11-05

### Bug Fixes

- quote npm and package manager spawns for cmd.exe

## [0.11.5](https://github.com/AndrewRedican/hyperfrontend/compare/5d6aaa1c9353303f77b6ac186afba9720b948d84...28ab8c85dd6b02b45c755c6ddbd19adc54645fe8) - 2026-10-14

### Bug Fixes

- canonicalise the static root before confining request paths

## [0.11.4](https://github.com/AndrewRedican/hyperfrontend/compare/5a49a82851e6018aa9921fd9b0d94fb5d025220f...793105a4c3e18eaa043e6b7307f95ba143b9fdcf) - 2026-10-11

### Bug Fixes

- point the nx plugin manifests at the index.cjs implementations

## [0.11.3](https://github.com/AndrewRedican/hyperfrontend/compare/b12f6f1097dfaa1e79fe4e49c669618f7e980857...9cb8baf39ab84f10d5585969ad5afb8bd299def0) - 2026-10-04

### Bug Fixes

- read the packed tarball name from crlf output
- keep crlf line endings in wired entry files
- spawn package managers through a shell on windows

## [0.11.2](https://github.com/AndrewRedican/hyperfrontend/compare/f65ad13fb8e8290b672395bad080716f97b8c849...93c710ebed44ae1c891f829cbc8860547bb1c287) - 2026-10-03

### Bug Fixes

- declare the shell source entry as its root export

## [0.11.1](https://github.com/AndrewRedican/hyperfrontend/compare/1d0a199aea462d6fe6bd1f889191274026d1d896...5c5b6e17fffdbb24234b5eaf5929d48f6d036e32) - 2026-10-02

### Bug Fixes

- deliver the shell to any --out the build can own

## [0.11.0](https://github.com/AndrewRedican/hyperfrontend/compare/41325ecf9b3f15f597cddadd5fbe6ab68f59eab7...0b29046380fe4d229ccd9fdaa2e9531c079c688a) - 2026-09-27

### Features

- conceal an unresponsive feature's frame when the host asks
- revive an unresponsive feature with the reopen policy
- report whether an unresponsive feature's frame is gone

## [0.10.1](https://github.com/AndrewRedican/hyperfrontend/compare/1da8d849d452d29d09852ff563c9bd3fee7fa9c3...adf0a4f77dece2be855e7ab88185a4fe84e7b16b) - 2026-09-14

### Bug Fixes

- reject a failed bind instead of crashing the process
- resolve the display mode before tearing down the running session
- judge the opener policy the served origin actually applies
- declare no module type in the generated shell manifest

## [0.10.0](https://github.com/AndrewRedican/hyperfrontend/compare/e25d9f8086e811f1bef3e27faa26c5154b35956d...f023a31421faf134805953fc5e3d74d291dd37c7) - 2026-09-08

### Features

- warn when declared modes outlive the origin's opener policy
- fail a windowed mount fast when its window stops being reachable
- expand a declared isolation into the served origin's headers
- declare cross-origin isolation and withdraw the modes it cannot serve

## [0.9.0](https://github.com/AndrewRedican/hyperfrontend/compare/a638efc58ce78e9a84dd21992e7f5c675bd5e7f6...c2798e1479f78d5909adb098595846152a6f9350) - 2026-09-07

### Breaking Changes

- **BREAKING** SecurityProtocol is 'none' | 'v3' | 'v4' across createShell, createFeature, feature.config, hf build --protocol, and the build executor schema; v1 and v2 no longer build, negotiation is fail-closed, and v4 rejects a shared key shorter than 16 characters.

### Features

- **BREAKING** negotiate v3/v4 fail-closed and enforce the v4 shared-key rules

## [0.8.1](https://github.com/AndrewRedican/hyperfrontend/compare/ae4f6a6d3eaea1b3382ff6d84049fe2cb5474d4e...7b6cf80e7cfba3085e9d938d6298f5775f3401eb) - 2026-09-03

### Bug Fixes

- stop the hostee heartbeat and visibility reporters when the handle is told to close
- **tool-testing:** make the DOM global the window, and serve the EventTarget methods it inherits

## [0.8.0](https://github.com/AndrewRedican/hyperfrontend/compare/b22d3335975d9dc7f70253c08bb39fc0a4b47b16...999f0dbfbe2e5e700ec06899bc2467b5e17539de) - 2026-08-23

### Features

- expose hosted-ness on the feature handle

### Bug Fixes

- reconcile page visibility instead of trusting its announcement

## [0.7.1](https://github.com/AndrewRedican/hyperfrontend/compare/ee192ea7bb541593e6590243a08a29b68d69a1ac...514941cca7b348b15dbc663174874f6237fc4f06) - 2026-08-20

### Features

- give shell errors a structured reason
- emit reproducible shell tarballs
- make the dev debug ui port configurable
- fall back to the platform PORT variable for hf serve

### Bug Fixes

- detect a frame killed while the page was hidden

## [0.7.0](https://github.com/AndrewRedican/hyperfrontend/compare/725db1b4556be686fd460b69424229a7d5ac5a63...711cd92957261be5b531486c08f51daab2f60cec) - 2026-08-15

### Features

- serve built sites in production with an hf serve command

### Bug Fixes

- answer malformed request paths instead of crashing the server
- build generated shells without a declaration map
- widen the unresponsive policy where a generated shell crosses into the sdk

### Other

- **lib-builder:** drop the declaration-map changes

## [0.6.0](https://github.com/AndrewRedican/hyperfrontend/compare/641f582281b0d20f2953e47aa7a815c210d916f2...a1f6e3b4e6b9f0ad51c8908b2fb641deed0078e3) - 2026-08-10

### Features

- serve directory urls from their index.html in the dev server

### Bug Fixes

- redirect directory urls to the resolved path, not the raw request
- export the entry types the emitted cross-entry declarations reference

## [0.5.1](https://github.com/AndrewRedican/hyperfrontend/compare/135d10985b6f139f816af06c6e3996abf338d21d...bd296466c3f2a5e25643e7eeff8b1c4bf040e4fc) - 2026-08-04

### Bug Fixes

- hold the cross-origin handshake until the feature frame loads

## [0.5.0](https://github.com/AndrewRedican/hyperfrontend/compare/208793adace114439414819cd1cd8ca9e8b121ca...7e783d3d9e6b6b3a42d226b44256b943958a5813) - 2026-08-04

### Features

- add devkit bridge and nx entry barrels

### Bug Fixes

- make hf init idempotent and partial-apply safe

## [0.4.0](https://github.com/AndrewRedican/hyperfrontend/compare/d07b3add2620b9c6e9ddcf48e01571b8788a3bc7...a6d9ac8c48d1c3edbb8bf54c5a561fb3cde590da) - 2026-08-02

### Features

- accept the extended feature config keys in the authoring type
- type request, handle, and isDirty on generated shell handles

### Bug Fixes

- declare tslib and the rollup platform bindings for cold hf build

## [0.3.0](https://github.com/AndrewRedican/hyperfrontend/compare/74110dd15151bfc8360ef4edcdb1086cb003c909...a830a2c5d3a9b7c9c9955a42823b49a4aaa4b3e8) - 2026-08-01

### Breaking Changes

- **BREAKING** coordinate presentation host-side with contract-declared display modes
- **BREAKING** throw when registering v2 security without a shared key
- **BREAKING** is Open stays false after open() until the handshake completes; ready() rejects when no host answers

### Features

- adopt a reloaded feature on its existing mount
- **BREAKING** coordinate presentation host-side with contract-declared display modes
- delegate frame permissions and add host-only sandbox containment
- add four-state liveness, closing flush window, and dirty state
- validate action payloads on send and receive
- announce contract versions and gate compatibility
- add hostee security options and shared registration
- add allow-open option to the nx build executor
- **BREAKING** adopt asynchronous wire-gated open with origin pinning and timeout errors

### Bug Fixes

- **BREAKING** throw when registering v2 security without a shared key

## [0.2.0](https://github.com/AndrewRedican/hyperfrontend/compare/6b5a02be62850b0509b9fd71ad9232655cf5fbbf...47a37497608ac765af3efb30f0b5e01950bae425) - 2026-07-05

### Features

- add request/response messaging to the shell and feature handles
- generate typed, protocol-carrying, self-contained connectors
- add the experience-plugin lifecycle seam to the shell
- export contract option types from the hostee entry

### Bug Fixes

- locate debug-UI assets from the package bin layout
- bundle workspace deps into the nx plugin entries
- invert feature contracts for host-side channels
- keep hf dev serving and ship a self-locating debug UI
- relativize generated contract imports and type handler stubs

## 0.1.0 - 2026-06-28

### Features

- add devkit-free Nx plugin (feature generator, build/serve executors)
- implement dev server and debug UI
- add hf CLI with init, build, and dev commands
- implement shell generation
- core host and hostee SDK implemented

### Bug Fixes

- verify message origin in debug UI handler
- slug shell names with a linear scan to avoid ReDoS
- escape backslashes in source literals without regex
