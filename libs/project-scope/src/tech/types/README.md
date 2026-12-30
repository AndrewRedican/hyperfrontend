# types

Detect how a JavaScript or TypeScript codebase is typed: with TypeScript, with Flow, or with JSDoc annotations in plain JavaScript.

[`detectTypeSystems`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/types/#api-detectTypeSystems) runs them all. Unlike the other detectors, the TypeScript and JSDoc ones read file contents: `tsconfig.json`, and for JSDoc up to three `.js` or `.mjs` files directly in `src/`.
