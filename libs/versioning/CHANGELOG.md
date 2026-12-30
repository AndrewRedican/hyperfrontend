# Changelog

All notable changes to this project will be documented in this file.

## [0.15.0](https://github.com/AndrewRedican/hyperfrontend/compare/bf0fd35e7e0e1f8592c3b837405296dd1d74c3a9...f7a86a23a6540d775bed017eaaab42a7cad2edff) - 2026-12-30

### Breaking Changes

- **BREAKING** read paths as literal pathspecs of any name

### Bug Fixes

- **BREAKING** read paths as literal pathspecs of any name
- pass commit and tag messages to git as written

### Dependency Updates

- **lib-project-scope:** fail cli commands on a missing directory
- **lib-project-scope:** decode big-endian utf-16 as big-endian
- **lib-project-scope:** list nested files in tree --files-only
- **lib-project-scope:** match glob patterns in polynomial time
- **lib-project-scope:** follow nested conditions in package exports
- **lib-project-scope:** find wildcard and hidden config files
- **lib-project-scope:** take a config file's format from its extension
- **lib-project-scope:** name meta-frameworks on their base framework
- **lib-project-scope:** report the package's own version
- **lib-project-scope:** keep absent package fields out of the manifest
- **lib-project-scope:** print unified diffs that git apply accepts
- **lib-project-scope:** hide what a deleted tree directory held
- **lib-project-scope:** resolve a relative tree root
- **lib-project-scope:** check every symlink along a tree path

## [0.14.3](https://github.com/AndrewRedican/hyperfrontend/compare/a96ed18f21cce5d110ba03d41a1ff6a0821dc62d...3a39bfdb321f943a56c5d737af5f0e6ed9395d58) - 2026-12-29

### Bug Fixes

- read a name holding only npm's placeholder as new

## [0.14.2](https://github.com/AndrewRedican/hyperfrontend/compare/47ed6807d2c979c2aef0a873419b6d9a3ce12baf...43aba60ed62340048b50b1ad27e3e9344236c49a) - 2026-12-27

### Bug Fixes

- let bundlers drop the log format never read

### Dependency Updates

- **lib-builder:** let bundlers drop the help text never read
- **lib-data-utils:** let bundlers drop the depth traversal never read
- **lib-immutable-api-utils:** let bundlers drop namespaces never read

## [0.14.1](https://github.com/AndrewRedican/hyperfrontend/compare/05a2e53f30784dc39a6f8071d70fb046bbb67a93...b38a6c72356aac4a9eeb334419f2c2628176b732) - 2026-12-25

### Dependency Updates

- **lib-builder:** let bundlers drop module constants never read
- **lib-builder:** keep the pre-pass worker out of the dependencies entry

## [0.14.0](https://github.com/AndrewRedican/hyperfrontend/compare/718263b7ff587a4b250b641884a379de0893874f...4125d237787ced28ced477b4facbdcf881df975d) - 2026-12-24

### Features

- set aside staged changes, scope the staged check

### Bug Fixes

- let bundlers drop unused presets and matchers
- let a release commit take only the files it wrote

### Dependency Updates

- **lib-forge:** let bundlers drop host schemes and tables never read

## [0.13.1](https://github.com/AndrewRedican/hyperfrontend/compare/21da40f96e9417c902e8baa3fdf200be2e9c7c35...44925b1890bee8315888290454e5875fa4ce98e3) - 2026-12-21

### Bug Fixes

- skip an empty release commit on a released branch
- pin npm view's log level so a silent npm reads E404

### Dependency Updates

- **lib-builder:** remove the output of a failed build
- **lib-builder:** minify on the rollup worker's own thread
- **lib-project-scope:** mark scoped loggers and caches pure
- **lib-questions:** mark the prompt constant objects pure
- **lib-json-utils:** mark the escape table pure
- **lib-logging:** mark the default logger pure
- **lib-immutable-api-utils:** let unused built-in captures shake out

## [0.13.0](https://github.com/AndrewRedican/hyperfrontend/compare/2265c166bf6507fd0a1fa72e0331d80cb91b2b24...8d749ae67ef0b05bc4c95fc6936207f993cf0c18) - 2026-12-12

### Breaking Changes

- **BREAKING** **lib-builder:** require node 22.24 or later
- **BREAKING** require node 22.24 or later
- **BREAKING** **lib-forge:** require node 22.24 or later
- **BREAKING** **lib-questions:** require node 22.24 or later
- **BREAKING** **lib-project-scope:** require node 22.24 or later

### Features

- **BREAKING** require node 22.24 or later

### Dependency Updates

- **BREAKING** **lib-builder:** require node 22.24 or later
- **BREAKING** **lib-forge:** require node 22.24 or later
- **BREAKING** **lib-questions:** require node 22.24 or later
- **BREAKING** **lib-project-scope:** require node 22.24 or later
- **lib-forge:** add the forge service with its registry, sign-in, tokens and git transport
- **lib-forge:** add the forge entry with the push event and the capabilities forge lacks

## [0.12.0](https://github.com/AndrewRedican/hyperfrontend/compare/a4177536ceb498d803d2dd3039ee691ed342cdea...5b8d8ebab3942cc18d81a3f82fb4d722821425f2) - 2026-12-07

