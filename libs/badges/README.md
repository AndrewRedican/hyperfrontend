# @hyperfrontend/badges

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-badges" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-badges" alt="Coverage">
  </a>
</p>

Draws this repository's flat-square badges for the services that serve them, and holds the size report's format.

The library is never published. The run-state and statistics services bundle it to draw every README badge from values they already hold, so a badge answers from memory and never draws text taken from a request.

## What it draws

- **Badges**: build, coverage, version, monthly downloads, licence, Node.js floor, tree-shakeable, isomorphic, size, unpacked size, stars and contributors, each in a library README's look and in the root README's dark one.
- **One look**: 20 units high, two flat parts, Verdana at 11 units measured from the font's own advance widths, with GitHub's mark on the build badge, npm's on the dark version badge and Node.js's on the Node.js floor badge.
- **Values checked before drawing**: a version, licence, Node.js range or count from outside is drawn only in its expected shape, escaped, and shown as `invalid` otherwise.

## Usage

```typescript
import { coverageBadge } from '@hyperfrontend/badges'

const image = coverageBadge({ covered: 9839, total: 10000 }, 'plain')
// an SVG reading "coverage: 98.3%" on green
```

## Part of hyperfrontend

This library is part of the [hyperfrontend](https://github.com/AndrewRedican/hyperfrontend) monorepo.

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
