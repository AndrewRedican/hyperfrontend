# memory

Track heap and RSS across long-running build phases with an opt-in memory monitor, and yield to the event loop between phases with `recover()`.

`recover()` waits one macrotask, so pending callbacks run before the next phase starts, then runs a garbage collection when Node.js was started with `--expose-gc`; without that flag it only yields. [`build`](https://www.hyperfrontend.dev/docs/libraries/builder/#api-build) calls it between phases whether or not the monitor is on, and turns the monitor on with [`memoryMonitor`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-BuildConfig-prop-memoryMonitor).