### Features

- accept declared hosts when inferring a repository
- build host addresses on the forge model

### Bug Fixes

- end generated upper bounds on the lowest prerelease

### Dependency Updates

- **lib-forge:** add a client of the run-state service
- **lib-forge:** add host contracts and a model of host addresses

## [0.11.0](https://github.com/AndrewRedican/hyperfrontend/compare/92d4d378897da6165a87f5ae6334a0e60e9bc229...10275f0f99c6dd64b9f56158790585b2b5627863) - 2026-11-21

### Features

- add a security commit type that releases a patch

## [0.10.3](https://github.com/AndrewRedican/hyperfrontend/compare/ec05257ef2e7854b22a608317abbeb8fd196f960...344550374035f097ad1bdbac4075c46c756e235d) - 2026-11-16

### Bug Fixes

- read semver ranges the way npm does
- bound caret and tilde comparators by the span they stand for

## [0.10.2](https://github.com/AndrewRedican/hyperfrontend/compare/b5eefe8d581c111792730f9d42dcbce5ce8c24e7...53c5568a9af0f5ee16b6188d3373feb7375ed249) - 2026-11-12

### Dependency Updates

- **lib-workspace:** typecheck on the engine's own typescript before the workspace's

## [0.10.1](https://github.com/AndrewRedican/hyperfrontend/compare/6cfa324760214038890a3a4212fed76a840fa38e...998de01185d0dd0a73bb3c4fff5ca8d33b06703e) - 2026-11-07

### Bug Fixes

- stage workspace-relative paths in the version commit

### Dependency Updates

- **lib-workspace:** add the build, test, typecheck, e2e and publish executors
- **lib-builder:** run the rollup worker on the main thread only
- **lib-project-scope:** recognise hf.json as a workspace marker

## [0.10.0](https://github.com/AndrewRedican/hyperfrontend/compare/26d9e6c609557d561dac4ad9179417adc7d3755f...e1fedeaec2e4a890fb7767750298f48de3434cbe) - 2026-11-05

### Features

- take dependency commits from a caller's resolver
- cap a bump from indirect commits alone at a patch

### Bug Fixes

- classify a dependency commit by hash, not by scope

### Dependency Updates

- **tool-package:** let the version batch inherit the commit window
- **tool-package:** release a library the graph rebuilds

## [0.9.4](https://github.com/AndrewRedican/hyperfrontend/compare/a531c8d91a1ae6e9cd706d44888afb5eb732c36b...9efd63cbe268b1103496863894a05adc572641e0) - 2026-11-05

### Bug Fixes

- quote npm view spawns for cmd.exe

## [0.9.3](https://github.com/AndrewRedican/hyperfrontend/compare/07570357d738e1194aee2d1387253432b0add3c8...9c973ebdccf4eb6fe9a4ed3e1dfaca4dda4d7dd3) - 2026-10-31

### Bug Fixes

- keep prerelease and build identifiers in range comparators

## [0.9.2](https://github.com/AndrewRedican/hyperfrontend/compare/5a49a82851e6018aa9921fd9b0d94fb5d025220f...28ab8c85dd6b02b45c755c6ddbd19adc54645fe8) - 2026-10-14

### Bug Fixes

- resolve an absolute worktree git dir instead of nesting it under cwd

## [0.9.1](https://github.com/AndrewRedican/hyperfrontend/compare/41325ecf9b3f15f597cddadd5fbe6ab68f59eab7...9cb8baf39ab84f10d5585969ad5afb8bd299def0) - 2026-10-04

### Bug Fixes

- handle crlf commit messages and command output
- spawn npm through a shell on windows
- find tree changelogs from native windows paths
- pick the default scope from native windows paths
- resolve project roots and commit paths on windows

## [0.9.0](https://github.com/AndrewRedican/hyperfrontend/compare/a638efc58ce78e9a84dd21992e7f5c675bd5e7f6...adf0a4f77dece2be855e7ab88185a4fe84e7b16b) - 2026-09-14

### Features

- list every commit type in a forced release's changelog

## [0.8.0](https://github.com/AndrewRedican/hyperfrontend/compare/106ce4517092cdfa9f222b73d938d272c333d69b...9f04133dbc8059c2238bd36f0662fd734619bf75) - 2026-09-04

### Features

- add a content-only changelog entry comparison

### Bug Fixes

- carry an item's scope on the item, not in its text

## [0.7.0](https://github.com/AndrewRedican/hyperfrontend/compare/b22d3335975d9dc7f70253c08bb39fc0a4b47b16...1ff11b9e4b286fb474ecd85fa96b567e7edb2b74) - 2026-08-31

### Features

- announce a stable promotion in the changelog

### Bug Fixes

- flush pending changes before the commit step
- bound the analysed commit range with a warning
- refuse a release that moves the version backwards
- refuse to release when the registry cannot answer
- realign a derived bump onto the published version
- force a release from the published version
- stop calling a repeat release an initial release
- read the full commit range since the last release

