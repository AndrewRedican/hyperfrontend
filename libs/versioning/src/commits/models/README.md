# models

The conventional-commit data model, the standard commit types, and the rule that turns a commit's type and breaking flag into a version bump.

[`COMMIT_TYPES`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/models/#api-COMMIT_TYPES) describes the standard types and the bump each implies, and [`getSemverBump`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/models/#api-getSemverBump) applies it, as the [commits](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/#from-message-to-bump) page shows. [`CommitType`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/models/#api-CommitType) accepts any string, so a project's own types type-check without a cast.

[`createConventionalCommit`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/models/#api-createConventionalCommit) builds a commit from its parts and renders its [`raw`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/models/#api-ConventionalCommit-prop-raw) message, the inverse of the [parser](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/parse/).
