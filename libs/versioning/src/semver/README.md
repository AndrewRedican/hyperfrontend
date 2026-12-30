# semver

Parses, compares, increments and formats semantic versions, and reads npm-style ranges the way npm does, with no dependency on the semver package.

## Results, not exceptions

[`parseVersion`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/parse/#api-parseVersion) and [`parseRange`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/parse/#api-parseRange) report a malformed input in the result they return, so a version read from a file or a registry can be checked without a `try`. [`parseVersionStrict`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/parse/#api-parseVersionStrict) and [`parseRangeStrict`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/parse/#api-parseRangeStrict) return the value and throw instead, for input you control. [`coerceVersion`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/parse/#api-coerceVersion) reads a version out of looser text such as `v1.2`, and answers `null` when it finds none.

Everything else works on the parsed [`SemVer`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/models/#api-SemVer) and [`Range`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/models/#api-Range) values, which are plain data with readonly fields: [compare](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/compare/) orders versions and tests range membership, [increment](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/increment/) bumps them, and [format](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/format/) writes them back.

```typescript
import { format, increment, maxSatisfying, parseRangeStrict, parseVersion } from '@hyperfrontend/versioning/semver'

const published = ['1.4.0', '1.5.2', '2.0.0-beta.1', 'not-a-version']
  .map(parseVersion)
  .flatMap((result) => (result.success && result.version ? [result.version] : []))

const best = maxSatisfying(published, parseRangeStrict('^1.4.0')) // 1.5.2: the prerelease is not admitted
if (best) format(increment(best, 'minor')) // '1.6.0'
```

The range rules people get wrong are on two pages: how a caret on `0.x` and a partial version expand, on [parse](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/parse/), and when a prerelease satisfies a range, on [compare](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/compare/).
