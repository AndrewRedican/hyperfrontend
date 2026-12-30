# Changelog

All notable changes to this project will be documented in this file.

## [1.0.0](https://github.com/AndrewRedican/hyperfrontend/compare/a96ed18f21cce5d110ba03d41a1ff6a0821dc62d...ceeb124f0b14ce88c2f8339f8c67f3ef76cf7492) - 2026-12-30

### Breaking Changes

- **BREAKING** sync the border box and leave position alone
- **BREAKING** hide elements from clicks and assistive tech
- **BREAKING** reject out-of-range channels in rgbToHex
- **BREAKING** spread simpleHash output over all six characters
- **BREAKING** reject style values that can end a declaration
- **BREAKING** **lib-list-utils:** include undefined in the last map key return type

### Security

- validate selector names and escape line breaks
- **BREAKING** reject style values that can end a declaration

### Features

- abandon setupAudio with an abort signal
- keep synced elements in place through scrolling

### Bug Fixes

- unlock audio on touchend, resume a suspended context
- listen for touches passively and on touchcancel
- ignore pinch jitter and escape during composition
- press clickAtPosition on the element under the point
- **BREAKING** sync the border box and leave position alone
- **BREAKING** hide elements from clicks and assistive tech
- attach and detach by direct parent only
- parse rgb strings with css spacing and a bare alpha
- **BREAKING** reject out-of-range channels in rgbToHex
- drop the null hexToRgb never returns from its type
- recognise iPadOS as a mobile device
- read the navigator only where there is one
- **BREAKING** spread simpleHash output over all six characters
- spell the stylesheet and selector errors correctly

### Performance

- look for an element before the first poll interval

### Documentation

- rewrite the readmes and link the web apis they name
- say what getColorVariation returns
- declare web worker support per entry point
- open readmes with what each entry does

### Code Refactoring

- disconnect the resize observer on teardown
- leave applied styles unlabelled
- drop the unused stylesheet registries

### Build

- drop the logging and random generator dependencies

### Chores

- drop history from the test config note

### Dependency Updates

- **lib-workspace:** generate the schemas from tagged options types
- **lib-workspace:** move option defaults and positional args into jsdoc
- **lib-list-utils:** rewrite the readme around reference-unique lists
- **BREAKING** **lib-list-utils:** include undefined in the last map key return type
- **lib-list-utils:** correct the value picker example and lifo jsdoc
- **lib-list-utils:** pop lifo pulls instead of copying the list
- **lib-builder:** align jsdoc with native, tsc and bundling behaviour
- **lib-data-utils:** document the registered class lists
- **lib-immutable-api-utils:** curate the readme around the copies
- **lib-data-utils:** curate the readme around cycles and classes
- **lib-data-utils:** correct and wrap the circular reference examples
- **lib-data-utils:** correct the getType and createTraversal jsdoc
- **lib-data-utils:** state how unregistered objects compare and copy
- **lib-function-utils:** curate the readme around the three wrappers
- **lib-function-utils:** state call and return semantics in jsdoc
- update versions for lib-versioning, lib-workspace

## [0.0.17](https://github.com/AndrewRedican/hyperfrontend/compare/47ed6807d2c979c2aef0a873419b6d9a3ce12baf...43aba60ed62340048b50b1ad27e3e9344236c49a) - 2026-12-27

### Dependency Updates

- **lib-testing:** let bundlers drop matchers and key tables never read
- **lib-builder:** let bundlers drop the help text never read
- **lib-data-utils:** let bundlers drop the depth traversal never read
- **lib-immutable-api-utils:** let bundlers drop namespaces never read

## [0.0.16](https://github.com/AndrewRedican/hyperfrontend/compare/718263b7ff587a4b250b641884a379de0893874f...b38a6c72356aac4a9eeb334419f2c2628176b732) - 2026-12-25

### Dependency Updates

- **lib-builder:** let bundlers drop module constants never read
- **lib-builder:** keep the pre-pass worker out of the dependencies entry

## [0.0.15](https://github.com/AndrewRedican/hyperfrontend/compare/1a04a4f96068dbc7f94944e657a64f19237e066b...44925b1890bee8315888290454e5875fa4ce98e3) - 2026-12-21

### Bug Fixes

- mark the stylesheet registries pure

### Dependency Updates

- **lib-builder:** remove the output of a failed build
- **lib-builder:** minify on the rollup worker's own thread
- **lib-testing:** let unused matchers and blocks shake out
- **lib-logging:** mark the default logger pure
- **lib-immutable-api-utils:** let unused built-in captures shake out

## [0.0.14](https://github.com/AndrewRedican/hyperfrontend/compare/21da40f96e9417c902e8baa3fdf200be2e9c7c35...bc2c1ad2a66d5e6a718844388bc2e870e7b7ece6) - 2026-12-16

