# Changelog

All notable changes to this project will be documented in this file.

## [0.6.0](https://github.com/AndrewRedican/hyperfrontend/compare/a96ed18f21cce5d110ba03d41a1ff6a0821dc62d...f7a86a23a6540d775bed017eaaab42a7cad2edff) - 2026-12-30

### Features

- add four prose rules for markdown documents
- require jsdoc on exported variables through a context

### Bug Fixes

- pass a jsdoc description that holds no word

## [0.5.0](https://github.com/AndrewRedican/hyperfrontend/compare/47ed6807d2c979c2aef0a873419b6d9a3ce12baf...43aba60ed62340048b50b1ad27e3e9344236c49a) - 2026-12-27

### Features

- add the require-pure-annotation rule

### Bug Fixes

- let bundlers drop module sets and maps never read

### Dependency Updates

- **lib-builder:** let bundlers drop the help text never read
- **lib-immutable-api-utils:** let bundlers drop namespaces never read

## [0.4.2](https://github.com/AndrewRedican/hyperfrontend/compare/718263b7ff587a4b250b641884a379de0893874f...b38a6c72356aac4a9eeb334419f2c2628176b732) - 2026-12-25

### Dependency Updates

- **lib-builder:** let bundlers drop module constants never read
- **lib-builder:** keep the pre-pass worker out of the dependencies entry

## [0.4.1](https://github.com/AndrewRedican/hyperfrontend/compare/21da40f96e9417c902e8baa3fdf200be2e9c7c35...44925b1890bee8315888290454e5875fa4ce98e3) - 2026-12-21

### Bug Fixes

- mark tables, globals and rule sets pure

### Dependency Updates

- **lib-builder:** remove the output of a failed build
- **lib-builder:** minify on the rollup worker's own thread
- **lib-json-utils:** mark the escape table pure
- **lib-immutable-api-utils:** let unused built-in captures shake out

## [0.4.0](https://github.com/AndrewRedican/hyperfrontend/compare/2265c166bf6507fd0a1fa72e0331d80cb91b2b24...8d749ae67ef0b05bc4c95fc6936207f993cf0c18) - 2026-12-12

### Breaking Changes

- **BREAKING** require node 24.24 or later
- **BREAKING** **lib-builder:** require node 22.24 or later
- **BREAKING** **lib-versioning:** require node 22.24 or later

### Features

- **BREAKING** require node 24.24 or later
- export parseMarkdown from the helpers entry

### Dependency Updates

- **BREAKING** **lib-builder:** require node 22.24 or later
- **BREAKING** **lib-versioning:** require node 22.24 or later

## [0.3.5](https://github.com/AndrewRedican/hyperfrontend/compare/92d4d378897da6165a87f5ae6334a0e60e9bc229...5b8d8ebab3942cc18d81a3f82fb4d722821425f2) - 2026-12-07

### Dependency Updates

- **lib-versioning:** end generated upper bounds on the lowest prerelease
- **lib-versioning:** build host addresses on the forge model

## [0.3.4](https://github.com/AndrewRedican/hyperfrontend/compare/ec05257ef2e7854b22a608317abbeb8fd196f960...344550374035f097ad1bdbac4075c46c756e235d) - 2026-11-16

### Dependency Updates

- **lib-versioning:** read semver ranges the way npm does
- **lib-versioning:** bound caret and tilde comparators by the span they stand for

## [0.3.3](https://github.com/AndrewRedican/hyperfrontend/compare/b5eefe8d581c111792730f9d42dcbce5ce8c24e7...53c5568a9af0f5ee16b6188d3373feb7375ed249) - 2026-11-12

### Dependency Updates

- **lib-workspace:** typecheck on the engine's own typescript before the workspace's

## [0.3.2](https://github.com/AndrewRedican/hyperfrontend/compare/6cfa324760214038890a3a4212fed76a840fa38e...998de01185d0dd0a73bb3c4fff5ca8d33b06703e) - 2026-11-07

### Dependency Updates

- **lib-workspace:** add the build, test, typecheck, e2e and publish executors
- **lib-builder:** run the rollup worker on the main thread only

## [0.3.1](https://github.com/AndrewRedican/hyperfrontend/compare/26d9e6c609557d561dac4ad9179417adc7d3755f...e1fedeaec2e4a890fb7767750298f48de3434cbe) - 2026-11-05

### Dependency Updates

- **tool-package:** let the version batch inherit the commit window
- **tool-package:** release a library the graph rebuilds

## [0.3.0](https://github.com/AndrewRedican/hyperfrontend/compare/53020db1cc2866f0363c72c738ac1dcb671bfaf2...9efd63cbe268b1103496863894a05adc572641e0) - 2026-11-05

### Features

- report regex repetitions that take quadratic time in no-unsafe-regex

### Bug Fixes

- rewrite its quadratic regexes as linear ones
- read lookbehinds as groups in the no-unsafe-regex nesting check

## [0.2.0](https://github.com/AndrewRedican/hyperfrontend/compare/1bc7b10e43d8018c0d69858963d444b61d779288...1f922d33dad2e3cf7f8c525c5d99a69ac2508094) - 2026-11-01

### Breaking Changes

- **BREAKING** fail an invalid rule case whose fix the spec does not declare

### Features

- **BREAKING** fail an invalid rule case whose fix the spec does not declare

## [0.1.1](https://github.com/AndrewRedican/hyperfrontend/compare/0fddb51472b558e4512b21a3a2e59747730085ff...54c7921f6dc19e82f4f149d95566e42fb4aca5f8) - 2026-10-28

### Bug Fixes

- keep the cause of a file's failure and print its stack
- push unresolved references and segments in a loop

### Performance

- key duplicate case labels by their tokens

## 0.1.0 - 2026-10-23

### Features

- extract the workspace linter as @hyperfrontend/linter
