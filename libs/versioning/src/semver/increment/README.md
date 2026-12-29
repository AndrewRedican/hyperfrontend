# increment

Bumps a [`SemVer`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/models/#api-SemVer) by a [`BumpType`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/models/#api-BumpType), and works out which kind of bump separates two versions.

[`increment`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/increment/#api-increment) always returns a new version without build metadata. Two rules differ from what a reader might expect:

- **`'patch'` releases a prerelease.** `1.2.4-alpha.3` bumped by `'patch'` is `1.2.4`; only a stable version gains a patch number.
- **`'major'` and `'minor'` always advance their number.** `2.0.0-alpha.0` bumped by `'major'` is `3.0.0`, where npm's semver would release it as `2.0.0`.

The pre bumps start a prerelease at `0` with the identifier you pass, `'alpha'` by default: `1.2.3` by `'preminor'` is `1.3.0-alpha.0`. [`incrementPrerelease`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/increment/#api-incrementPrerelease) advances the last numeric identifier (`-rc.1` to `-rc.2`), starts a prerelease on the next patch when there is none, and restarts the count when you pass a different identifier. `'none'` returns the version unchanged.

[`diff`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/increment/#api-diff) names the most significant part that changed (`'premajor'`, `'preminor'` or `'prepatch'` when the newer version is a prerelease), `'prerelease'` when only the prerelease differs, and `null` for equal versions.
