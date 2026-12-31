# Changelog

All notable changes to this project will be documented in this file.

## [0.9.4](https://github.com/AndrewRedican/hyperfrontend/compare/b116187d1eaa8d44674db1a8b25586ba2dc173a1...8ca7ebf1d62e97e1cffac8d1ce6608a91f4da1e6) - 2026-12-31

### Breaking Changes

- **BREAKING** **lib-string-utils:** throw a syntax error on malformed base64 on every platform

### Dependency Updates

- **lib-cryptography:** accept and refuse the same inputs on every platform
- **BREAKING** **lib-string-utils:** throw a syntax error on malformed base64 on every platform

## [0.9.3](https://github.com/AndrewRedican/hyperfrontend/compare/a96ed18f21cce5d110ba03d41a1ff6a0821dc62d...f7a86a23a6540d775bed017eaaab42a7cad2edff) - 2026-12-30

### Dependency Updates

- **lib-cryptography:** close a vault safely twice and refuse late calls

## [0.9.2](https://github.com/AndrewRedican/hyperfrontend/compare/47ed6807d2c979c2aef0a873419b6d9a3ce12baf...43aba60ed62340048b50b1ad27e3e9344236c49a) - 2026-12-27

### Dependency Updates

- **lib-builder:** let bundlers drop the help text never read
- **lib-cryptography:** let bundlers drop bound functions never read
- **lib-data-utils:** let bundlers drop the depth traversal never read
- **lib-immutable-api-utils:** let bundlers drop namespaces never read

## [0.9.1](https://github.com/AndrewRedican/hyperfrontend/compare/05a2e53f30784dc39a6f8071d70fb046bbb67a93...b38a6c72356aac4a9eeb334419f2c2628176b732) - 2026-12-25

### Dependency Updates

- **lib-builder:** let bundlers drop module constants never read
- **lib-builder:** keep the pre-pass worker out of the dependencies entry

## [0.9.0](https://github.com/AndrewRedican/hyperfrontend/compare/718263b7ff587a4b250b641884a379de0893874f...4125d237787ced28ced477b4facbdcf881df975d) - 2026-12-24

### Features

- forward requests to services chosen by host

### Bug Fixes

- let bundlers drop module constants never read

## [0.8.1](https://github.com/AndrewRedican/hyperfrontend/compare/1a04a4f96068dbc7f94944e657a64f19237e066b...44925b1890bee8315888290454e5875fa4ce98e3) - 2026-12-21

### Dependency Updates

- **lib-builder:** remove the output of a failed build
- **lib-builder:** minify on the rollup worker's own thread
- **lib-project-scope:** mark scoped loggers and caches pure
- **lib-cryptography:** mark load-time configs and subtle pure
- **lib-logging:** mark the default logger pure
- **lib-immutable-api-utils:** let unused built-in captures shake out

## [0.8.0](https://github.com/AndrewRedican/hyperfrontend/compare/21da40f96e9417c902e8baa3fdf200be2e9c7c35...bc2c1ad2a66d5e6a718844388bc2e870e7b7ece6) - 2026-12-16

### Features

- refuse a line query or trim with an unknown member
- ship a process's lines and keep them in a store that forgets
- map workload tokens to callers by pinned claims

### Bug Fixes

- refuse a shield key too long for its connection

## [0.7.0](https://github.com/AndrewRedican/hyperfrontend/compare/f1487eaf529b72111b95fc29074c6be83fdbc770...8d749ae67ef0b05bc4c95fc6936207f993cf0c18) - 2026-12-12

### Breaking Changes

- **BREAKING** **lib-builder:** require node 22.24 or later
- **BREAKING** require node 22.24 or later
- **BREAKING** **lib-project-scope:** require node 22.24 or later
- **BREAKING** **lib-cryptography:** require node 22.24 or later

### Features

- **BREAKING** require node 22.24 or later
- accept origin patterns in cors and the environment readers

### Bug Fixes

- leave a tripwire hit from another site unreported

### Dependency Updates

