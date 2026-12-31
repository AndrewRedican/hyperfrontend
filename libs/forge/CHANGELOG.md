# Changelog

All notable changes to this project will be documented in this file.

## [0.13.4](https://github.com/AndrewRedican/hyperfrontend/compare/b116187d1eaa8d44674db1a8b25586ba2dc173a1...8ca7ebf1d62e97e1cffac8d1ce6608a91f4da1e6) - 2026-12-31

### Breaking Changes

- **BREAKING** **lib-string-utils:** throw a syntax error on malformed base64 on every platform

### Dependency Updates

- **lib-cryptography:** accept and refuse the same inputs on every platform
- **BREAKING** **lib-string-utils:** throw a syntax error on malformed base64 on every platform

## [0.13.3](https://github.com/AndrewRedican/hyperfrontend/compare/a96ed18f21cce5d110ba03d41a1ff6a0821dc62d...f7a86a23a6540d775bed017eaaab42a7cad2edff) - 2026-12-30

### Bug Fixes

- shorten the reason forge gives for having no releases

### Dependency Updates

- **lib-cryptography:** close a vault safely twice and refuse late calls

## [0.13.2](https://github.com/AndrewRedican/hyperfrontend/compare/8b768b48b4c02e86415772bb3bdd4a8c279b15ab...43aba60ed62340048b50b1ad27e3e9344236c49a) - 2026-12-27

### Bug Fixes

- let bundlers drop renderers and sheets never read

### Dependency Updates

- **lib-builder:** let bundlers drop the help text never read
- **lib-cryptography:** let bundlers drop bound functions never read
- **lib-data-utils:** let bundlers drop the depth traversal never read
- **lib-immutable-api-utils:** let bundlers drop namespaces never read

## [0.13.1](https://github.com/AndrewRedican/hyperfrontend/compare/79005e764c2c3a56a05182a390f8d9bcaefaf6d3...eed5f9315702e4867f9c8b9d4e794fedb8eb08c9) - 2026-12-26

### Bug Fixes

- refuse a tag that holds half a surrogate pair

## [0.13.0](https://github.com/AndrewRedican/hyperfrontend/compare/47ed6807d2c979c2aef0a873419b6d9a3ce12baf...4f391f57757c7c7deff7b0314a22e00aa8a81669) - 2026-12-26

### Features

- choose the releases adapter of a CI job's host
- publish releases on GitLab
- publish releases on Forgejo

## [0.12.1](https://github.com/AndrewRedican/hyperfrontend/compare/f325ad8d070c4cf3327f72e89cb9036e3ad49b21...b38a6c72356aac4a9eeb334419f2c2628176b732) - 2026-12-25

### Dependency Updates

- **lib-builder:** let bundlers drop module constants never read
- **lib-builder:** keep the pre-pass worker out of the dependencies entry

## [0.12.0](https://github.com/AndrewRedican/hyperfrontend/compare/05a2e53f30784dc39a6f8071d70fb046bbb67a93...8e646125b30baba837731889a210d91c52f7421b) - 2026-12-24

### Features

- add a GitHub releases adapter with streamed uploads
- export the repository address type from the root

### Bug Fixes

- offer no stance on an empty repository
- fill the changes page past an oversized header
- compare from a tag only where it names a commit
- unquote file names Git quotes in a diff heading
- find a GHE.com account's API under its api. name

## [0.11.1](https://github.com/AndrewRedican/hyperfrontend/compare/8b4a212fe6607aac1fbf9b25e464ad0ae8da1a6c...4125d237787ced28ced477b4facbdcf881df975d) - 2026-12-24

### Bug Fixes

- let bundlers drop host schemes and tables never read

### Dependency Updates

- **lib-server:** let bundlers drop module constants never read
- **lib-server:** forward requests to services chosen by host

## [0.11.0](https://github.com/AndrewRedican/hyperfrontend/compare/21684180f17fd662b995d28b415f0427b1a7ef97...369c19a27bc9f4275cd1a95699901e932e3b9604) - 2026-12-23

### Features

- let an owner or the person delete a profile
- prune expired tokens and the tokens of dropped profiles
- blank invisible characters in a mirror's last error
- leave a reader who follows a planted link unreported

## [0.10.0](https://github.com/AndrewRedican/hyperfrontend/compare/718263b7ff587a4b250b641884a379de0893874f...d7825314b45fc2e0fe2c4e6e8680eadda757aa8f) - 2026-12-22

### Breaking Changes

- **BREAKING** rebuild the pages on stances, a theme and bounds

### Features

- **BREAKING** rebuild the pages on stances, a theme and bounds
- work out where a repository comes from
- class commits and order versions by conventions
- colour code, json, yaml, toml and markdown source
- tell a file's role from its path
- add the one script the pages serve
- keep a reader's appearance and stance in cookies
- write the pages' stylesheet from a theme of tokens
- draw icons and touchmarks as inline svg

