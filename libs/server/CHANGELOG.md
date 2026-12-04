# Changelog

All notable changes to this project will be documented in this file.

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
