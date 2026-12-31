# Changelog

All notable changes to this project will be documented in this file.

## [2.0.5](https://github.com/AndrewRedican/hyperfrontend/compare/b116187d1eaa8d44674db1a8b25586ba2dc173a1...8ca7ebf1d62e97e1cffac8d1ce6608a91f4da1e6) - 2026-12-31

### Breaking Changes

- **BREAKING** **lib-string-utils:** throw a syntax error on malformed base64 on every platform

### Bug Fixes

- accept and refuse the same inputs on every platform

### Dependency Updates

- **BREAKING** **lib-string-utils:** throw a syntax error on malformed base64 on every platform

## [2.0.4](https://github.com/AndrewRedican/hyperfrontend/compare/a96ed18f21cce5d110ba03d41a1ff6a0821dc62d...f7a86a23a6540d775bed017eaaab42a7cad2edff) - 2026-12-30

### Bug Fixes

- close a vault safely twice and refuse late calls

## [2.0.3](https://github.com/AndrewRedican/hyperfrontend/compare/47ed6807d2c979c2aef0a873419b6d9a3ce12baf...43aba60ed62340048b50b1ad27e3e9344236c49a) - 2026-12-27

### Bug Fixes

- let bundlers drop bound functions never read

### Dependency Updates

- **lib-builder:** let bundlers drop the help text never read
- **lib-data-utils:** let bundlers drop the depth traversal never read
- **lib-immutable-api-utils:** let bundlers drop namespaces never read

## [2.0.2](https://github.com/AndrewRedican/hyperfrontend/compare/718263b7ff587a4b250b641884a379de0893874f...b38a6c72356aac4a9eeb334419f2c2628176b732) - 2026-12-25

### Dependency Updates

- **lib-builder:** let bundlers drop module constants never read
- **lib-builder:** keep the pre-pass worker out of the dependencies entry

## [2.0.1](https://github.com/AndrewRedican/hyperfrontend/compare/21da40f96e9417c902e8baa3fdf200be2e9c7c35...44925b1890bee8315888290454e5875fa4ce98e3) - 2026-12-21

### Bug Fixes

- mark load-time configs and subtle pure

### Dependency Updates

- **lib-builder:** remove the output of a failed build
- **lib-builder:** minify on the rollup worker's own thread
- **lib-immutable-api-utils:** let unused built-in captures shake out

## [2.0.0](https://github.com/AndrewRedican/hyperfrontend/compare/1de61db98e4fb143d671656221295fc1a281fde0...8d749ae67ef0b05bc4c95fc6936207f993cf0c18) - 2026-12-12

### Breaking Changes

- **BREAKING** **lib-builder:** require node 22.24 or later
- **BREAKING** require node 22.24 or later

### Features

- **BREAKING** require node 22.24 or later

### Dependency Updates

- **BREAKING** **lib-builder:** require node 22.24 or later

## [1.1.7](https://github.com/AndrewRedican/hyperfrontend/compare/ca32edfc57223a23d14efecdc9170a9b584606f7...573c883bbc8b1c86580e5820eb8a9655745bef5b) - 2026-12-06

### Dependency Updates

- **lib-time-utils:** wait delays and intervals past the timer ceiling

## [1.1.6](https://github.com/AndrewRedican/hyperfrontend/compare/ec05257ef2e7854b22a608317abbeb8fd196f960...ea1ba0f7797a878aac32d75f63f7cd1bdcdf6bf6) - 2026-12-04

### Dependency Updates

- **lib-time-utils:** cut a sleep short with an abort signal

## [1.1.5](https://github.com/AndrewRedican/hyperfrontend/compare/b5eefe8d581c111792730f9d42dcbce5ce8c24e7...53c5568a9af0f5ee16b6188d3373feb7375ed249) - 2026-11-12

### Dependency Updates

- **lib-workspace:** typecheck on the engine's own typescript before the workspace's

## [1.1.4](https://github.com/AndrewRedican/hyperfrontend/compare/6cfa324760214038890a3a4212fed76a840fa38e...998de01185d0dd0a73bb3c4fff5ca8d33b06703e) - 2026-11-07

### Dependency Updates

