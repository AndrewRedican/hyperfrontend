# operations

Immutable edits to a [`Changelog`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/models/#api-Changelog): add, release, remove, filter, transform, sort and merge entries, sections and items.

Every operation returns a new changelog and leaves its input as it was. The edits that target one entry are strict by default: [`addEntry`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/operations/#api-addEntry) throws when the version is already present unless told to replace it, [`removeEntry`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/operations/#api-removeEntry) throws when the version is absent unless told not to, and [`releaseUnreleased`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/operations/#api-releaseUnreleased) throws when there is no unreleased entry to turn into a release. The filters never throw on a missing match; [`filterByVersionRange`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/operations/#api-filterByVersionRange) takes an npm-style range such as `>=1.0.0 <2.0.0`, throws only when the range does not parse, and leaves out the unreleased entry and any entry whose version is not semver.

[`mergeChangelogs`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/operations/#api-mergeChangelogs) matches the two changelogs' entries by version and the sections of a shared entry by type. An entry or section present on one side only is kept as it is, and one present on both with identical content is kept once. Where they differ, the three [`MergeOptions`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/operations/#api-MergeOptions) strategies decide, each defaulting to `'union'`:

| Strategy   | Entry (date, compare URL) | Section (heading) | Items                                                                            |
| ---------- | ------------------------- | ----------------- | -------------------------------------------------------------------------------- |
| `'source'` | Source's                  | Source's          | Source's only                                                                    |
| `'target'` | Target's                  | Target's          | Target's only                                                                    |
| `'union'`  | Source's                  | Source's          | Source's, plus each target item not already present                              |
| `'latest'` | Source's                  | Source's          | As `'union'`, but a target item replaces a source item with the same description |

The result carries the merged changelog, sorted by version unless [`sortByVersion`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/operations/#api-MergeOptions-prop-sortByVersion) is off, and counts of entries from each side and of conflicts resolved.
