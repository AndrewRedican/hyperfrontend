# build

Detect the build tools a JavaScript or TypeScript project uses, among Webpack, Vite, Rollup, esbuild, Babel, SWC and Parcel, each with a confidence score.

[`detectBuildTools`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/build/#api-detectBuildTools) runs them all. A detection names the config file it found, when there is one, in [`configPath`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/build/#api-BuildToolDetection-prop-configPath).
