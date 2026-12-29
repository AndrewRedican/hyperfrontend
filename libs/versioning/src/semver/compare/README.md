# compare

Orders semantic versions, tests them against npm-style ranges, and picks the highest or lowest version that satisfies a range.

Ordering follows semver precedence: build metadata is ignored, a prerelease sorts below its release, and prerelease identifiers compare numerically when both are numbers and as text otherwise, so `1.0.0-alpha.2` sorts below `1.0.0-alpha.10`. [`sort`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/compare/#api-sort) and [`sortDescending`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/compare/#api-sortDescending) return a new array; [`max`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/compare/#api-max) and [`min`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/compare/#api-min) answer `null` for an empty list.

Range membership follows npm's prerelease rule: a prerelease version only satisfies a comparator set that names a prerelease of the same major.minor.patch, so `1.1.0-beta.1` does not satisfy `^1.0.0` or `*` while `1.0.0-alpha.7` satisfies `>=1.0.0-alpha.6`. [`maxSatisfying`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/compare/#api-maxSatisfying) and [`minSatisfying`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/compare/#api-minSatisfying) apply the same rule, so a prerelease is never picked for a range that does not ask for one.