### Dependency Updates

- **lib-testing:** name what passed close to its time limit
- **lib-testing:** give a wait twenty seconds by default

## [0.0.13](https://github.com/AndrewRedican/hyperfrontend/compare/ec05257ef2e7854b22a608317abbeb8fd196f960...8d749ae67ef0b05bc4c95fc6936207f993cf0c18) - 2026-12-12

### Breaking Changes

- **BREAKING** **lib-testing:** require node 22.24 or later
- **BREAKING** **lib-builder:** require node 22.24 or later

### Dependency Updates

- **BREAKING** **lib-testing:** require node 22.24 or later
- **BREAKING** **lib-builder:** require node 22.24 or later

## [0.0.12](https://github.com/AndrewRedican/hyperfrontend/compare/b5eefe8d581c111792730f9d42dcbce5ce8c24e7...53c5568a9af0f5ee16b6188d3373feb7375ed249) - 2026-11-12

### Dependency Updates

- **lib-workspace:** typecheck on the engine's own typescript before the workspace's

## [0.0.11](https://github.com/AndrewRedican/hyperfrontend/compare/6cfa324760214038890a3a4212fed76a840fa38e...998de01185d0dd0a73bb3c4fff5ca8d33b06703e) - 2026-11-07

### Dependency Updates

- **lib-workspace:** add the build, test, typecheck, e2e and publish executors
- **lib-testing:** install a packed consumer without trusting cached package metadata
- **lib-builder:** run the rollup worker on the main thread only

## [0.0.10](https://github.com/AndrewRedican/hyperfrontend/compare/41325ecf9b3f15f597cddadd5fbe6ab68f59eab7...e1fedeaec2e4a890fb7767750298f48de3434cbe) - 2026-11-05

### Breaking Changes

- **BREAKING** **lib-builder:** stop loading the rollup worker from the bundle/rollup entry
- **BREAKING** **lib-builder:** emit index.mjs and index.cjs for module outputs
- **BREAKING** **lib-builder:** fail the build on a declared export it cannot publish

### Dependency Updates

- **tool-package:** let the version batch inherit the commit window
- **tool-package:** release a library the graph rebuilds
- **lib-testing:** double trailing backslashes in quoteForCmd without a backtracking regex
- **tool-package:** declare operating systems in make-publishable output
- **tool-package:** quote the e2e and publish executors' npm spawns for cmd.exe
- **lib-testing:** quote the packed consumer's npm install for cmd.exe
- **lib-testing:** add shimCommand to the process entry
- **tool-package:** run the nx e2e suites one at a time on windows
- **lib-testing:** run a project's tests from the real path of its root
- **lib-testing:** add sendSignal and cleanSignalExit
- **lib-testing:** match setup files by their real path
- **lib-builder:** keep platform-restricted packages external
- **lib-builder:** keep chunks a bare side-effect import reaches
- **lib-builder:** fail the build on a declaration alias cycle between entries
- **lib-builder:** list every third-party package the output inlines in THIRD_PARTY_LICENSES.md
- **lib-builder:** reproduce dependency license texts in THIRD_PARTY_LICENSES.md
- **tool-package:** drop npm's silent flag from the version remedies
- **tool-package:** locate generator templates from the tree root
- **tool-package:** add a provenance option to the publish executor
- **tool-package:** locate the test runner from the workspace root
- **lib-testing:** pass consumer run arguments and result path through the environment
- **tool-package:** scaffold e2e specs on the packed consumer
- **tool-package:** hand e2e suites the packed tarball path
- **lib-testing:** drive a packed package from a consumer entry
- **lib-builder:** skip type checking in workers that drop diagnostics
- **lib-builder:** build browser bundles from one entry, refuse several
- **lib-testing:** reset a mock to the implementation it was created with
- **lib-testing:** type a fake child's pid as possibly undefined, as Node does
- **lib-testing:** deliver a late ResizeObserver notification with resizeLate
- **lib-testing:** add the browser entry for linked windows and a driven ResizeObserver
- **lib-testing:** add the process entry for terminal, stdio and child process stand-ins
- **lib-testing:** add the fs entry for self-cleaning temporary directories and fixture trees
- **lib-testing:** add clearMocks, resetMocks and restoreMocks to the test config
- **lib-testing:** add waitFor, waitUntil, flushPromises, sleep and createDeferred
- **lib-testing:** add createMock for typed, automatically mocked objects
- **lib-testing:** add jest.replaceProperty, jest.stubEnv and jest.stubGlobal
- **lib-builder:** inline dynamic imports into each library entry bundle
- **tool-package:** drop the e2e template's unknown rule directive
- **tool-package:** keep existing config when make-publishable re-runs
- **tool-package:** import make-publishable statically
- **tool-package:** scaffold libraries with the workspace lint config
- **lib-builder:** strip lint pragmas from bundled dependency code
- **tool-package:** typecheck each project's spec config alongside its library config
- **lib-testing:** read the alias file in one step instead of checking it first
- **tool-package:** scaffold e2e projects with an audit target and assertive spec names
- **tool-package:** scaffold libraries at 0.0.0 with a bare test target and runner config types
- **tool-package:** register a publishable library in ci, the root readme and the docs site
- **lib-testing:** promote the test runtime to the publishable @hyperfrontend/testing package
- **lib-builder:** build the bin descriptor's output dir natively
- **lib-builder:** keep resolved workspace dependency paths native
- **tool-package:** quote the tarball path when npm runs through the windows shell
- **lib-builder:** drop type diagnostics computed without path mappings
- **lib-builder:** retry report directory removal on transient windows locks
- **lib-builder:** keep core modules external without module.isBuiltin
- **BREAKING** **lib-builder:** stop loading the rollup worker from the bundle/rollup entry
- **lib-builder:** expose the crypto global to the rollup worker on node 18
- **BREAKING** **lib-builder:** emit index.mjs and index.cjs for module outputs
- **tool-package:** run the tsc entry script on node for typecheck
- **lib-builder:** run the tsc entry script on node for declaration emit
- **tool-package:** pass the e2e executor preloads as file urls
- **tool-package:** pass the test executor preload as a file url
- **tool-package:** report workspace-relative paths with posix separators
- **tool-package:** split text on crlf line endings
- **tool-package:** spawn npm through a shell on windows
- **lib-builder:** split worker stderr on crlf line endings
- **lib-builder:** rewrite only native separators to forward slashes
- **lib-builder:** walk up to package.json from native windows paths
- **lib-builder:** guard bundled deps against native windows paths
- **BREAKING** **lib-builder:** fail the build on a declared export it cannot publish
- **tool-package:** fold the compatibility matrix into the version commit
- **tool-package:** expose the builder clean option to projects
- **lib-builder:** clean only an owned output and add the clean option

