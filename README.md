<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/"><img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?theme=dark" alt="Build status of the main branch"></a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/"><img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?theme=dark" alt="Test coverage"></a>
  <a href="LICENSE.md"><img src="https://stats.hyperfrontend.dev/v1/repository/badges/license.svg?theme=dark" alt="MIT license"></a>
</p>

<p align="center">
  <a href="https://devhunt.org/tool/hyperfrontend" title="hyperfrontend on DevHunt"><img width="200" src="https://devhunt.org/badge/hyperfrontend.svg" alt="hyperfrontend: #1 Dev Tool of the Week on DevHunt"></a>
</p>

<!-- README-CARDS:HERO:START -->
<p align="center"><a href="https://www.hyperfrontend.dev"><img align="top" width="99.2840%" src="https://raw.githubusercontent.com/AndrewRedican/hyperfrontend/main/assets/media/readme/hero.webp" alt="HyperFrontend. Build on your own terms. Own how your code is built, where it lives and how your applications come together. The HyperFrontend cube, one product on each face: Workspace (Monorepos), Forge (Git hosting), Features (Micro-frontends)."></a></p>
<!-- README-CARDS:HERO:END -->

<!-- README-CARDS:PRODUCTS:START -->
<p align="center"><a href="https://www.hyperfrontend.dev/products/workspace/"><img align="top" width="59.1885%" src="https://raw.githubusercontent.com/AndrewRedican/hyperfrontend/main/assets/media/readme/workspace-pitch.webp" alt="Workspace (Monorepos). No more “Every test, for a one-line change.” Only what the change reaches. And why. Its model: your change, import graph, affected tasks. Why Workspace."></a><a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/"><img align="top" width="40.0955%" src="https://raw.githubusercontent.com/AndrewRedican/hyperfrontend/main/assets/media/readme/workspace-proof.webp" alt="Running now: Every package here ships through it. Commit: npx hf hooks run pre-push. Select: npx hf affected -t test. Check: npx hf run-many -t build. Release: npx hf run my-lib:version. The runs on main."></a><br><a href="https://www.hyperfrontend.dev/products/forge/"><img align="top" width="59.1885%" src="https://raw.githubusercontent.com/AndrewRedican/hyperfrontend/main/assets/media/readme/forge-pitch.webp" alt="Forge (Git hosting). No more “Your host goes down. Your work stops.” Serve it yourself. Mirror it where you need it. Its model: git clients, your server, other hosts. Why Forge."></a><a href="https://git.hyperfrontend.dev/hyperfrontend/hyperfrontend"><img align="top" width="40.0955%" src="https://raw.githubusercontent.com/AndrewRedican/hyperfrontend/main/assets/media/readme/forge-proof.webp" alt="Running now: git.hyperfrontend.dev serves this repository. This repository, served by Forge and kept in step with its GitHub copy. Open the mirror."></a><br><a href="https://www.hyperfrontend.dev/products/features/"><img align="top" width="59.1885%" src="https://raw.githubusercontent.com/AndrewRedican/hyperfrontend/main/assets/media/readme/features-pitch.webp" alt="Features (Micro-frontends). No more “One release. Every team waits.” Each app ships alone. One contract joins them. Its model: host page, typed contract, any framework. Why Features."></a><a href="https://www.hyperfrontend.dev/demos/koi-pond/"><img align="top" width="40.0955%" src="https://raw.githubusercontent.com/AndrewRedican/hyperfrontend/main/assets/media/readme/features-proof.webp" alt="Running now: 8 frameworks, one pond, live. Koi Pond: Eight separately deployed framework apps composed into one continuous scene. Open the demo."></a></p>
<!-- README-CARDS:PRODUCTS:END -->

## Find your way in

<!-- README-CARDS:START:START -->
<p align="center"><a href="https://www.hyperfrontend.dev/docs/"><img align="top" width="24.8210%" src="https://raw.githubusercontent.com/AndrewRedican/hyperfrontend/main/assets/media/readme/start-docs.webp" alt="Documentation: concepts and every API"></a><a href="https://www.hyperfrontend.dev/docs/guides/"><img align="top" width="24.8210%" src="https://raw.githubusercontent.com/AndrewRedican/hyperfrontend/main/assets/media/readme/start-guides.webp" alt="Guides: tested, step by step"></a><a href="https://www.hyperfrontend.dev/docs/libraries/"><img align="top" width="24.8210%" src="https://raw.githubusercontent.com/AndrewRedican/hyperfrontend/main/assets/media/readme/start-libraries.webp" alt="Libraries: take one part on its own"></a><a href="https://www.hyperfrontend.dev/demos/"><img align="top" width="24.8210%" src="https://raw.githubusercontent.com/AndrewRedican/hyperfrontend/main/assets/media/readme/start-demos.webp" alt="Demos: live in your browser"></a></p>
<!-- README-CARDS:START:END -->

## Packages

Every product is made from focused libraries, and each library is published and documented on its own.

<details>
<summary>Every published package</summary>