## [0.9.0](https://github.com/AndrewRedican/hyperfrontend/compare/6003003bbc8425811991704c894d3c2e60f6579e...44925b1890bee8315888290454e5875fa4ce98e3) - 2026-12-21

### Features

- name a job's host and repository, read deliveries

### Dependency Updates

- **lib-builder:** remove the output of a failed build
- **lib-builder:** minify on the rollup worker's own thread
- **lib-project-scope:** mark scoped loggers and caches pure
- **lib-cryptography:** mark load-time configs and subtle pure
- **lib-logging:** mark the default logger pure
- **lib-immutable-api-utils:** let unused built-in captures shake out

## [0.8.0](https://github.com/AndrewRedican/hyperfrontend/compare/153b9bec43de226323ea31790f44287fd1ff759e...dca9ebfbd36fd059a8eab44e1ad64f9a0b603c9e) - 2026-12-20

### Features

- read the CI job on GitHub, GitLab and Forgejo
- verify a webhook from GitHub, GitLab, Forgejo or Forge
- add queued runs and near-limit entries to run contract

## [0.7.0](https://github.com/AndrewRedican/hyperfrontend/compare/1a04a4f96068dbc7f94944e657a64f19237e066b...e6896b4f3fe7fe9601a75a492818763a438c542c) - 2026-12-19

### Breaking Changes

- **BREAKING** make the note marker neutral and settable

### Features

- explain why a git push is refused
- **BREAKING** make the note marker neutral and settable

## [0.6.0](https://github.com/AndrewRedican/hyperfrontend/compare/5d3ed5fd5d6539cd85fa2b7f26969eb7acf07f60...bc2c1ad2a66d5e6a718844388bc2e870e7b7ece6) - 2026-12-16

### Features

- open, find and annotate change requests on three hosts
- run an instance from a settings file

### Bug Fixes

- wake the push mirror of a repository past the ref bound
- hold the token command to the directory's own stores
- refuse an unfinished restore and end the sessions it brings

### Dependency Updates

- **lib-server:** refuse a line query or trim with an unknown member
- **lib-server:** refuse a shield key too long for its connection
- **lib-server:** ship a process's lines and keep them in a store that forgets
- **lib-server:** map workload tokens to callers by pinned claims

## [0.5.0](https://github.com/AndrewRedican/hyperfrontend/compare/6b0c5777bc4345f88e06dd3acd14c90b9ffe52d3...5367f6da5303b7d88082c5e4cb1ec8e31de61919) - 2026-12-14

### Features

- add backups, restore, maintenance and owner tokens

### Bug Fixes

- end a git child's whole process group off windows
- share an hour's first egress read and drop past hours
- keep the instance id a racing process claimed first
- show a commit time no date can hold as seconds

## [0.4.0](https://github.com/AndrewRedican/hyperfrontend/compare/21da40f96e9417c902e8baa3fdf200be2e9c7c35...4afc525d6c054967e46f6e5025405ffc3f3bde94) - 2026-12-13

### Features

- serve read-only pages, raw files and rendered readmes
- mirror a repository from or to another host
- deliver signed webhooks and serve the hook routes

### Bug Fixes

- return a session's slot when its full body closes

## [0.3.0](https://github.com/AndrewRedican/hyperfrontend/compare/2212c3043768ce9be5e3fe20ce6df4ac3ffa1539...50c455cec7a70a656728144c38db547cedcdec5d) - 2026-12-12

### Breaking Changes

- **BREAKING** **lib-builder:** require node 22.24 or later
- **BREAKING** require node 22.24 or later
- **BREAKING** **lib-server:** require node 22.24 or later
- **BREAKING** **lib-project-scope:** require node 22.24 or later
- **BREAKING** **lib-cryptography:** require node 22.24 or later

### Features

- **BREAKING** require node 22.24 or later
- add the forge service with its registry, sign-in, tokens and git transport
- add the forge entry with the push event and the capabilities forge lacks

### Dependency Updates

- **BREAKING** **lib-builder:** require node 22.24 or later
- **BREAKING** **lib-server:** require node 22.24 or later
- **BREAKING** **lib-project-scope:** require node 22.24 or later
- **BREAKING** **lib-cryptography:** require node 22.24 or later
- **lib-server:** accept origin patterns in cors and the environment readers
- **lib-server:** leave a tripwire hit from another site unreported
- **lib-server:** give a concurrent sqlite open five seconds, not 100 ms
- **lib-server:** add a shield entry that keeps hostile clients out by reason code

## [0.2.0](https://github.com/AndrewRedican/hyperfrontend/compare/2265c166bf6507fd0a1fa72e0331d80cb91b2b24...23f6bca835a6017c5025955b4e23de0d53ce5365) - 2026-12-08

### Features

- carry a test task's coverage in the run contract

## 0.1.0 - 2026-12-07

### Features

- add a client of the run-state service
- add the refusal a run-state service answers a write with
- add host contracts and a model of host addresses
