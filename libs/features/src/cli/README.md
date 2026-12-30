# CLI

Programmatic entry point for the hyperfrontend features CLI: the [`init`](https://www.hyperfrontend.dev/docs/libraries/features/cli/#api-runInit), [`build`](https://www.hyperfrontend.dev/docs/libraries/features/cli/#api-runBuild), [`dev`](https://www.hyperfrontend.dev/docs/libraries/features/cli/#api-runDev), and [`serve`](https://www.hyperfrontend.dev/docs/libraries/features/cli/#api-runServe) commands behind the `hf` bin.

```ts
import { runFeaturesCli } from '@hyperfrontend/features/cli'

const code = await runFeaturesCli({
  argv: process.argv.slice(2),
  cwd: process.cwd(),
  stdout: process.stdout,
  stderr: process.stderr,
})
```

## Commands

| Command                                                                            | Purpose                                                                                                                                  |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| [`init`](https://www.hyperfrontend.dev/docs/libraries/features/cli/#api-runInit)   | Scaffolds the glue module, config, and contract types, then wires the entry import idempotently.                                         |
| [`build`](https://www.hyperfrontend.dev/docs/libraries/features/cli/#api-runBuild) | Resolves `feature.config.*`, generates the shell package, bundles it, packs a publishable tarball, and replaces `--out` with the result. |
| [`dev`](https://www.hyperfrontend.dev/docs/libraries/features/cli/#api-runDev)     | Resolves `hf-dev.config.*` and starts the dev server: one static server per app plus the debug UI.                                       |
| [`serve`](https://www.hyperfrontend.dev/docs/libraries/features/cli/#api-runServe) | Resolves `hf-serve.config.*` and serves a built site for production: compression, ETags, and header rules.                               |

The `hf` name is shared. [`@hyperfrontend/workspace`](https://github.com/AndrewRedican/hyperfrontend/tree/main/libs/workspace) publishes an `hf` executable too, and npm links only one of the two. Each command line passes a command it does not own to the other when the other is installed, so `npx hf build` and `npx hf run lib-a:test` both work whichever was linked. The workspace commands need Node.js 24 or later: on an older release they are refused with a message, and the four commands above keep working.

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/features/cli/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/hf-serve/hero.gif" alt="A terminal in a checkout project: npx hf build --protocol v4 prints the path of the built shell and the name of the packed tarball; npx hf serve --root dist announces the served root at http://localhost:4284/ and then logs three GET requests, each with a 200 status">
  </a>
</p>

## Config resolution

`feature.config.*`, `hf-dev.config.*` and `hf-serve.config.*` may be JSON, JavaScript or TypeScript. Every scalar key of `feature.config.*` has a matching flag (`--name`, `--version`, `--protocol`, `--out`, `--url`), and an object is passed as a path (`--contract`, `--config`). Flags override the file, and the file overrides the defaults. `--ci` or `--yes` runs without prompts and fails on any required key left unresolved.

A TypeScript config or contract relies on the runtime stripping its types, so it is limited to erasable syntax (no enums, namespaces or parameter properties).

`--out` may point anywhere, but [`build`](https://www.hyperfrontend.dev/docs/libraries/features/cli/#api-runBuild) replaces it whole, so it must be a directory that does not exist yet, is empty, or holds a shell an earlier build wrote. The project directory, its ancestors and any directory holding other files are refused before the build starts, so a stray flag can never empty a source tree.

Every build also writes `hf-release.json` into the package, which lists each of its other files by size and SHA-256, so an installed copy can be checked byte for byte against what was packed.

[`serve`](https://www.hyperfrontend.dev/docs/libraries/features/cli/#api-runServe) needs no config at all; how it selects an `hf-serve.config.*` when one exists, and what the file declares, is described with the [production server](https://www.hyperfrontend.dev/docs/libraries/features/server/#production-serving).

The optional [`display`](https://www.hyperfrontend.dev/docs/libraries/features/#api-FeatureConfig-prop-display) key declares the display modes the feature supports, the first being its default, and their default sizes. The build checks it and bakes it into the shell, which carries only those modes:

```jsonc
{
  "display": {
    "modes": ["embedded", "dialog"],
    "embedded": { "width": 320, "height": 240 }, // optional fixed footprint; omit to fill the container
    "dialog": {
      "width": 480,
      "height": 360,
      "position": "center",
      "backdrop": "close",
    },
    "closeOnEscape": true,
  },
}
```
