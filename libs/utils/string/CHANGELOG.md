# Changelog

All notable changes to this project will be documented in this file.

## [2.0.0](https://github.com/AndrewRedican/hyperfrontend/compare/a96ed18f21cce5d110ba03d41a1ff6a0821dc62d...bdb3cd7ef738bbf8409fc435b239870d671765b9) - 2026-12-31

### Breaking Changes

- **BREAKING** throw a syntax error on malformed base64 on every platform

### Bug Fixes

- **BREAKING** throw a syntax error on malformed base64 on every platform

## [1.0.9](https://github.com/AndrewRedican/hyperfrontend/compare/47ed6807d2c979c2aef0a873419b6d9a3ce12baf...43aba60ed62340048b50b1ad27e3e9344236c49a) - 2026-12-27

### Dependency Updates

- **lib-builder:** let bundlers drop the help text never read
- **lib-immutable-api-utils:** let bundlers drop namespaces never read

## [1.0.8](https://github.com/AndrewRedican/hyperfrontend/compare/718263b7ff587a4b250b641884a379de0893874f...b38a6c72356aac4a9eeb334419f2c2628176b732) - 2026-12-25

### Dependency Updates

- **lib-builder:** let bundlers drop module constants never read
- **lib-builder:** keep the pre-pass worker out of the dependencies entry

## [1.0.7](https://github.com/AndrewRedican/hyperfrontend/compare/21da40f96e9417c902e8baa3fdf200be2e9c7c35...44925b1890bee8315888290454e5875fa4ce98e3) - 2026-12-21

### Dependency Updates

- **lib-builder:** remove the output of a failed build
- **lib-builder:** minify on the rollup worker's own thread
- **lib-immutable-api-utils:** let unused built-in captures shake out

## [1.0.6](https://github.com/AndrewRedican/hyperfrontend/compare/ec05257ef2e7854b22a608317abbeb8fd196f960...8d749ae67ef0b05bc4c95fc6936207f993cf0c18) - 2026-12-12

### Breaking Changes

- **BREAKING** **lib-builder:** require node 22.24 or later

### Dependency Updates

- **BREAKING** **lib-builder:** require node 22.24 or later

## [1.0.5](https://github.com/AndrewRedican/hyperfrontend/compare/b5eefe8d581c111792730f9d42dcbce5ce8c24e7...53c5568a9af0f5ee16b6188d3373feb7375ed249) - 2026-11-12

### Dependency Updates

- **lib-workspace:** typecheck on the engine's own typescript before the workspace's

## [1.0.4](https://github.com/AndrewRedican/hyperfrontend/compare/6cfa324760214038890a3a4212fed76a840fa38e...998de01185d0dd0a73bb3c4fff5ca8d33b06703e) - 2026-11-07

### Dependency Updates

- **lib-workspace:** add the build, test, typecheck, e2e and publish executors
- **lib-builder:** run the rollup worker on the main thread only

## [1.0.3](https://github.com/AndrewRedican/hyperfrontend/compare/53020db1cc2866f0363c72c738ac1dcb671bfaf2...e1fedeaec2e4a890fb7767750298f48de3434cbe) - 2026-11-05

### Dependency Updates

- **tool-package:** let the version batch inherit the commit window
- **tool-package:** release a library the graph rebuilds
- **tool-package:** declare operating systems in make-publishable output
- **tool-package:** quote the e2e and publish executors' npm spawns for cmd.exe

## [1.0.2](https://github.com/AndrewRedican/hyperfrontend/compare/41325ecf9b3f15f597cddadd5fbe6ab68f59eab7...1f922d33dad2e3cf7f8c525c5d99a69ac2508094) - 2026-11-01

### Bug Fixes

- accept any ArrayBufferLike in arrayBufferToUtf8String
- return an ArrayBuffer-backed array from utf8StringToUint8Array

## [1.0.1](https://github.com/AndrewRedican/hyperfrontend/compare/106ce4517092cdfa9f222b73d938d272c333d69b...adf0a4f77dece2be855e7ab88185a4fe84e7b16b) - 2026-09-14

### Bug Fixes

- copy decoded base64 bytes out of the shared buffer pool on node

## [1.0.0](https://github.com/AndrewRedican/hyperfrontend/compare/74110dd15151bfc8360ef4edcdb1086cb003c909...1c140227502e3657fc0a06b7eef34490cdc8b0f0) - 2026-08-31

### Features

- Marked stable. No API changes since 0.1.2.

## [0.1.2](https://github.com/AndrewRedican/hyperfrontend/compare/5f116abb8ba6355dfb283fa03b7481e5eb029480...47a37497608ac765af3efb30f0b5e01950bae425) - 2026-07-05

### Bug Fixes

- drop import-time fixture side effects from the prod graph

## [0.1.1](https://github.com/AndrewRedican/hyperfrontend/compare/a0ce00788db9fe1c2b1acf06dd59b2622cb1ed3f...466c0388c4cd516b9c704214140b4df1004098e6) - 2026-06-23

### Other

- **@hyperfrontend/workspace:** remove lib-builder and tool-package as implicit dependencies for all lib projects

## [0.1.0](https://github.com/AndrewRedican/hyperfrontend/compare/c8db08be8b183addd26caf81fdd17fb3693f296f...8a05c80832de91cd61f8af064b417870ea1e3b01) - 2026-04-13

### Features

- **eslint-rules:** add lib-pkg-main-reexports

## [0.0.4](https://github.com/AndrewRedican/hyperfrontend/compare/lib-string-utils@0.0.3...lib-string-utils@0.0.4) - 2026-03-08


## [0.0.3](https://github.com/AndrewRedican/hyperfrontend/compare/lib-string-utils@0.0.2...lib-string-utils@0.0.3) - 2026-03-02

### Bug Fixes

- **lib-string-utils:** correct package exports ([22b3a61](https://github.com/AndrewRedican/hyperfrontend/commit/22b3a6194e41faa38684aff3d8a9617420f08ed8))

## [0.0.2](https://github.com/AndrewRedican/hyperfrontend/compare/lib-string-utils@0.0.1...lib-string-utils@0.0.2) - 2026-02-26

### Bug Fixes

- **lib-string-utils:** define correct secondary entrypoints ([b71a865](https://github.com/AndrewRedican/hyperfrontend/commit/b71a8655947af996fc5ef926e397243eff379a6e))

## 0.0.1 - 2026-02-15

