# Changelog

All notable changes to this project will be documented in this file.

## [1.1.9](https://github.com/AndrewRedican/hyperfrontend/compare/47ed6807d2c979c2aef0a873419b6d9a3ce12baf...43aba60ed62340048b50b1ad27e3e9344236c49a) - 2026-12-27

### Dependency Updates

- **lib-builder:** let bundlers drop the help text never read
- **lib-immutable-api-utils:** let bundlers drop namespaces never read

## [1.1.8](https://github.com/AndrewRedican/hyperfrontend/compare/718263b7ff587a4b250b641884a379de0893874f...b38a6c72356aac4a9eeb334419f2c2628176b732) - 2026-12-25

### Dependency Updates

- **lib-builder:** let bundlers drop module constants never read
- **lib-builder:** keep the pre-pass worker out of the dependencies entry

## [1.1.7](https://github.com/AndrewRedican/hyperfrontend/compare/21da40f96e9417c902e8baa3fdf200be2e9c7c35...44925b1890bee8315888290454e5875fa4ce98e3) - 2026-12-21

### Bug Fixes

- mark the escape table pure

### Dependency Updates

- **lib-builder:** remove the output of a failed build
- **lib-builder:** minify on the rollup worker's own thread
- **lib-immutable-api-utils:** let unused built-in captures shake out

## [1.1.6](https://github.com/AndrewRedican/hyperfrontend/compare/ec05257ef2e7854b22a608317abbeb8fd196f960...8d749ae67ef0b05bc4c95fc6936207f993cf0c18) - 2026-12-12

### Breaking Changes

- **BREAKING** **lib-builder:** require node 22.24 or later

### Dependency Updates

- **BREAKING** **lib-builder:** require node 22.24 or later

## [1.1.5](https://github.com/AndrewRedican/hyperfrontend/compare/b5eefe8d581c111792730f9d42dcbce5ce8c24e7...53c5568a9af0f5ee16b6188d3373feb7375ed249) - 2026-11-12

### Dependency Updates

- **lib-workspace:** typecheck on the engine's own typescript before the workspace's

## [1.1.4](https://github.com/AndrewRedican/hyperfrontend/compare/6cfa324760214038890a3a4212fed76a840fa38e...998de01185d0dd0a73bb3c4fff5ca8d33b06703e) - 2026-11-07

### Dependency Updates

- **lib-workspace:** add the build, test, typecheck, e2e and publish executors
- **lib-builder:** run the rollup worker on the main thread only

## [1.1.3](https://github.com/AndrewRedican/hyperfrontend/compare/26d9e6c609557d561dac4ad9179417adc7d3755f...e1fedeaec2e4a890fb7767750298f48de3434cbe) - 2026-11-05

### Dependency Updates

- **tool-package:** let the version batch inherit the commit window
- **tool-package:** release a library the graph rebuilds

## [1.1.2](https://github.com/AndrewRedican/hyperfrontend/compare/1bc7b10e43d8018c0d69858963d444b61d779288...9efd63cbe268b1103496863894a05adc572641e0) - 2026-11-05

### Bug Fixes

- keep the nested-quantifier probes linear on repeated parentheses

## [1.1.1](https://github.com/AndrewRedican/hyperfrontend/compare/48c68a5121e56df2ff34e82df2c97002142a8538...54c7921f6dc19e82f4f149d95566e42fb4aca5f8) - 2026-10-28

### Bug Fixes

- rethrow what is not the parser's own failure

## [1.1.0](https://github.com/AndrewRedican/hyperfrontend/compare/41325ecf9b3f15f597cddadd5fbe6ab68f59eab7...7a5eed4290fa24dc4a4942c8199fae010dd93aaf) - 2026-10-22

### Features

- add a json parser that keeps node positions

## [1.0.1](https://github.com/AndrewRedican/hyperfrontend/compare/106ce4517092cdfa9f222b73d938d272c333d69b...adf0a4f77dece2be855e7ab88185a4fe84e7b16b) - 2026-09-14

### Bug Fixes

- keep the pattern guards and position inside anyof, oneof and not branches
- report a $ref cycle that consumes no data instead of overflowing the stack
- generate schemas the json form of the sample satisfies
- count string length by code point for minlength and maxlength
- accept email domains with more than two labels

## [1.0.0](https://github.com/AndrewRedican/hyperfrontend/compare/5f116abb8ba6355dfb283fa03b7481e5eb029480...9d50853d0e7cef4adf799cc76911873cf4ba0113) - 2026-08-31

### Features

- Marked stable. No API changes since 0.1.1.

## [0.1.1](https://github.com/AndrewRedican/hyperfrontend/compare/c8db08be8b183addd26caf81fdd17fb3693f296f...466c0388c4cd516b9c704214140b4df1004098e6) - 2026-06-23

### Other

- **@hyperfrontend/workspace:** remove lib-builder and tool-package as implicit dependencies for all lib projects

## [0.1.0](https://github.com/AndrewRedican/hyperfrontend/compare/lib-json-utils@0.0.3...lib-json-utils@0.1.0) - 2026-03-08

### Features

- **lib-json-utils:** regex pattern safety ([b899865](https://github.com/AndrewRedican/hyperfrontend/commit/b8998657f2fa516eee43cea9272dabb92f91955b))

### Bug Fixes

- **lib-json-utils:** correct package exports ([9e67a4b](https://github.com/AndrewRedican/hyperfrontend/commit/9e67a4b3fb0bfbfb8e7c460761c9f0795672def8))

## [0.0.3](https://github.com/AndrewRedican/hyperfrontend/compare/lib-json-utils@0.0.2...lib-json-utils@0.0.3) - 2026-03-02

### Bug Fixes

- **lib-json-utils:** correct package exports ([9e67a4b](https://github.com/AndrewRedican/hyperfrontend/commit/9e67a4b3fb0bfbfb8e7c460761c9f0795672def8))

## [0.0.2](https://github.com/AndrewRedican/hyperfrontend/compare/lib-json-utils@0.0.1...lib-json-utils@0.0.2) - 2026-02-26


## 0.0.1 - 2026-02-22

### Performance Improvements

- **lib-json-utils:** fix regex with performance caveats ([28b21f2](https://github.com/AndrewRedican/hyperfrontend/commit/28b21f29cf35b6c511a44b5639bbfa08e390667d))
