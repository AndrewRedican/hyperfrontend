# Changelog

All notable changes to this project will be documented in this file.

## [0.15.2](https://github.com/AndrewRedican/hyperfrontend/compare/5abc1fde707cffae64332c04d7e5feb56078d04c...93904c5e5e5a5739e47383fa318aa98ee0ddd358) - 2026-12-31

### Bug Fixes

- write a new project's description to package.json alone

## [0.15.1](https://github.com/AndrewRedican/hyperfrontend/compare/b116187d1eaa8d44674db1a8b25586ba2dc173a1...bdb3cd7ef738bbf8409fc435b239870d671765b9) - 2026-12-31

### Bug Fixes

- export a renamed local only under its new name

## [0.15.0](https://github.com/AndrewRedican/hyperfrontend/compare/bf0fd35e7e0e1f8592c3b837405296dd1d74c3a9...f7a86a23a6540d775bed017eaaab42a7cad2edff) - 2026-12-30

### Breaking Changes

- **BREAKING** **lib-versioning:** read paths as literal pathspecs of any name

### Features

- lint option schemas against their options types

### Bug Fixes

- read a string list option as comma-separated text
- read the root manifest's repository in version-check

### Dependency Updates

- **lib-linter:** add four prose rules for markdown documents
- **lib-linter:** pass a jsdoc description that holds no word
- **lib-forge:** shorten the reason forge gives for having no releases
- **BREAKING** **lib-versioning:** read paths as literal pathspecs of any name
- **lib-versioning:** pass commit and tag messages to git as written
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
- **lib-linter:** require jsdoc on exported variables through a context

## [0.14.0](https://github.com/AndrewRedican/hyperfrontend/compare/6d58b011de3fa2b511841cf46e9bcf528c07c009...3a39bfdb321f943a56c5d737af5f0e6ed9395d58) - 2026-12-29

### Features

- explain a failed publish of a name npm never saw

### Dependency Updates

- **lib-versioning:** read a name holding only npm's placeholder as new

## [0.13.8](https://github.com/AndrewRedican/hyperfrontend/compare/a96ed18f21cce5d110ba03d41a1ff6a0821dc62d...02c9bec88c5307a75f9ce262f907c23e538250f3) - 2026-12-27

### Bug Fixes

- repin an e2e project's lock with its manifest
- install the e2e tarball without saving

## [0.13.7](https://github.com/AndrewRedican/hyperfrontend/compare/8b768b48b4c02e86415772bb3bdd4a8c279b15ab...43aba60ed62340048b50b1ad27e3e9344236c49a) - 2026-12-27

### Bug Fixes

- wait out a lock its holder is still removing
- let bundlers drop the command table never read

### Dependency Updates

- **lib-linter:** let bundlers drop module sets and maps never read
- **lib-builder:** let bundlers drop the help text never read
- **lib-versioning:** let bundlers drop the log format never read
- **lib-data-utils:** let bundlers drop the depth traversal never read
- **lib-immutable-api-utils:** let bundlers drop namespaces never read
- **lib-linter:** add the require-pure-annotation rule

## [0.13.6](https://github.com/AndrewRedican/hyperfrontend/compare/79005e764c2c3a56a05182a390f8d9bcaefaf6d3...eed5f9315702e4867f9c8b9d4e794fedb8eb08c9) - 2026-12-26

### Dependency Updates

- **lib-forge:** refuse a tag that holds half a surrogate pair

## [0.13.5](https://github.com/AndrewRedican/hyperfrontend/compare/733fcdf362c4d9a5292a7c41da429902f26d0536...4f391f57757c7c7deff7b0314a22e00aa8a81669) - 2026-12-26

### Dependency Updates

- **lib-forge:** publish releases on GitLab
- **lib-forge:** publish releases on Forgejo

## [0.13.4](https://github.com/AndrewRedican/hyperfrontend/compare/47ed6807d2c979c2aef0a873419b6d9a3ce12baf...160ce8fc14ecd792d74a67b9276202ee0c26f5fa) - 2026-12-25

### Bug Fixes

- let bundlers drop module constants never read

