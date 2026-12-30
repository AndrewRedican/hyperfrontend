# version

Versions a project from its conventional commits with [`@hyperfrontend/versioning`](https://www.hyperfrontend.dev/docs/libraries/versioning/), taking the npm registry as the source of truth for what is published.

It bumps the manifest, writes the changelog entry, pins every workspace project that depends on the package to the new version, and commits.

```json
{
  "version": {
    "executor": "@hyperfrontend/workspace:version",
    "options": { "maxCommitFallback": 500 }
  }
}
```

Every option, with its default, is listed under [`VersionExecutorOptions`](https://www.hyperfrontend.dev/docs/libraries/workspace/executors/version/#api-VersionExecutorOptions).

## What the flow assumes

- A commit's scope names a project: `feat(my-utils): ...` belongs to the project named my-utils.
- A library is due a release when a commit touches code it ships, or when the graph selects its build for a change to a project its build target names as an input. A releasable commit to any file such an input names releases every library built with it, so these inputs should name the code that shapes the output. The flow leaves out the named inputs [`ENGINE_INPUT`](https://www.hyperfrontend.dev/docs/libraries/workspace/graph/#api-ENGINE_INPUT) and [`EXECUTOR_SHARED_INPUT`](https://www.hyperfrontend.dev/docs/libraries/workspace/graph/#api-EXECUTOR_SHARED_INPUT).
- A package still below 1.0.0 takes a minor bump for a breaking change.
- A run whose head commit is already the project's version commit does nothing, so the task is safe to repeat. On a branch that carries that commit under later ones, the version stays where it is, and the run commits only a changelog entry that changed: a later releasable commit, or the day it runs.
- The version commit carries the release alone. What else is staged is set aside while the commit is made, then staged again; should a run be lost, the next run puts it back first.
- A run does nothing during a merge, rebase, cherry-pick, revert or bisect, and fails on a detached HEAD, where no branch would keep the commit.
- The compare links of a changelog entry point at the repository the workspace's root manifest states, the one a build writes into the published manifest. Where the root manifest states none, the project's own manifest is read, and after it the remote named origin.

An executor that wraps this one can add files to the version commit through the follow-ups of [`runVersion`](https://www.hyperfrontend.dev/docs/libraries/workspace/executors/version/#api-runVersion).
