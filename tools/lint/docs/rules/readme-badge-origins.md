# readme-badge-origins

Require every badge a README or `FUNDING.md` shows to come from the repository's own services.

## Rule Details

The repository draws its badges itself: the build and coverage badges on `https://runs.hyperfrontend.dev`, the package and repository badges on `https://stats.hyperfrontend.dev`, both listed in `tools/package/src/readme/badges.ts`. A badge from a third-party service is slow behind GitHub's image proxy, can answer with an error, and says what that service measured rather than what the repository did. This rule keeps such a badge from coming back unnoticed.

An image is a badge when:

- it is served by a known badge service: `img.shields.io`, `codecov.io`, `badgen.net`, `bundlephobia.com` or `packagephobia.com`; or
- its path ends in `.svg` and it is served neither by the repository's own assets (a file page or a file's bytes on the repository's host, or `www.hyperfrontend.dev`) nor by one of the two services.

Every such badge must come from one of the two services, unless its address starts with a prefix the `exceptions` option lists. The option takes address prefixes rather than hosts, so an exception never opens a whole host.

Markdown images and HTML `src` and `srcset` are read alike, every candidate of a `srcset` included. Where a badge stands does not matter, so a badge moved out of the opening block is still reported. References inside fenced code blocks are ignored.

The docs site strips badge blocks from the READMEs it renders by the hosts in its `BADGE_HOSTS` array, and it cannot import the description of the badges. When the workspace's own README is linted, the rule reads the file the `badgeHostsFile` option names, without running it, and reports a missing `BADGE_HOSTS` array, an element that is not a string literal, or a service whose host the array lacks, so the two lists cannot drift apart.

### Examples of incorrect code

```markdown
<img src="https://img.shields.io/npm/v/@hyperfrontend/nexus" alt="npm version">
<img src="https://codecov.io/gh/AndrewRedican/hyperfrontend/graph/badge.svg" alt="Coverage">
<img src="https://badges.example/build.svg" alt="Build">
```

### Examples of correct code

```markdown
<img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/version.svg" alt="npm version">
<img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-nexus" alt="Coverage">
<img src="https://www.hyperfrontend.dev/media/nexus/banner.svg" alt="Nexus">
```

## Options

| Option           | Type       | Description                                                                                        |
| ---------------- | ---------- | -------------------------------------------------------------------------------------------------- |
| `exceptions`     | `string[]` | Address prefixes whose images may come from anywhere.                                              |
| `badgeHostsFile` | `string`   | The workspace-relative file holding the docs site's `BADGE_HOSTS`, read with the workspace README. |

```js
'workspace/readme-badge-origins': [
  'error',
  {
    exceptions: ['https://devhunt.org/badge/', 'https://raw.githubusercontent.com/all-contributors/all-contributors-cli/'],
    badgeHostsFile: 'apps/docs-site/src/lib/content.ts',
  },
]
```

## When Not To Use It

- In a repository that shows badges from a third-party service on purpose

## Related Rules

- [lib-readme-structure](./lib-readme-structure.md) - Requires each badge of a library README, naming the README's own project and package
- [readme-media-asset](./readme-media-asset.md) - Holds README media to the site's own assets
