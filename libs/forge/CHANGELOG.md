# Changelog

All notable changes to this project will be documented in this file.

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
