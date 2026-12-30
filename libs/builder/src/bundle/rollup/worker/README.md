# worker

Entry script of the child process that runs one Rollup build for one entry and format, started by [`dispatchRollupWorker`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/rollup/#api-dispatchRollupWorker).

The worker reads a serializable [`RollupBuildDescriptor`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/rollup/worker/#api-RollupBuildDescriptor) from `process.argv[2]`, reconstructs [`RollupOptions`](https://rollupjs.org/javascript-api/#rollup-rollup), runs it, writes a JSON report to [`job.reportPath`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/rollup/worker/#api-RollupBuildDescriptor-prop-reportPath), and exits. V8 keeps the pages a Rollup run freed even after a garbage collection, so only the process exit returns them, and the build stays bounded across a library with many entries.

[`runRollupWorkerJob`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/rollup/worker/#api-runRollupWorkerJob) runs the same descriptor in the current process, without that isolation.
