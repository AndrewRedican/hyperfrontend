# flow

Runs a release as ordered steps: read the published version, attribute commits, compute the bump, write the changelog and package.json, commit and tag.

## The default release

[`createConventionalFlow`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/#api-createConventionalFlow) builds these steps, in this order:

| Step                 | Does                                                                                                                                                                                                 |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fetch-registry`     | Reads the published version from npm, and the commit it was published from, and the local version                                                                                                    |
| `resolve-repository` | Works out the repository, for compare links in the changelog (off unless [`repository`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowConfig-prop-repository) is set) |
| `analyze-commits`    | Reads the commits since the published commit and keeps those that belong to the project ([classify](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/classify/))                      |
| `calculate-bump`     | Turns those commits into `'major'`, `'minor'`, `'patch'` or `'none'` and the next version                                                                                                            |
| `check-idempotency`  | Stops the release if that version is already published, and fails if it would not advance past it                                                                                                    |
| `generate-changelog` | Builds the changelog entry                                                                                                                                                                           |
| `update-packages`    | Writes the new version to package.json                                                                                                                                                               |
| `write-changelog`    | Writes the entry into CHANGELOG.md                                                                                                                                                                   |
| `create-commit`      | Commits the files the flow wrote, and only those                                                                                                                                                     |
| `create-tag`         | Tags the commit; the conventional preset sets [`skipTag`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowConfig-prop-skipTag), so it skips unless you turn tagging on  |

The commit range starts at the commit npm recorded for the published version (its [`gitHead`](https://www.hyperfrontend.dev/docs/libraries/versioning/registry/models/#api-VersionInfo-prop-gitHead)), not at a tag, so a project that never tags still gets the right range. A first release, a published version without that record, or one whose commit is no longer in the history (after a rebase) reads the last [`maxCommitFallback`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowConfig-prop-maxCommitFallback) commits instead, 500 by default. When there is no bump, the steps after `calculate-bump` report themselves skipped. The [presets](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/presets/) offer other step lists; the [steps](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/steps/) page says what each step reads and writes.

## How a flow runs

[`executeFlow`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/#api-executeFlow) runs the steps in list order, passing each the same context: the configuration, a git client, a registry client, a virtual file tree, and the state earlier steps returned. A step returns success, skipped or failed and never needs to throw; a thrown error counts as failed.

- **Files reach disk at the end.** Steps write to the virtual tree, and the tree is written to disk when the flow finishes without a failure. A step that needs the files on disk first, such as `create-commit`, gets them written just before it runs.
- **A failure stops the flow and undoes its writes.** Unless the failing step sets [`continueOnError`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowStep-prop-continueOnError), no later step runs and the pending file changes are discarded; pass `rollbackOnFailure: false` to keep them.
- **[`dependsOn`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowStep-prop-dependsOn) needs an earlier success.** A step whose [`dependsOn`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowStep-prop-dependsOn) names a step that has not already succeeded in this run is skipped, and the flow goes on. Steps are never reordered to satisfy it.
- **[`skipIf`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowStep-prop-skipIf) skips one step**, and the flow goes on.
- **A dry run writes nothing.** With [`dryRun`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowConfig-prop-dryRun) set, the commit and tag steps report what they would have done; the [`dryRun`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/#api-dryRun) function is the shorthand.

The result's [`status`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowResult-prop-status) is `'failed'` when the flow stopped, `'partial'` when a [`continueOnError`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowStep-prop-continueOnError) step failed, `'skipped'` when every step skipped, and `'success'` otherwise. It also carries each step's result, the final state ([`nextVersion`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowState-prop-nextVersion), [`changelogEntry`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowState-prop-changelogEntry), ...), the files changed and, with [`showDiff`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/executor/#api-ExecuteOptions-prop-showDiff), their diffs.

```typescript
import { createConventionalFlow, executeFlow } from '@hyperfrontend/versioning/flow'

const flow = createConventionalFlow({ dryRun: true })
const result = await executeFlow(flow, 'lib-utils', process.cwd(), {
  showDiff: true,
})

if (result.status === 'failed') console.error(result.summary)
else console.log(result.state.nextVersion ?? 'no release needed')
```

## Adding a step

A step is an id, a name and a function from the context to a result. Append it, or place it with [`insertStepAfter`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-insertStepAfter):

```typescript
import { addStep, createConventionalFlow, createStep } from '@hyperfrontend/versioning/flow'

const notify = createStep(
  'notify',
  'Announce the release',
  async ({ state }) => {
    console.log(`Released ${state.nextVersion}`)
    return { status: 'success', message: 'Announced' }
  },
  { dependsOn: ['create-commit'] }
)

const flow = addStep(createConventionalFlow(), notify)
```

## Configuration worth knowing

The [`FlowConfig`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowConfig) reference lists every option. A few change what the release contains:

- Only commits whose type is in [`releaseTypes`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowConfig-prop-releaseTypes) (`'feat'`, `'fix'`, `'security'`, `'perf'`, `'revert'` by default) reach the bump and the changelog. [`releaseAs`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowConfig-prop-releaseAs) forces the bump level and lets every commit type into the changelog.
- [`commitTypeToSection`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowConfig-prop-commitTypeToSection) is merged over [`DEFAULT_COMMIT_TYPE_TO_SECTION`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/steps/#api-DEFAULT_COMMIT_TYPE_TO_SECTION); map a type to `null` to keep it out of the changelog. A type with no mapping goes to `'chores'`.
- [`repository`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowConfig-prop-repository) turns on compare links: `'inferred'` reads the repository from package.json or the git remote, or pass an explicit configuration ([repository](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/) explains platforms and self-hosted instances).
- [`scopeFiltering`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowConfig-prop-scopeFiltering) decides which commits belong to the project; [classify](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/classify/) explains the rules.
- [`releaseBranch`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowConfig-prop-releaseBranch), [`allowPrerelease`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowConfig-prop-allowPrerelease) and [`prereleaseId`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowConfig-prop-prereleaseId) are only read by custom steps: no built-in step checks the branch or the prerelease settings.
