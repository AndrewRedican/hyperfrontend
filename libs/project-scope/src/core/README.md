# core

The file system, path, encoding, platform, logging and process primitives the package is built on, with a cache, structured errors and glob matching.

This entry re-exports [`/core/fs`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/fs/), [`/core/path`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/path/), [`/core/encoding`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/encoding/), [`/core/platform`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/platform/), [`/core/logger`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/logger/) and [`/core/process`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/process/), whose pages describe them, all but [`isWithinRoot`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/path/#api-isWithinRoot) and [`workspaceRelativePath`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/path/#api-workspaceRelativePath), which only [`/core/path`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/path/) exports; import a sub-entry to take one concern alone. Three things live here only.

## Cache

[`createCache`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/#api-createCache) makes a key-value cache with an optional time-to-live, checked when an entry is read, and an optional size past which the oldest entries are evicted first. Every cache it makes is registered, the package's own detection caches included, so [`clearAllCaches`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/#api-clearAllCaches) empties all of them: the way to force a fresh analysis after the files on disk change within the caches' lifetime. [`memoize`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/#api-memoize) wraps a one-argument function in such a cache.

## Structured errors

[`createStructuredError`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/#api-createStructuredError) returns an `Error` with a [`code`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/#api-StructuredError-prop-code) and a [`context`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/#api-StructuredError-prop-context) object; the config, file system, parse and validation factories add a `type` of their own to the context. The file readers and writers throw this shape with the codes of [`FileSystemErrorCode`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/fs/#api-FileSystemErrorCode), so a caller can branch on the code rather than on the message. The directory helpers that create and remove let Node's own errors through.

## Glob matching

[`matchGlobPattern`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/#api-matchGlobPattern) matches `*` and `?` within a path segment, `**` across segments and `{a,b}` alternatives by walking the characters with no regular expression. It remembers each partial match it has tried, so a pattern taken from user input cannot trigger catastrophic backtracking.