- **BREAKING** **lib-builder:** require node 22.24 or later
- **BREAKING** **lib-project-scope:** require node 22.24 or later
- **BREAKING** **lib-cryptography:** require node 22.24 or later

## [0.6.0](https://github.com/AndrewRedican/hyperfrontend/compare/2265c166bf6507fd0a1fa72e0331d80cb91b2b24...ccc879cb181cc292adea66b8de9bfc6ab97bc0e0) - 2026-12-09

### Features

- add a shield entry that keeps hostile clients out by reason code

### Bug Fixes

- give a concurrent sqlite open five seconds, not 100 ms

## [0.5.0](https://github.com/AndrewRedican/hyperfrontend/compare/1de61db98e4fb143d671656221295fc1a281fde0...5b8d8ebab3942cc18d81a3f82fb4d722821425f2) - 2026-12-07

### Breaking Changes

- **BREAKING** bound long requests per route and a silent body or stream

### Features

- **BREAKING** bound long requests per route and a silent body or stream

## [0.4.0](https://github.com/AndrewRedican/hyperfrontend/compare/ca32edfc57223a23d14efecdc9170a9b584606f7...573c883bbc8b1c86580e5820eb8a9655745bef5b) - 2026-12-06

### Breaking Changes

- **BREAKING** refuse unknown members of store options and queries
- **BREAKING** refuse unknown options in service and environment
- **BREAKING** refuse an algorithm listed twice
- **BREAKING** refuse insecure cookies off a loopback redirect
- **BREAKING** hold a key ring to secrets of 32 to 64 bytes

### Security

- mark a silent answer to a known caller private
- limit return_to under strict session cookies
- **BREAKING** refuse insecure cookies off a loopback redirect
- **BREAKING** hold a key ring to secrets of 32 to 64 bytes
- keep memory key-value expiries in a heap
- never move a rate limit bucket's time back
- refuse rate limited requests on a full store
- refuse a request that repeats authorization
- keep private and no-store against header rules

### Features

- **BREAKING** refuse unknown members of store options and queries
- **BREAKING** refuse unknown options in service and environment
- let a token issuer list the token types it accepts

### Bug Fixes

- **BREAKING** refuse an algorithm listed twice
- bound the indexes a file audit log keeps

### Dependency Updates

- **lib-time-utils:** wait delays and intervals past the timer ceiling

## [0.3.0](https://github.com/AndrewRedican/hyperfrontend/compare/2d646b297221a943f5b80fa6c4c7bb6308109203...ea1ba0f7797a878aac32d75f63f7cd1bdcdf6bf6) - 2026-12-04

### Breaking Changes

- **BREAKING** ServiceEvent has a third member, TurnEvent. A sink that reads route, path or method without narrowing on event.type, that narrows with a single test of event.type, or that switches over every event type, no longer compiles until it handles type 'turn'. ServiceDeps.report now takes RequestEvent | FailureEvent: a function typed by it no longer accepts a ServiceEvent. FailureEvent gains two optional fields, schedule and cause, and a failure reported with an HttpError prints cause=<code> at the end of its line. No other line formatEvent writes changes.

### Features

- add the sqlite built-ins of the store entry
- add the store entry with memory and file built-ins
- add the identity entry
- **BREAKING** report a scheduled turn as a third service event
- read lists and bounded durations from the environment

### Bug Fixes

- type guard and chain over a composed step
- leave a cookie response that says no-store unstored

### Dependency Updates

- **lib-time-utils:** cut a sleep short with an abort signal

## [0.2.0](https://github.com/AndrewRedican/hyperfrontend/compare/0ef83980279c5e4c2f7853543e9d363639ce7e5f...83b146140ad8fd5258c00839e933c5977ef96645) - 2026-11-22

### Features

- export the service contract, the runner and the two entries
- add the service runner
- add the asynchronous service contract
- add the release manifest entry
- add the environment entry

### Bug Fixes

- judge static paths as stored and clear failed answers
- skip rule headers that break framing or cache a failure

## 0.1.0 - 2026-11-22

### Features

- add the server kernel package
