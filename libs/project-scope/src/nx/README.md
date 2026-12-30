# nx

Reads an Nx workspace from its files without loading Nx: the workspace root, `nx.json` or the older `workspace.json`, and each project's `project.json`.

## Finding the workspace

[`findNxWorkspaceRoot`](https://www.hyperfrontend.dev/docs/libraries/project-scope/nx/#api-findNxWorkspaceRoot) walks up from any path to the first directory holding `nx.json` or `workspace.json`, or returns `null`. [`getNxWorkspaceInfo`](https://www.hyperfrontend.dev/docs/libraries/project-scope/nx/#api-getNxWorkspaceInfo) does not walk: it reads the directory it is given and returns `null` for one that holds neither file, so find the root first.

```typescript
import { findNxWorkspaceRoot, getNxWorkspaceInfo } from '@hyperfrontend/project-scope/nx'

const root = findNxWorkspaceRoot('./libs/my-lib/src')
const info = root === null ? null : getNxWorkspaceInfo(root)
if (info !== null) {
  console.log(info.workspaceLayout.libsDir, info.version, info.isIntegrated)
}
```

Three of its fields are read, not measured. [`version`](https://www.hyperfrontend.dev/docs/libraries/project-scope/nx/#api-NxWorkspaceInfo-prop-version) is the `nx` range the root `package.json` declares with its range operator removed, not the installed version. [`isIntegrated`](https://www.hyperfrontend.dev/docs/libraries/project-scope/nx/#api-NxWorkspaceInfo-prop-isIntegrated) is true when `nx.json` sets a workspace layout, named inputs or target defaults, and always when only `workspace.json` is present. The layout falls back to `apps/` and `libs/` where `nx.json` names none.

## Finding projects

[`discoverNxProjects`](https://www.hyperfrontend.dev/docs/libraries/project-scope/nx/#api-discoverNxProjects) takes the project list of `workspace.json` when there is one. Otherwise it looks for `project.json` files in the layout's apps and libs directories and in `packages/`, up to four levels down, skipping hidden directories, `node_modules/` and `dist/`, and adds the root itself when it holds a `project.json`. A project kept anywhere else is not found. [`getProjectConfig`](https://www.hyperfrontend.dev/docs/libraries/project-scope/nx/#api-getProjectConfig) reads one project from its `project.json`, or from the `nx` field of its `package.json` when it has none.

[`buildSimpleProjectGraph`](https://www.hyperfrontend.dev/docs/libraries/project-scope/nx/#api-buildSimpleProjectGraph) draws an edge only for each implicit dependency a project declares, leaving out the negated ones; it reads no source, so it is not the import graph Nx builds. For imports between files, see [`buildDependencyGraph`](https://www.hyperfrontend.dev/docs/libraries/project-scope/heuristics/dependencies/#api-buildDependencyGraph).
