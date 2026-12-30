# worker

Entry script of the child process that embeds a SEA blob into a copy of the Node binary, started by [`dispatchInjectWorker`](https://www.hyperfrontend.dev/docs/libraries/builder/bin/native/#api-dispatchInjectWorker).

The worker reads its [`InjectWorkerJob`](https://www.hyperfrontend.dev/docs/libraries/builder/bin/native/worker/#api-InjectWorkerJob) as JSON from `process.argv[2]`, clones the host binary, injects the blob with [postject](https://github.com/nodejs/postject), writes a JSON report to [`job.reportPath`](https://www.hyperfrontend.dev/docs/libraries/builder/bin/native/worker/#api-InjectWorkerJob-prop-reportPath) and exits. Postject holds the whole host binary in memory while it rewrites it, so running it in a child process returns that buffer, as large as the Node binary itself, to the system when the child exits instead of leaving it in the build's own resident memory.

[`runInjectWorkerJob`](https://www.hyperfrontend.dev/docs/libraries/builder/bin/native/worker/#api-runInjectWorkerJob) runs the same job in the current process, without that isolation.