## [0.0.9](https://github.com/AndrewRedican/hyperfrontend/compare/a638efc58ce78e9a84dd21992e7f5c675bd5e7f6...adf0a4f77dece2be855e7ab88185a4fe84e7b16b) - 2026-09-14

### Bug Fixes

- give each entry its own declarations by moving the sources into the entry directories
- reclaim a stylesheet label whose element left the document
- escape the value of an attribute selector
- stop the element poll before invoking a throwing onSuccess

## [0.0.8](https://github.com/AndrewRedican/hyperfrontend/compare/29dc54d58c2b3c8b8dd35f7c546ebc6cd9191f6e...7b6cf80e7cfba3085e9d938d6298f5775f3401eb) - 2026-09-03

### Bug Fixes

- **tool-testing:** drain the timer queue and clamp a delay the way a real scheduler does

## [0.0.7](https://github.com/AndrewRedican/hyperfrontend/compare/5f116abb8ba6355dfb283fa03b7481e5eb029480...cc16961a470190848f71a7cce41f7377bc4511a4) - 2026-08-25

### Bug Fixes

- stop discarding the caller's onSuccess

## [0.0.6](https://github.com/AndrewRedican/hyperfrontend/compare/d96fee4d4d3a70178c8a01e5f2e2ae675fa23f37...466c0388c4cd516b9c704214140b4df1004098e6) - 2026-06-23

### Other

- **@hyperfrontend/workspace:** remove lib-builder and tool-package as implicit dependencies for all lib projects

## [0.0.5](https://github.com/AndrewRedican/hyperfrontend/compare/c8db08be8b183addd26caf81fdd17fb3693f296f...61a93d778d6b84915c51120f315e81b3a16fd67c) - 2026-04-06

### Bug Fixes

- use exclusively @hyperfrontend/logging api for logs

## [0.0.4](https://github.com/AndrewRedican/hyperfrontend/compare/lib-ui-utils@0.0.3...lib-ui-utils@0.0.4) - 2026-03-08


## [0.0.3](https://github.com/AndrewRedican/hyperfrontend/compare/lib-ui-utils@0.0.2...lib-ui-utils@0.0.3) - 2026-03-02

### Bug Fixes

- **lib-ui-utils:** correct package exports and main entrypoint ([39b9f3f](https://github.com/AndrewRedican/hyperfrontend/commit/39b9f3f339a433558e1f74bf761316ca7ae56cb1))

## [0.0.2](https://github.com/AndrewRedican/hyperfrontend/compare/lib-ui-utils@0.0.1...lib-ui-utils@0.0.2) - 2026-02-26


## 0.0.1 - 2026-02-15