## [0.6.3](https://github.com/AndrewRedican/hyperfrontend/compare/74110dd15151bfc8360ef4edcdb1086cb003c909...514941cca7b348b15dbc663174874f6237fc4f06) - 2026-08-20

### Bug Fixes

- skip references the description already carries
- stop duplicating the breaking marker in item text
- lift breaking markers off changelog item text

## [0.6.2](https://github.com/AndrewRedican/hyperfrontend/compare/5f116abb8ba6355dfb283fa03b7481e5eb029480...47a37497608ac765af3efb30f0b5e01950bae425) - 2026-07-05

### Bug Fixes

- anchor staged paths to the repo root for scope discovery

## [0.6.1](https://github.com/AndrewRedican/hyperfrontend/compare/926d40cab470e589fc30a1ef3a61ca764ff047bd...466c0388c4cd516b9c704214140b4df1004098e6) - 2026-06-23

### Other

- **@hyperfrontend/workspace:** remove lib-builder and tool-package as implicit dependencies for all lib projects

## [0.6.0](https://github.com/AndrewRedican/hyperfrontend/compare/587d0dc108d5bb7f48c44a5a0065e349c774e4cf...b5f254d41cb9549c783146db48eff78ed39e5bf5) - 2026-04-25

### Features

- replace polynomial regex in parseReferences
- add cz/cl bin entries with config-driven authoring and validation
- add commits/author session runner with config loader and step preset
- add commits/format pure preview formatter with draft model
- add commits/validate pure rule engine with conventional preset

### Bug Fixes

- commit preview and live subject countdown

## [0.5.4](https://github.com/AndrewRedican/hyperfrontend/compare/a0ce00788db9fe1c2b1acf06dd59b2622cb1ed3f...94b2ccd5f3cd20a7f3c7a503899c6746eaded17e) - 2026-04-20

### Bug Fixes

- make first-release idempotent on re-run

## [0.5.3](https://github.com/AndrewRedican/hyperfrontend/compare/d96fee4d4d3a70178c8a01e5f2e2ae675fa23f37...8a05c80832de91cd61f8af064b417870ea1e3b01) - 2026-04-13

### Bug Fixes

- add missing re-export in main entrypoint

## [0.5.2](https://github.com/AndrewRedican/hyperfrontend/compare/bf1304e36ce20eb196dae60d2b311ab10461860e...61a93d778d6b84915c51120f315e81b3a16fd67c) - 2026-04-06

### Bug Fixes

- **@hyperfrontend/workspace:** define local custom eslint rules plugin globally on config files

## [0.5.1](https://github.com/AndrewRedican/hyperfrontend/compare/f1adb23d9138f218c27c152ac18b9ec3ec554c72...dbc22a50298c81c8558a214abc3d5256db3d40fd) - 2026-03-30

### Bug Fixes

- add end-of-options separator to prevent git argument injection

## [0.5.0](https://github.com/AndrewRedican/hyperfrontend/compare/74ee35afe04d203271bf25992247df1d817c7fc2...3d23dade0efa7172d5311a8676cfe0d52dbe749d) - 2026-03-26

### Features

- support various files changed detection strategies
- support unstable git state detection
- add support to discard git changes

## [0.4.0](https://github.com/AndrewRedican/hyperfrontend/compare/b8e66fb435b8c25cabc5360d735852bffc721916...9380caeb9549901e3803bd6836dfe21a49ff32d8) - 2026-03-22

### Features

- add backup changelog options and use is file for type safe validation
- add vfs-aware discovery for multi-phase flow support
- add rollback on failure option for clean failure recovery
- add diff preview before committing changes
- add list changes observability to flow execution

### Bug Fixes

- prevent command injection in git remote operations
- remove useless initial assigment in parse version from heading
- remove useless initial assignment in fetch-registry

## [0.3.0](https://github.com/AndrewRedican/hyperfrontend/compare/31943a4b39484dba86b358e4f361abe76edc4fe1...5d7250d27d1ae16bd36a1e20d91beac21a41600e) - 2026-03-21

### Features

- add commit type to section config option
- add changelog file name config option
- export key configuration constants
- make project prefixes configurable
- add max commit fallback config option

### Bug Fixes

- **eslint-rules:** validate github urls via url parsing

## [0.2.0](https://github.com/AndrewRedican/hyperfrontend/compare/a9185d9b783d7d8d51cc4ad91eb3178eba3e3930...bdcdfe00e5c9680e7a1eb925ef69997601d0f393) - 2026-03-20

### Features

- support commit existence verification
- track commits to project dependencies
- support of indirect infra changes tht may be consider for semantic versioning
- add core commit classification engine
- git client now supports get remote url
- support remote repository url comparison
- support remote repository url parsing
- support repository models
- support jscutlery/semver style changelog entries

### Bug Fixes

- idempotently update pre-existing unpublished change log entry
- update calculate bump process to account for unpublished versions

## 0.1.0 - 2026-03-16

### Features

- support commit amend no edit
- support force bump with release as config
- implement project versioning

### Bug Fixes

- remove unused %h format causing git log field misalignment
- **@hyperfrontend/workspace:** prevent changelog corruption in pr ci
