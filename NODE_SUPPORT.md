# Node.js Support

<!-- Generated from node-support.json and each package's manifest. Regenerate it with "npx hf run tool-pipeline:node-support --write" rather than editing it by hand. -->

hyperfrontend supports the Long Term Support lines of Node.js that the Node.js project still maintains, and no others. A line that has reached end of life gets no more security releases, so a package that still promised to run there would be asking the people who install it to stay on a runtime with known vulnerabilities that nobody patches.

## The Policy

- A package that runs on Node.js declares its floor, the `engines.node` of its manifest, on the oldest line Node.js still maintains, at the newest release that line had on the day the floor was set.
- A package that needs a newer line declares that line instead, by the same rule.
- A package that imports nothing of Node.js keeps the floor it was first published with. No Node.js release patches anything in it, so its floor says only which JavaScript engine its output needs, and every pull request still loads it on that release.
- A package never declares a floor below the floor of a hyperfrontend package it depends on.
- The floor rises once a year, when the oldest line reaches end of life. The rise is a breaking change: a major version of every package it reaches, and a minor version of one that is still below 1.0.

The floor is the lowest release a package is tested on, not the release to stay on. Run the newest release of your line, which carries its latest security fixes.

## Supported Lines

| Line | Long Term Support since | End of life | Lowest release accepted |
| --- | --- | --- | --- |
| Node.js 22 | 2024-10-29 | 2027-04-30 | `22.24.0` |
| Node.js 24 | 2025-10-28 | 2028-04-30 | `24.24.0` |
| Node.js 26 | 2026-10-28 | 2029-04-30 | `26.15.0` |

The days are the Node.js project's own, copied from its [release schedule](https://github.com/nodejs/Release#release-schedule).

## The Next Rise

The floor is `>=22.24.0`, on Node.js 22, which reaches end of life on 2027-04-30. From that day the packages that declare it move to Node.js 24, at the newest release that line has on that day.

## Packages That Run on Node.js

| Package | Floor | Why it runs on Node.js |
| --- | --- | --- |
| `@hyperfrontend/builder` | `>=22.24.0` | Imports Node.js built-ins |
| `@hyperfrontend/cryptography` | `>=22.24.0` | Imports Node.js built-ins |
| `@hyperfrontend/features` | `>=22.24.0` | Declares a command |
| `@hyperfrontend/forge` | `>=22.24.0` | Imports Node.js built-ins |
| `@hyperfrontend/linter` | `>=24.24.0` | Declares a command |
| `@hyperfrontend/network-protocol` | `>=22.24.0` | Depends on `@hyperfrontend/cryptography` |
| `@hyperfrontend/nexus` | `>=22.24.0` | Depends on `@hyperfrontend/network-protocol` |
| `@hyperfrontend/project-scope` | `>=22.24.0` | Imports Node.js built-ins |
| `@hyperfrontend/questions` | `>=22.24.0` | Imports Node.js built-ins |
| `@hyperfrontend/server` | `>=22.24.0` | Imports Node.js built-ins |
| `@hyperfrontend/testing` | `>=22.24.0` | Imports Node.js built-ins |
| `@hyperfrontend/versioning` | `>=22.24.0` | Declares a command |
| `@hyperfrontend/workspace` | `>=24.24.0` | Declares a command |

## Packages That Run Anywhere JavaScript Does

| Package | Floor |
| --- | --- |
| `@hyperfrontend/data-utils` | `>=18.0.0` |
| `@hyperfrontend/function-utils` | `>=18.0.0` |
| `@hyperfrontend/immutable-api-utils` | `>=18.0.0` |
| `@hyperfrontend/json-utils` | `>=18.0.0` |
| `@hyperfrontend/list-utils` | `>=18.0.0` |
| `@hyperfrontend/logging` | `>=18.0.0` |
| `@hyperfrontend/random-generator-utils` | `>=18.0.0` |
| `@hyperfrontend/state-machine` | `>=18.0.0` |
| `@hyperfrontend/string-utils` | `>=18.0.0` |
| `@hyperfrontend/time-utils` | `>=18.0.0` |
| `@hyperfrontend/ui-utils` | `>=18.0.0` |

## How the Policy Is Held

- Every pull request, every push to `main` and a weekly run hold each floor above against the supported lines. A line within thirty days of its end of life raises a warning, and from the day it ends the run fails until the floor has moved.
- The same runs compare the days on this page with the Node.js release schedule, so a day the Node.js project moves does not go unnoticed.
- Every entry point of every package is loaded on the exact release its floor names, on every pull request that reaches the package.
- Every application of this repository that declares a Node.js range, its demonstrations included, is held to the same lines and the same lowest releases, and is deployed on the pinned release.
- The services and sites of this repository, its continuous integration and its development container all run one pinned release of Node.js. The pin may lack a security release of its line for at most fourteen days.
