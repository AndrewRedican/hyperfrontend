# npm

The npm registry client: runs npm view for each lookup, validates names and versions first, and caches the answers in memory.

[`escapePackageName`](https://www.hyperfrontend.dev/docs/libraries/versioning/registry/npm/#api-escapePackageName) and [`escapeVersion`](https://www.hyperfrontend.dev/docs/libraries/versioning/registry/npm/#api-escapeVersion) validate a package name and a version character by character before either reaches the command, and throw on anything else. On Windows, where npm is a batch file that runs through a shell, the arguments are also quoted for that shell. The [registry](https://www.hyperfrontend.dev/docs/libraries/versioning/registry/) page explains which registry is asked and how a missing package differs from one that did not answer.

[`createCache`](https://www.hyperfrontend.dev/docs/libraries/versioning/registry/npm/#api-createCache) is the time-bound in-memory store behind the client, so repeated lookups within a release do not run npm again.