- **lib-workspace:** add the build, test, typecheck, e2e and publish executors
- **lib-builder:** run the rollup worker on the main thread only

## [1.1.3](https://github.com/AndrewRedican/hyperfrontend/compare/53020db1cc2866f0363c72c738ac1dcb671bfaf2...e1fedeaec2e4a890fb7767750298f48de3434cbe) - 2026-11-05

### Dependency Updates

- **tool-package:** let the version batch inherit the commit window
- **tool-package:** release a library the graph rebuilds
- **tool-package:** declare operating systems in make-publishable output
- **tool-package:** quote the e2e and publish executors' npm spawns for cmd.exe

## [1.1.2](https://github.com/AndrewRedican/hyperfrontend/compare/5d6aaa1c9353303f77b6ac186afba9720b948d84...1f922d33dad2e3cf7f8c525c5d99a69ac2508094) - 2026-11-01

### Bug Fixes

- return an ArrayBuffer-backed array from getRandomValues

## [1.1.1](https://github.com/AndrewRedican/hyperfrontend/compare/e25d9f8086e811f1bef3e27faa26c5154b35956d...793105a4c3e18eaa043e6b7307f95ba143b9fdcf) - 2026-10-11

### Bug Fixes

- read the web crypto subtle global at first use

## [1.1.0](https://github.com/AndrewRedican/hyperfrontend/compare/106ce4517092cdfa9f222b73d938d272c333d69b...c2798e1479f78d5909adb098595846152a6f9350) - 2026-09-07

### Features

- add key agreement, key expansion, AEAD seal/open, and password stretching

## [1.0.0](https://github.com/AndrewRedican/hyperfrontend/compare/5f116abb8ba6355dfb283fa03b7481e5eb029480...39baf5cffc59f35cf9909f4061aeebe90b867ae1) - 2026-08-31

### Features

- Marked stable. No API changes since 0.2.1.

## [0.2.1](https://github.com/AndrewRedican/hyperfrontend/compare/a0ce00788db9fe1c2b1acf06dd59b2622cb1ed3f...466c0388c4cd516b9c704214140b4df1004098e6) - 2026-06-23

### Other

- **@hyperfrontend/workspace:** remove lib-builder and tool-package as implicit dependencies for all lib projects

## [0.2.0](https://github.com/AndrewRedican/hyperfrontend/compare/a9185d9b783d7d8d51cc4ad91eb3178eba3e3930...8a05c80832de91cd61f8af064b417870ea1e3b01) - 2026-04-13

### Features

- **eslint-rules:** add lib-pkg-main-reexports

## [0.1.0](https://github.com/AndrewRedican/hyperfrontend/compare/lib-cryptography@0.0.4...lib-cryptography@0.1.0) - 2026-03-16

### Other

- Version sync (no direct changes to this package)

## [0.0.4](https://github.com/AndrewRedican/hyperfrontend/compare/lib-cryptography@0.0.3...lib-cryptography@0.0.4) - 2026-03-08

### Bug Fixes

- **lib-cryptography:** correct package exports ([651fae9](https://github.com/AndrewRedican/hyperfrontend/commit/651fae94622e6300f6351216f3be342aaa9e4962))
- **lib-cryptography:** prevent runtime modification of security-sensitive objects ([4af1411](https://github.com/AndrewRedican/hyperfrontend/commit/4af14115c6128fc5939539282f49abf26723f9ac))

## [0.0.3](https://github.com/AndrewRedican/hyperfrontend/compare/lib-cryptography@0.0.2...lib-cryptography@0.0.3) - 2026-03-02

### Bug Fixes

- **lib-cryptography:** correct package exports ([651fae9](https://github.com/AndrewRedican/hyperfrontend/commit/651fae94622e6300f6351216f3be342aaa9e4962))
- **lib-cryptography:** prevent runtime modification of security-sensitive objects ([4af1411](https://github.com/AndrewRedican/hyperfrontend/commit/4af14115c6128fc5939539282f49abf26723f9ac))

## [0.0.2](https://github.com/AndrewRedican/hyperfrontend/compare/lib-cryptography@0.0.1...lib-cryptography@0.0.2) - 2026-02-26


## 0.0.1 - 2026-02-15

### Other

- Initial release
