# worker

Entry script of the child process that bundles one dependency in one format for the dependency pre-pass, started by [`runPrePass`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/dependencies/#api-runPrePass).

The worker reads a serializable [`PrePassWorkerJob`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/dependencies/worker/#api-PrePassWorkerJob) from `process.argv[2]` and bundles one dependency, from npm or from a workspace package's source, as JavaScript or as declarations. It writes a JSON report to [`job.reportPath`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/dependencies/worker/#api-PrePassWorkerJob-prop-reportPath) and exits, so each dependency is bundled in a fresh heap.

[`runPrePassWorkerJob`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/dependencies/worker/#api-runPrePassWorkerJob) runs the same job in the current process, without that isolation.
