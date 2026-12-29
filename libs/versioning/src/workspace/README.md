# workspace

Finds the packages of a monorepo and how they depend on each other, plans the bumps a release cascades to dependents, and writes the new versions.

## From disk to new versions

[`createWorkspaceFromDisk`](https://www.hyperfrontend.dev/docs/libraries/versioning/workspace/#api-createWorkspaceFromDisk) finds every `package.json` that matches the discovery patterns (`libs/*`, `apps/*`, `packages/*`, `tools/*` and `plugins/*` by default), reads their changelogs, and builds the graphs of which internal packages each depends on and is depended on by. Without a [`workspaceRoot`](https://www.hyperfrontend.dev/docs/libraries/versioning/workspace/discovery/#api-DiscoveryOptions-prop-workspaceRoot), it looks upward for a directory with `hf.json`, `nx.json`, `turbo.json` or a package.json with a workspaces field, and throws when there is none.

[`calculateCascadeBumps`](https://www.hyperfrontend.dev/docs/libraries/versioning/workspace/operations/#api-calculateCascadeBumps) takes the packages you bump directly and adds every internal package that depends on them, at a patch bump by default. It only plans: each [`PlannedBump`](https://www.hyperfrontend.dev/docs/libraries/versioning/workspace/operations/#api-PlannedBump) says why the package is bumped and which packages triggered it. [`applyBumps`](https://www.hyperfrontend.dev/docs/libraries/versioning/workspace/operations/#api-applyBumps) then writes the versions, and by default rewrites the version ranges other packages hold on the bumped ones, into a virtual file tree from [`@hyperfrontend/project-scope`](https://www.hyperfrontend.dev/docs/libraries/project-scope/), so nothing reaches disk until you commit the tree.

```typescript
import { commitChanges, createTree } from '@hyperfrontend/project-scope'
import {
  applyBumps,
  calculateCascadeBumps,
  createWorkspaceFromDisk,
  summarizeCascadeBumps,
  summarizeValidation,
  validateWorkspace,
} from '@hyperfrontend/versioning/workspace'

const workspaceRoot = '/path/to/monorepo'
const workspace = createWorkspaceFromDisk({ workspaceRoot })

const report = validateWorkspace(workspace)
if (!report.valid) throw new Error(summarizeValidation(report))

const plan = calculateCascadeBumps(workspace, [{ name: '@acme/core', bumpType: 'minor' }])
console.log(summarizeCascadeBumps(plan))

const tree = createTree(workspaceRoot)
if (applyBumps(tree, workspace, plan.bumps).success) commitChanges(tree)
```

## Validation

[`validateWorkspace`](https://www.hyperfrontend.dev/docs/libraries/versioning/workspace/operations/#api-validateWorkspace) runs every check and reports each result with the package it ran against. A failed check makes the report invalid; a warning does not.

| Check                      | Applies to   | Reports                                                                                                      |
| -------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------ |
| `workspace-has-projects`   | Workspace    | An error when no package was found                                                                           |
| `no-circular-dependencies` | Workspace    | An error when internal packages depend on each other in a cycle                                              |
| `valid-version`            | Each package | An error when its version is not semver                                                                      |
| `valid-name`               | Each package | An error when its name breaks npm's naming rules                                                             |
| `dependency-versions`      | Each package | A warning when its range on an internal package rejects that package's version, ignoring `workspace:` ranges |
