# build

Detect the build tools a JavaScript or TypeScript project uses, among Webpack, Vite, Rollup, esbuild, Babel, SWC and Parcel, each with a confidence score.

Each tool exposes its `<tool>Detector` plus a `<TOOL>_CONFIG_PATTERNS` constant describing the config-file shapes it recognizes. [`detectBuildTools`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/build/#api-detectBuildTools) runs all detectors and returns the aggregate `BuildToolDetection[]`. Detectors are unopinionated about preferred build tooling: they return what they find and at what confidence; consumers decide what to do with the results.
