# models

The types the package's results share: project and workspace classifications, the analysis result and the framework, tool and entry records within it.

The entry holds types only. Every detection record carries a confidence from 0 to 100, and a [`ProjectType`](https://www.hyperfrontend.dev/docs/libraries/project-scope/models/#api-ProjectType) of `'unknown'` means no signal was found at all.

[`WorkspaceType`](https://www.hyperfrontend.dev/docs/libraries/project-scope/models/#api-WorkspaceType) is not judged the same way for every kind. [`analyzeProject`](https://www.hyperfrontend.dev/docs/libraries/project-scope/#api-analyzeProject) reports `'nx'` for any directory inside an Nx workspace, but `'turborepo'`, `'lerna'`, `'pnpm'`, `'yarn'` and `'npm'` only for the directory holding their marker (`turbo.json`, `lerna.json`, `pnpm-workspace.yaml`, or a workspaces field in `package.json`, read as `'yarn'` beside a `yarn.lock` and `'npm'` otherwise), so a package inside such a monorepo reads as `'standalone'`.
