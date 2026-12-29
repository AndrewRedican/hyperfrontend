# parse

Parses semver versions and npm-style ranges into objects, with variants that report failure as a result or throw, and a coercer for loose input like 1.2.

`parseVersion(input)` reads a full major.minor.patch version with optional prerelease and build identifiers, tolerating surrounding whitespace and a leading `v` or `=`, and returns a [`ParseVersionResult`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/parse/#api-ParseVersionResult) that reports a failure instead of throwing; [`parseVersionStrict`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/parse/#api-parseVersionStrict) applies the same rules and returns the [`SemVer`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/models/#api-SemVer) itself, throwing on input it cannot read. [`coerceVersion`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/parse/#api-coerceVersion) pulls a version out of looser input such as `"v1"`, `"1.2"` or `"1.2.3.4"`, and returns `null` when there is none.

[`parseRange`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/parse/#api-parseRange) and [`parseRangeStrict`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/parse/#api-parseRangeStrict) are the same pair for range syntax (`^1.2.0`, `~1.2`, `18 || 20`, `>=1.0.0 <2.0.0`, `1.0.0 - 2`), read the way npm reads it:

- A part left out, or written as `x` or `*`, stands for every value it could take: `18` admits all of 18, and `>1.2` starts at 1.3.0.
- A caret holds the leftmost part that is not zero: `^1.2.3` stops before 2.0.0, `^0.2.3` before 0.3.0.
- An upper bound the parser writes is the lowest prerelease of the version it stops before: `^1.2.0` reads as `>=1.2.0 <2.0.0-0`, so no prerelease of 2.0.0 gets in.
