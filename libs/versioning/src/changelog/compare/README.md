# compare

Equality checks and structural diffs between two changelogs, down to their entries, sections, items and commit and issue references.

The two families answer different questions. The equality checks compare in order, so two changelogs holding the same entries in a different order are not equal. The diffs match entries by version, sections by type and items by description, so a reordering alone reports no difference; [`diffChangelogs`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/compare/#api-diffChangelogs) says which entries were added, removed or modified, and within each modified entry which properties, sections and items changed. [`summarizeDiff`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/compare/#api-summarizeDiff) renders a diff as readable text.

[`isEntryContentEqual`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/compare/#api-isEntryContentEqual) compares what an entry says about its release and ignores its date and compare URL, which are stamped when the entry is generated and differ when the same release is generated again later. Use it to check a committed entry against a freshly generated one.
