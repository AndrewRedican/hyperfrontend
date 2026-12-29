# discovery

Finds a monorepo's packages and their changelogs, and builds the graph of which internal packages depend on which.

[`discoverPackages`](https://www.hyperfrontend.dev/docs/libraries/versioning/workspace/discovery/#api-discoverPackages) matches `package.json` files against glob patterns, skipping `node_modules/`, `dist/`, `coverage/` and `.git/`, and records each package's changelog: the first of `CHANGELOG.md`, `Changelog.md`, `changelog.md`, `HISTORY.md` or `CHANGES.md` beside it. Given a virtual file tree from [`@hyperfrontend/project-scope`](https://www.hyperfrontend.dev/docs/libraries/project-scope/), it reads the tree instead of the disk, so it sees changes not yet written.

An internal dependency is one on another package of the same workspace, in any dependency field. [`buildDependencyGraph`](https://www.hyperfrontend.dev/docs/libraries/versioning/workspace/discovery/#api-buildDependencyGraph) reports the edges and any cycles; [`getTopologicalOrder`](https://www.hyperfrontend.dev/docs/libraries/versioning/workspace/discovery/#api-getTopologicalOrder) lists packages so that each comes after the packages it depends on, and throws when the graph has a cycle.
