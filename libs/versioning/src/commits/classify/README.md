# classify

Decides whether a commit belongs in a monorepo project's changelog and how its scope is shown, from the scope, touched files, dependencies and infrastructure.

## How a commit is attributed

[`classifyCommit`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/classify/#api-classifyCommit) tries each rule in turn and stops at the first that applies, recording which one as the commit's source:

| Order | Source                  | When                                                | Included | Scope in the changelog |
| ----- | ----------------------- | --------------------------------------------------- | -------- | ---------------------- |
| 1     | `'excluded'`            | Its scope is an excluded scope                      | No       |                        |
| 2     | `'direct-scope'`        | Its scope names the project                         | Yes      | Dropped, as redundant  |
| 3     | `'direct-file'`         | It touched the project's files, under another scope | Yes      | Kept                   |
| 3     | `'unscoped-file'`       | It touched the project's files, with no scope       | Yes      | None to show           |
| 4     | `'indirect-dependency'` | A dependency's set of commits holds its hash        | Yes      | Kept                   |
| 5     | `'indirect-infra'`      | The infrastructure commits hold its hash            | Yes      | Kept                   |
| 6     | `'unscoped-global'`     | None of the above, and it has no scope              | No       |                        |
| 7     | `'excluded'`            | None of the above                                   | No       |                        |

The scopes that name a project come from [`deriveProjectScopes`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/classify/#api-deriveProjectScopes): the project name, the name without a prefix such as `'lib-'` (`'lib-auth'` also matches `'auth'`), variations of the package name, and any extra scopes given. Unless told otherwise, the scopes in [`DEFAULT_EXCLUDE_SCOPES`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/classify/#api-DEFAULT_EXCLUDE_SCOPES), such as `'release'`, `'deps'` and `'ci'`, are excluded before any other rule runs.

For a dependency, the commit hash decides, not the scope: a commit is an indirect dependency change when a dependency's set holds its hash, because the files it changed are what reach the project. The scope only chooses which dependency is named when several sets hold the same hash.

The classifier does no git work itself. The caller supplies the hashes of the commits that touched the project, reached it through each dependency, or touched infrastructure, and [`toChangelogCommit`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/classify/#api-toChangelogCommit) applies the scope rule from the table:

```typescript
import {
  classifyCommits,
  createClassificationContext,
  deriveProjectScopes,
  toChangelogCommit,
} from '@hyperfrontend/versioning/commits/classify'
import type { CommitWithRaw } from '@hyperfrontend/versioning/commits/classify'

function changelogCommits(commits: readonly CommitWithRaw[], touchingProject: ReadonlySet<string>, reachingViaUtils: ReadonlySet<string>) {
  const scopes = deriveProjectScopes({ projectName: 'lib-app', packageName: '@acme/app' })
  const context = createClassificationContext(scopes, touchingProject, {
    dependencyCommitMap: new Map([['lib-utils', reachingViaUtils]]),
  })
  return classifyCommits(commits, context).included.map(toChangelogCommit)
}
```

## Inside a release flow

The [flow](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/) gathers those hashes from git and classifies for you, configured by [`scopeFiltering`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowConfig-prop-scopeFiltering). Its strategy then narrows what the classifier included:

| Strategy       | Keeps                                                                                                 |
| -------------- | ----------------------------------------------------------------------------------------------------- |
| `'hybrid'`     | Everything the classifier included (the default)                                                      |
| `'scope-only'` | Only `'direct-scope'` commits                                                                         |
| `'file-only'`  | Only `'direct-file'` and `'unscoped-file'` commits                                                    |
| `'inferred'`   | `'scope-only'` when over 70% of the commits have a scope, `'file-only'` under 30%, `'hybrid'` between |

```typescript
import { createVersionFlow } from '@hyperfrontend/versioning/flow'

const flow = createVersionFlow('conventional', {
  scopeFiltering: {
    strategy: 'hybrid',
    includeScopes: ['shared-utils'],
    trackDependencyChanges: true,
    infrastructure: {
      paths: ['tools/', '.github/'],
      scopes: ['tooling'],
    },
  },
})
```

Setting the excluded scopes in [`scopeFiltering`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowConfig-prop-scopeFiltering) replaces the default list rather than adding to it. An excluded scope is excluded before the infrastructure rule is reached, so with the default list a `'ci'` or `'build'` commit never counts as infrastructure by its scope. The infrastructure paths, scopes and custom matcher are combined with OR; the matchers in this entry ([`scopeMatcher`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/classify/#api-scopeMatcher), [`anyOf`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/classify/#api-anyOf), [`not`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/classify/#api-not) and their siblings) build a custom one.

Tracking dependency changes uses a built-in lookup that sees only the implicit dependencies a project declares in its configuration. A caller that knows the real dependency graph passes its own [`DependencyCommitResolver`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-DependencyCommitResolver) instead, which takes precedence and returns, for each dependency by name, the hashes of the commits that reach the project through it. A project whose only releasable commits are indirect gets a patch release, whatever those commits are; its own commits keep their level.
