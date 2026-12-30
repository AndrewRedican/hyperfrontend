# rollup

Turn an entry and its format config into a serializable Rollup job, and run each job in a child process of its own.

Every format is bundled the same way: build a serializable descriptor and hand it to the worker. The descriptor builders, one per format and one for bins, translate an entry point plus its format config into a [`RollupBuildDescriptor`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/rollup/#api-RollupBuildDescriptor), validating externals/globals eagerly so the caller fails before a worker is spawned. [`dispatchRollupWorker`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/rollup/#api-dispatchRollupWorker) forks a child Node process per entry to run that descriptor in isolation (the per-entry boundary that keeps peak memory bounded), or [`runRollupWorkerJob`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/rollup/worker/#api-runRollupWorkerJob) runs the same descriptor in-process.

Only the [`/bundle/rollup/worker`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/rollup/worker/) entry exports [`runRollupWorkerJob`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/rollup/worker/#api-runRollupWorkerJob). This entry stays free of the worker's plugin graph, so importing it loads neither the rollup plugins nor the minifier.
