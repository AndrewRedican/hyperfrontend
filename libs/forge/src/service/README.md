# service

The entry holds Forge, a service that hosts bare Git repositories: Git's smart HTTP transport for clone, fetch and push with personal access tokens, a registry of repositories with visibility and collaborators, sign-in through OpenID Connect providers, and an owner's API. It delivers a signed webhook for each push. Read-only pages for trees, files, commits and diffs, mirrors and backups are not in this entry yet. It is built on [`@hyperfrontend/server`](https://www.hyperfrontend.dev/docs/libraries/server/), and needs Node.js 24 and Git 2.32.0 or later.