## [0.13.3](https://github.com/AndrewRedican/hyperfrontend/compare/f325ad8d070c4cf3327f72e89cb9036e3ad49b21...b38a6c72356aac4a9eeb334419f2c2628176b732) - 2026-12-25

### Dependency Updates

- **lib-builder:** let bundlers drop module constants never read
- **lib-builder:** keep the pre-pass worker out of the dependencies entry

## [0.13.2](https://github.com/AndrewRedican/hyperfrontend/compare/05a2e53f30784dc39a6f8071d70fb046bbb67a93...8e646125b30baba837731889a210d91c52f7421b) - 2026-12-24

### Bug Fixes

- refuse hf push of another branch before push steps
- end a failure excerpt at either coverage table

### Dependency Updates

- **lib-testing:** render the coverage table as Markdown
- **lib-forge:** find a GHE.com account's API under its api. name
- **lib-forge:** add a GitHub releases adapter with streamed uploads
- **lib-forge:** export the repository address type from the root

## [0.13.1](https://github.com/AndrewRedican/hyperfrontend/compare/21684180f17fd662b995d28b415f0427b1a7ef97...4125d237787ced28ced477b4facbdcf881df975d) - 2026-12-24

### Bug Fixes

- bind a generated service to every interface
- keep the engine's .hf directory out of git
- give a new workspace a .prettierrc in its style
- measure the entry of a generated library
- refuse a push the working tree does not hold
- keep earlier staging out of the version commit

### Dependency Updates

- **lib-versioning:** let bundlers drop unused presets and matchers
- **lib-versioning:** let a release commit take only the files it wrote
- **lib-versioning:** set aside staged changes, scope the staged check
- **lib-forge:** let bundlers drop host schemes and tables never read

## [0.13.0](https://github.com/AndrewRedican/hyperfrontend/compare/718263b7ff587a4b250b641884a379de0893874f...d7825314b45fc2e0fe2c4e6e8680eadda757aa8f) - 2026-12-22

### Features

- judge the root lock and manifest by content

## [0.12.1](https://github.com/AndrewRedican/hyperfrontend/compare/6003003bbc8425811991704c894d3c2e60f6579e...44925b1890bee8315888290454e5875fa4ce98e3) - 2026-12-21

### Bug Fixes

- bound each spec file of a generated e2e project
- show the publish preview at the default level
- check task options before any task starts
- record nothing when a bump keeps the version

### Dependency Updates

- **lib-forge:** name a job's host and repository, read deliveries
- **lib-versioning:** skip an empty release commit on a released branch
- **lib-versioning:** pin npm view's log level so a silent npm reads E404
- **lib-builder:** remove the output of a failed build
- **lib-builder:** minify on the rollup worker's own thread
- **lib-testing:** let unused matchers and blocks shake out
- **lib-project-scope:** mark scoped loggers and caches pure
- **lib-linter:** mark tables, globals and rule sets pure
- **lib-questions:** mark the prompt constant objects pure
- **lib-json-utils:** mark the escape table pure
- **lib-logging:** mark the default logger pure
- **lib-immutable-api-utils:** let unused built-in captures shake out

## [0.12.0](https://github.com/AndrewRedican/hyperfrontend/compare/1a04a4f96068dbc7f94944e657a64f19237e066b...dca9ebfbd36fd059a8eab44e1ad64f9a0b603c9e) - 2026-12-20

### Breaking Changes

- **BREAKING** **lib-forge:** make the note marker neutral and settable

### Features

- open change requests on push and add hf watch

### Dependency Updates

- **lib-forge:** read the CI job on GitHub, GitLab and Forgejo
- **lib-forge:** verify a webhook from GitHub, GitLab, Forgejo or Forge
- **lib-forge:** add queued runs and near-limit entries to run contract
- **BREAKING** **lib-forge:** make the note marker neutral and settable

## [0.11.0](https://github.com/AndrewRedican/hyperfrontend/compare/6b0c5777bc4345f88e06dd3acd14c90b9ffe52d3...bc2c1ad2a66d5e6a718844388bc2e870e7b7ece6) - 2026-12-16

### Features

- end an e2e spec file that outlives its limit

### Dependency Updates

- **lib-testing:** name what passed close to its time limit

