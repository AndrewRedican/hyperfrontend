# operations

Plans the version bumps a release cascades through a monorepo, writes them into a virtual file tree, and validates a discovered workspace.

[`calculateCascadeBumps`](https://www.hyperfrontend.dev/docs/libraries/versioning/workspace/operations/#api-calculateCascadeBumps) follows dependents transitively. A dependent is reached through `"dependencies"` and `"peerDependencies"`, and through `"devDependencies"` only when [`includeDevDependencies`](https://www.hyperfrontend.dev/docs/libraries/versioning/workspace/operations/#api-CascadeBumpOptions-prop-includeDevDependencies) is set. A name that is not in the workspace is skipped, and a package whose version is not semver throws.

[`applyBumps`](https://www.hyperfrontend.dev/docs/libraries/versioning/workspace/operations/#api-applyBumps) writes each new version into its `package.json` in the tree and, unless told not to, rewrites the ranges other packages hold on the bumped ones, keeping a leading `^`, `~`, `>=`, `>`, `<=`, `<` or `=`. Any other range is replaced by the bare version, `workspace:` ranges included. A package it cannot update is reported in the result's failures rather than thrown, and nothing reaches disk until the tree is committed.

[`validateWorkspace`](https://www.hyperfrontend.dev/docs/libraries/versioning/workspace/operations/#api-validateWorkspace) and [`validateProject`](https://www.hyperfrontend.dev/docs/libraries/versioning/workspace/operations/#api-validateProject) check a whole workspace or one package; the [workspace](https://www.hyperfrontend.dev/docs/libraries/versioning/workspace/#validation) page lists the checks.
