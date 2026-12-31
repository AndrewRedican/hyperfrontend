# @hyperfrontend/questions

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-questions" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-questions" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/questions">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/questions/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/questions/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/questions/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <!-- ALL-CONTRIBUTORS-BADGE:END -->
  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/questions/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/questions">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/questions/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/AndrewRedican/hyperfrontend">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/questions/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/questions/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/questions/tree-shaking.svg" alt="Tree Shakeable">
  </a>
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/questions/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/questions-prompt/hero.gif" alt="A multiselect prompt being programmed on the left and answered on the right, ending in a submitted result object">
  </a>
</p>

Composable terminal prompts that resolve to a submitted or cancelled outcome, so Ctrl+C is a value you branch on instead of an exception to catch.

👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/questions/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/questions/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Fquestions)

## What is @hyperfrontend/questions?

Four interactive prompts for Node.js command-line tools: free text, yes or no, one choice from a list, and several choices from a list. Each is an async function that takes a config object and resolves to the same outcome type.

It is for CLIs that ask a handful of questions, such as a setup wizard or a release script.

### Key Features

- **[One outcome for every prompt](https://www.hyperfrontend.dev/docs/guides/build-a-setup-wizard-for-your-cli/#handle-a-cancelled-session-once)**: a single helper handles Ctrl+C for a whole wizard
- **[Testable without a terminal](https://www.hyperfrontend.dev/docs/guides/test-interactive-prompts-without-a-terminal/)**: give a prompt two streams, type into one and await the answer
- **End of input cancels**: a stream that closes resolves the waiting prompt as cancelled instead of leaving it hanging
- **No runtime dependencies**: the published package installs nothing else
- **Type-to-filter**: a searchable select or multiselect narrows its list as the user types
- **Paste-safe**: pasted text is sanitized, and on a terminal a pasted newline never submits the answer
- **Resize-aware**: prompts wrap to the terminal width and repaint on resize without losing what was typed
- **Terminal restored**: raw mode is given back when a prompt closes, whether it was answered or cancelled

## Why Use @hyperfrontend/questions?

Prompt libraries commonly report Ctrl+C by rejecting the promise, or by returning a sentinel you have to remember to test for. Here cancellation is one branch of the type every prompt resolves to, so the compiler shows it to you, and the answer is typed only once you have checked for it. The trade-off is scope: four prompt kinds for Node.js terminals, without the wider widget sets of larger prompt libraries.

## Installation

```bash
npm install @hyperfrontend/questions
```

## Quick Start

```typescript
import { PromptResult, select, text } from '@hyperfrontend/questions'

const name = await text({
  message: 'Service name:',
  validate: (value) => (/^[a-z][a-z0-9-]*$/.test(value) ? undefined : 'Lowercase letters, digits and dashes'),
})
if (name.result === PromptResult.Cancelled) process.exit(130)

const runtime = await select({
  message: 'Runtime:',
  choices: [
    { label: 'node', value: 'node', hint: 'long-running process' },
    { label: 'edge', value: 'edge', hint: 'no filesystem' },
  ],
})
if (runtime.result === PromptResult.Submitted) {
  console.log(`${name.value} runs on ${runtime.value}`)
}
```

Save it as `setup.ts` and run `node setup.ts`. An invalid name shows the message and keeps asking. Past the early exit, TypeScript knows the name is a string.

## API Overview

Four prompts, one shape. [`text`](https://www.hyperfrontend.dev/docs/libraries/questions/#api-text), [`confirm`](https://www.hyperfrontend.dev/docs/libraries/questions/#api-confirm), [`select`](https://www.hyperfrontend.dev/docs/libraries/questions/#api-select) and [`multiselect`](https://www.hyperfrontend.dev/docs/libraries/questions/#api-multiselect) each take a config object and resolve to the same discriminated union, so the code that reads an answer is the same code whichever question asked it:

```typescript
type PromptOutcome<T> = { result: 'submitted'; value: T } | { result: 'cancelled'; value: undefined }
```

[`PromptResult`](https://www.hyperfrontend.dev/docs/libraries/questions/#api-PromptResult) names the two results. [`style`](https://www.hyperfrontend.dev/docs/libraries/questions/#api-style) is the ANSI colour helper the prompts use on their own labels, exposed so yours can match. Every config also accepts [`input`](https://www.hyperfrontend.dev/docs/libraries/questions/#api-PromptConfig-prop-input) and [`output`](https://www.hyperfrontend.dev/docs/libraries/questions/#api-PromptConfig-prop-output) streams in place of stdin and stdout.

Every config, option and outcome type is in the [API reference](https://www.hyperfrontend.dev/docs/libraries/questions/#api-reference).

## Compatibility

<!-- hf:media start id="runtimes" scene="runtimes-questions" asset="runtimes" docs="#compatibility" alt="Runs in Node.js 22 or later; not a target for evergreen browsers and web workers" -->

| Environment     | Supported |
| --------------- | :-------: |
| Node.js >= 22   |    ✅     |
| Modern Browsers |    ❌     |
| Web Workers     |    ❌     |

<!-- hf:media end -->

| Operating System | Supported |
| ---------------- | :-------: |
| Linux            |    ✅     |
| macOS            |    ✅     |
| Windows          |    ✅     |

Prompts run on a TTY and on plain streams, so piped input and tests can answer them. Display width is counted in code points, so east-asian double-width characters can misalign a frame.

The Node.js floor follows the [Node.js support policy](https://www.hyperfrontend.dev/docs/node-support/).

### Output Formats

| Format | File        | Tree-Shakeable |
| ------ | ----------- | :------------: |
| ESM    | `index.mjs` |       ✅       |
| CJS    | `index.cjs` |       ❌       |

## Part of hyperfrontend

This library is part of the [hyperfrontend](https://github.com/AndrewRedican/hyperfrontend) monorepo.

The documentation is also published as plain [Markdown](https://www.hyperfrontend.dev/docs/libraries/questions.md), indexed with the rest of the site in [llms.txt](https://www.hyperfrontend.dev/llms.txt).

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