## [0.10.1](https://github.com/AndrewRedican/hyperfrontend/compare/21da40f96e9417c902e8baa3fdf200be2e9c7c35...4afc525d6c054967e46f6e5025405ffc3f3bde94) - 2026-12-13

### Dependency Updates

- **lib-testing:** give a test its file's time limit when it sets none

## [0.10.0](https://github.com/AndrewRedican/hyperfrontend/compare/2265c166bf6507fd0a1fa72e0331d80cb91b2b24...8d749ae67ef0b05bc4c95fc6936207f993cf0c18) - 2026-12-12

### Breaking Changes

- **BREAKING** require node 24.24 or later
- **BREAKING** **lib-linter:** require node 24.24 or later
- **BREAKING** **lib-testing:** require node 22.24 or later
- **BREAKING** **lib-builder:** require node 22.24 or later
- **BREAKING** **lib-versioning:** require node 22.24 or later
- **BREAKING** **lib-forge:** require node 22.24 or later
- **BREAKING** **lib-questions:** require node 22.24 or later
- **BREAKING** **lib-project-scope:** require node 22.24 or later

### Features

- default a package without engines to node 22.24
- **BREAKING** require node 24.24 or later

### Dependency Updates

- **BREAKING** **lib-linter:** require node 24.24 or later
- **BREAKING** **lib-testing:** require node 22.24 or later
- **BREAKING** **lib-builder:** require node 22.24 or later
- **BREAKING** **lib-versioning:** require node 22.24 or later
- **BREAKING** **lib-forge:** require node 22.24 or later
- **BREAKING** **lib-questions:** require node 22.24 or later
- **BREAKING** **lib-project-scope:** require node 22.24 or later
- **lib-testing:** end a spec file that outlives its fileTimeout and say what held it
- **lib-forge:** add the forge service with its registry, sign-in, tokens and git transport
- **lib-forge:** add the forge entry with the push event and the capabilities forge lacks
- **lib-linter:** export parseMarkdown from the helpers entry

## [0.9.0](https://github.com/AndrewRedican/hyperfrontend/compare/1de61db98e4fb143d671656221295fc1a281fde0...5b8d8ebab3942cc18d81a3f82fb4d722821425f2) - 2026-12-07

### Features

- name the settings file a service build seals
- accept declared hosts in the version check
- accept forgejo and forge in the version check
- load packages a clone overrides from sibling sources
- add a schedule option to the service generator

### Bug Fixes

- drop the jsdom peer and name its install line

### Dependency Updates

- **lib-versioning:** end generated upper bounds on the lowest prerelease
- **lib-versioning:** accept declared hosts when inferring a repository
- **lib-forge:** add a client of the run-state service
- **lib-versioning:** build host addresses on the forge model
- **lib-forge:** add host contracts and a model of host addresses

## [0.8.1](https://github.com/AndrewRedican/hyperfrontend/compare/4f4aeef15d17c8ea66551abbd46c443ce28bf255...f188790197958a895d2eb3ca80aed234de970f91) - 2026-12-06

### Bug Fixes

- pack an e2e tarball outside the built package

## [0.8.0](https://github.com/AndrewRedican/hyperfrontend/compare/7680be7fdccad89129d581f2fa7c9e2265de01dc...b6ace1795c714dd4c53ea9398837b701153853af) - 2026-11-23

### Features

- generate a service that builds and runs on the kernel
- add the service executor
- read a project's target as the runner resolves it

### Bug Fixes

- pass a terminate signal on to the commands a run started

## [0.7.1](https://github.com/AndrewRedican/hyperfrontend/compare/0ef83980279c5e4c2f7853543e9d363639ce7e5f...60672c613415304211bef6785da3e406cd23d079) - 2026-11-23

### Bug Fixes

- count a file renamed into an ignored path as deleted

## [0.7.0](https://github.com/AndrewRedican/hyperfrontend/compare/a92f716d9038eb02226ecae1e611c4f60df494d9...bf9080f73e8b9dcf9b13c90999ffe05eb16ad5fc) - 2026-11-22

### Features

- add the application and service generators
- accept the service project kind

### Bug Fixes