| npm                                                                                                                           | What it does                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [@hyperfrontend/features](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/features)                             | The SDK, CLI and dev server: embed another team's app over a typed, supervised channel · [docs](https://www.hyperfrontend.dev/docs/libraries/features/)                                                      |
| [@hyperfrontend/nexus](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/nexus)                                   | Contract-validated messaging between windows, frames and workers, over a real handshake · [docs](https://www.hyperfrontend.dev/docs/libraries/nexus/)                                                        |
| [@hyperfrontend/network-protocol](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/network-protocol)             | A session-keyed, replay-proof envelope for cross-window messages, on any transport · [docs](https://www.hyperfrontend.dev/docs/libraries/network-protocol/)                                                  |
| [@hyperfrontend/builder](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/builder)                               | Bundles a TypeScript library into ESM, CJS, IIFE and UMD, and writes the manifest that ships with it · [docs](https://www.hyperfrontend.dev/docs/libraries/builder/)                                         |
| [@hyperfrontend/versioning](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/versioning)                         | From conventional commits to the bump, the version and the changelog entry · [docs](https://www.hyperfrontend.dev/docs/libraries/versioning/)                                                                |
| [@hyperfrontend/project-scope](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/project-scope)                   | Reads a repository it has never seen, scores what it finds, and stages writes until you commit them · [docs](https://www.hyperfrontend.dev/docs/libraries/project-scope/)                                    |
| [@hyperfrontend/questions](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/questions)                           | Terminal prompts that return a value, never an exception · [docs](https://www.hyperfrontend.dev/docs/libraries/questions/)                                                                                   |
| [@hyperfrontend/testing](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/testing)                               | Jest-style describe, it, expect and jest on Node's built-in test runner, with module mocks, fake timers, an optional DOM and a coverage gate · [docs](https://www.hyperfrontend.dev/docs/libraries/testing/) |
| [@hyperfrontend/linter](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/linter)                                 | A linter for TypeScript, JavaScript, JSX, JSON and Markdown with its own parsers and no external runtime packages · [docs](https://www.hyperfrontend.dev/docs/libraries/linter/)                             |
| [@hyperfrontend/workspace](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/workspace)                           | Workspace graph, task runner and generators behind the hf command line · [docs](https://www.hyperfrontend.dev/docs/libraries/workspace/)                                                                     |
| [@hyperfrontend/forge](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/forge)                                   | Host your own Git repositories, control who has access, and mirror them to GitHub or any other host · [docs](https://www.hyperfrontend.dev/docs/libraries/forge/)                                            |
| [@hyperfrontend/json-utils](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/utils/json)                         | JSON Schema validation that reports every violation at once, with the pointer that found it · [docs](https://www.hyperfrontend.dev/docs/libraries/utils/json/)                                               |
| [@hyperfrontend/ui-utils](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/utils/ui)                             | DOM utilities that hand back their own teardown: styles, gestures, element lifecycle, colour · [docs](https://www.hyperfrontend.dev/docs/libraries/utils/ui/)                                                |
| [@hyperfrontend/immutable-api-utils](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/utils/immutable-api)       | Built-ins captured before untrusted code runs, and objects nothing can tamper with after · [docs](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/)                                         |
| [@hyperfrontend/state-machine](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/state-machine)                   | The lifecycle of an async operation as a store, with the states a lone isLoading cannot tell apart · [docs](https://www.hyperfrontend.dev/docs/libraries/state-machine/)                                     |
| [@hyperfrontend/logging](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/logging)                               | Levelled logging over any sink, with channels and timers · [docs](https://www.hyperfrontend.dev/docs/libraries/logging/)                                                                                     |
| [@hyperfrontend/cryptography](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/cryptography)                     | Password and key encryption with one call, the same in the browser and in Node.js · [docs](https://www.hyperfrontend.dev/docs/libraries/cryptography/)                                                       |
| [@hyperfrontend/server](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/server)                                 | Build Node.js HTTP services that start, stop and fail cleanly, with sign-in, storage and scheduled jobs built in · [docs](https://www.hyperfrontend.dev/docs/libraries/server/)                              |
| [@hyperfrontend/data-utils](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/utils/data)                         | Walk, compare and repair data structures, circular references included · [docs](https://www.hyperfrontend.dev/docs/libraries/utils/data/)                                                                    |
| [@hyperfrontend/time-utils](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/utils/time)                         | Timers that can be paused and resumed, intervals, and time normalisation · [docs](https://www.hyperfrontend.dev/docs/libraries/utils/time/)                                                                  |
| [@hyperfrontend/random-generator-utils](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/utils/random-generator) | Seeded, reproducible random draws from real distributions, plus UUIDs · [docs](https://www.hyperfrontend.dev/docs/libraries/utils/random-generator/)                                                         |
| [@hyperfrontend/string-utils](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/utils/string)                     | Base64 and friends that encode UTF-8 first, identical in the browser and in Node.js · [docs](https://www.hyperfrontend.dev/docs/libraries/utils/string/)                                                     |
| [@hyperfrontend/list-utils](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/utils/list)                         | FIFO and LIFO lists of objects held by reference, with the filtering and iteration to match · [docs](https://www.hyperfrontend.dev/docs/libraries/utils/list/)                                               |
| [@hyperfrontend/function-utils](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/utils/function)                 | Wrappers that change what a call does without changing what it looks like · [docs](https://www.hyperfrontend.dev/docs/libraries/utils/function/)                                                             |

</details>

## Get involved

<!-- README-CARDS:INVOLVE:START -->
<p align="center"><a href="https://www.hyperfrontend.dev/support/"><img align="top" width="24.8210%" src="https://raw.githubusercontent.com/AndrewRedican/hyperfrontend/main/assets/media/readme/involve-question.webp" alt="Ask: write to the project"></a><a href="https://github.com/AndrewRedican/hyperfrontend/issues/new/choose"><img align="top" width="24.8210%" src="https://raw.githubusercontent.com/AndrewRedican/hyperfrontend/main/assets/media/readme/involve-idea.webp" alt="Suggest: a feature or a guide"></a><a href="https://github.com/AndrewRedican/hyperfrontend/issues/new?template=bug_report.md"><img align="top" width="24.8210%" src="https://raw.githubusercontent.com/AndrewRedican/hyperfrontend/main/assets/media/readme/involve-bug.webp" alt="Report: something that is wrong"></a><a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/CONTRIBUTING.md"><img align="top" width="24.8210%" src="https://raw.githubusercontent.com/AndrewRedican/hyperfrontend/main/assets/media/readme/involve-contribute.webp" alt="Contribute: set up and send a change"></a></p>
<!-- README-CARDS:INVOLVE:END -->

Report a vulnerability through the [security policy](SECURITY.md), never through a public issue. Every contributor signs the [Contributor License Agreement](CONTRIBUTING.md#contributor-license-agreement-cla), and [REGARDING_AI.md](REGARDING_AI.md) describes how AI tooling is used here. To support the work, star the repository or see [FUNDING.md](FUNDING.md).

## Documentation

- [Architecture](ARCHITECTURE.md): how the products and the focused libraries fit together
- [Library compatibility](LIBRARY_COMPATIBILITY.md): where every package runs and what it publishes, generated from the manifests
- [Node.js support](NODE_SUPPORT.md): which Node.js releases the packages support, when the floor rises, and how the policy is held
- [Manifesto](MANIFESTO.md): why this exists, where it is going, and what it will not build
- [Articles](https://www.hyperfrontend.dev/articles/), with an [Atom feed](https://www.hyperfrontend.dev/feed.xml)
- [Acknowledgments](ACKNOWLEDGMENTS.md): the humans behind the code

## Contributors

<!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->

[![All Contributors](https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg?theme=dark)](#contributors)

<!-- ALL-CONTRIBUTORS-BADGE:END -->

<!-- ALL-CONTRIBUTORS-LIST:START - Do not remove or modify this section -->
<!-- prettier-ignore-start -->
<!-- markdownlint-disable -->
<table>
  <tbody>
    <tr>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/AndrewRedican"><img src="https://github.com/AndrewRedican.png?s=100" width="100px;" alt="Andrew Redican"/><br /><sub><b>Andrew Redican</b></sub></a><br /><a href="https://github.com/AndrewRedican/hyperfrontend/commits?author=AndrewRedican" title="Code">💻</a> <a href="https://github.com/AndrewRedican/hyperfrontend/commits?author=AndrewRedican" title="Documentation">📖</a> <a href="#infra-AndrewRedican" title="Infrastructure (Hosting, Build-Tools, etc)">🚇</a> <a href="#maintenance-AndrewRedican" title="Maintenance">🚧</a> <a href="#projectManagement-AndrewRedican" title="Project Management">📆</a> <a href="#ideas-AndrewRedican" title="Ideas, Planning, & Feedback">🤔</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/bbsmithy"><img src="https://github.com/bbsmithy.png?s=100" width="100px;" alt="Brian Smith"/><br /><sub><b>Brian Smith</b></sub></a><br /><a href="#ideas-bbsmithy" title="Ideas, Planning, & Feedback">🤔</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/trackoor"><img src="https://github.com/trackoor.png?s=100" width="100px;" alt="trackoor"/><br /><sub><b>trackoor</b></sub></a><br /><a href="https://github.com/AndrewRedican/hyperfrontend/issues?q=author%3Atrackoor" title="Bug reports">🐛</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://ucsbplse.github.io/"><img src="https://github.com/UCSB-PLSE.png?s=100" width="100px;" alt="PLSE Group at UCSB"/><br /><sub><b>PLSE Group at UCSB</b></sub></a><br /><a href="https://github.com/AndrewRedican/hyperfrontend/issues/201" title="Research">🔬</a></td>
    </tr>
  </tbody>
</table>

<!-- markdownlint-restore -->
<!-- prettier-ignore-end -->

<!-- ALL-CONTRIBUTORS-LIST:END -->

This project follows the [all-contributors](https://allcontributors.org) specification. Contributions of any kind are welcome.

## License

[MIT](LICENSE.md)
