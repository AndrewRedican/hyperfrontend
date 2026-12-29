# path

Cross-platform path manipulation utilities that normalize between POSIX and native (Windows) separators.

Every path is one of two kinds. A portable path acts as data: a map key, a configuration value, a project root, a message or a glob. It is relative to a known root and uses `/` on every platform, so the same value means the same thing on Windows and POSIX. A native path exists only to reach the file system: absolute, built by the platform, and never compared or stored.

Convert at the boundary between the two. [`normalizePath`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/path/#api-normalizePath) turns a native path into its portable spelling, [`relativePath`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/path/#api-relativePath) and [`workspaceRelativePath`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/path/#api-workspaceRelativePath) produce a portable path anchored at a root, and [`join`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/path/#api-join) or [`normalizeToNative`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/path/#api-normalizeToNative) turn a portable path back into a native one for the disk.