- read the changelog repository from the root manifest
- stop generators corrupting or overwriting projects
- tolerate a byte order mark and name malformed inputs
- accept -t for the target of graph affected
- answer --help on every command
- name no unrun tasks when a failed stage left none

## [0.6.0](https://github.com/AndrewRedican/hyperfrontend/compare/a4177536ceb498d803d2dd3039ee691ed342cdea...07659cde52fac26784a4a945672637887d7e63ff) - 2026-11-21

### Features

- resolve a package a project installs itself as npm

## [0.5.0](https://github.com/AndrewRedican/hyperfrontend/compare/58e496517df8dcfda15e670fd4d8e7efb2a19ace...10275f0f99c6dd64b9f56158790585b2b5627863) - 2026-11-21

### Features

- install git hooks with the hooks generator
- add hf push, which runs the push steps and then pushes
- run git hooks from a typed configuration
- judge the base tsconfig in affected runs and releases
- judge a changed tsconfig.base.json by its path aliases

### Dependency Updates

- **lib-versioning:** add a security commit type that releases a patch

## [0.4.0](https://github.com/AndrewRedican/hyperfrontend/compare/92d4d378897da6165a87f5ae6334a0e60e9bc229...804e8b420896c50c5ae5b1cd20dd675ce28e40c4) - 2026-11-20

### Features

- run tasks in stages behind a progress view

## [0.3.1](https://github.com/AndrewRedican/hyperfrontend/compare/ec05257ef2e7854b22a608317abbeb8fd196f960...344550374035f097ad1bdbac4075c46c756e235d) - 2026-11-16

### Bug Fixes

- leave the shared executor helpers out of the release selection

### Dependency Updates

- **lib-versioning:** read semver ranges the way npm does
- **lib-versioning:** bound caret and tilde comparators by the span they stand for

## [0.3.0](https://github.com/AndrewRedican/hyperfrontend/compare/90724553facc3f94b57e1d93ae0d0c872e5a5100...53c5568a9af0f5ee16b6188d3373feb7375ed249) - 2026-11-12

### Features

- leave named inputs out of a selection by name

### Bug Fixes

- leave the engine input out of the release selection instead of the tool edges
- follow a tool's value imports alone when it reaches a task
- read from a tool only the files a projects input names when one names its project
- start only the lint closure from a project's lint configuration

## [0.2.1](https://github.com/AndrewRedican/hyperfrontend/compare/c9764464e392d066128caacbaa07d3ca29a5f1cc...bde40bd09cdb30b8d5bb9f87ca451f274d65d1f2) - 2026-11-11

### Bug Fixes

- leave ignored packages out of the missing dependency sections report
- refuse a task leaving out the options its executor requires
- infer the lint target only where the linter finds a lint config
- explain the skipped task of a project with no edges instead of crashing

## [0.2.0](https://github.com/AndrewRedican/hyperfrontend/compare/bdd9c9c1a4f231b20b7c26d83c01824a620b88cb...1fd9c385acf8e1b3d849602586e602dda1533b4f) - 2026-11-10

### Features

- judge a changed hf.json per task by what the task resolves to
- leave a load marked hf-graph opaque out of the graph

### Bug Fixes

- give a package name two manifests carry to the project with a project.json
- find an executor's implementation under src as the runner does

## [0.1.1](https://github.com/AndrewRedican/hyperfrontend/compare/b5eefe8d581c111792730f9d42dcbce5ce8c24e7...26bc4bfd43c5b267e36406c600203c603df7c169) - 2026-11-09

### Bug Fixes

- refuse a manifest entry without its module key, naming the key
- verify the base of an affected run and fall back to main
- write the library manifest as an es module package
- settle the root manifest as an es module package with node types
- typecheck on the engine's own typescript before the workspace's

### Dependency Updates

- **lib-builder:** resolve tsc beside the builder before the workspace root

## 0.1.0 - 2026-11-07

### Features

- publish the projects rule family as the lint entry
- add the workspace, library, make-publishable, rename and move generators
- add the version, version-check and version-batch executors
- add the build, test, typecheck, e2e and publish executors
- add the workspace package with its graph, runner and hf
