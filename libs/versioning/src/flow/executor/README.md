# executor

Runs a [`VersionFlow`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-VersionFlow) against a workspace and reports each step's outcome, with a dry-run mode and a structural check of the flow.

[`executeFlow`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/executor/#api-executeFlow) reports a failed step in its result rather than throwing, and [`dryRun`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/executor/#api-dryRun) runs the same steps with nothing written. The [flow](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/#how-a-flow-runs) page explains how a run proceeds.

[`validateFlow`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/executor/#api-validateFlow) reads only the flow definition and returns a message for each duplicate step id, each [`dependsOn`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowStep-prop-dependsOn) naming a step that is not in the flow, and each dependency cycle. [`executeFlow`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/executor/#api-executeFlow) does not call it. Nor does it flag a dependency placed after the step that needs it, although that skips the step at run time.
