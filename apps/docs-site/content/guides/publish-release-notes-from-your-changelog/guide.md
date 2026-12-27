# How to publish release notes from your CHANGELOG.md

You will turn a tag and a `CHANGELOG.md` into a published release whose body is that version's notes, from the CI job the tag starts, on GitHub, GitLab or Forgejo. The job fails when the version is not in the file rather than publishing an empty release, and running it again leaves the release as it is.

The file already says what shipped. Getting one version out of it is where release jobs go wrong: a regex over `##` headings works until an entry has a compare link in its heading, a scope in bold, or a breaking marker, and `sed` between two headings quietly takes the wrong section when the latest release is a rerun. [`@hyperfrontend/versioning`](/docs/libraries/versioning) parses [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) into a document you can query, and [`@hyperfrontend/forge`](/docs/libraries/forge) publishes the release through the API of whichever host the job runs on.

## 1. Install them

```bash
npm install --save-dev @hyperfrontend/versioning @hyperfrontend/forge
```

## 2. Find the version from the tag

Create `release-notes.mjs`. [`ciHostOf`](/docs/libraries/forge/any-host#api-ciHostOf) reads the job's variables into a [`CiHost`](/docs/libraries/forge#api-CiHost), whose [`run.ref`](/docs/libraries/forge#api-CiRun-prop-ref) is `refs/tags/<tag>` in a job a tag started. On your machine it answers `null`, so the script takes the version from its argument instead:

```js
import { appendFileSync, readFileSync } from 'node:fs'
import { ciHostOf } from '@hyperfrontend/forge/any-host'

const files = {
  readText: (path) => readFileSync(path, 'utf8'),
  append: (path, text) => appendFileSync(path, text),
}
const { value: ci } = ciHostOf(process.env, { files })
const ref = ci?.run.ref ?? ''
const tag = ref.startsWith('refs/tags/') ? ref.slice('refs/tags/'.length) : null
const version = tag === null ? process.argv[2] : tag.replace(/^v/, '')
```

The [`files`](/docs/libraries/forge#api-CiHostOptions-prop-files) are how it reads what a host writes to disk. If your tags are not `v` and the version, change the last line to match them.

## 3. Read the file into a document

[`parseChangelog`](/docs/libraries/versioning/changelog#api-parseChangelog) takes the markdown and returns the whole changelog as data: a header, and one [`ChangelogEntry`](/docs/libraries/versioning/changelog#api-ChangelogEntry) per version, each holding its date, compare URL, and sections.

```js
import { parseChangelog } from '@hyperfrontend/versioning/changelog'

const changelog = parseChangelog(readFileSync('CHANGELOG.md', 'utf8'))
```

## 4. Take the version you shipped, or stop

[`getEntryByVersion`](/docs/libraries/versioning/changelog#api-getEntryByVersion) returns that entry or nothing. Nothing means the release was tagged without its notes ever being written, which is worth failing on before anything is published:

```js
import { getEntryByVersion } from '@hyperfrontend/versioning/changelog'

const entry = getEntryByVersion(changelog, version)

if (!entry) {
  console.error(`CHANGELOG.md has no entry for ${version}`)
  process.exit(1)
}
```

## 5. Render that entry on its own

A changelog holding one entry and an empty header serialises to exactly that entry, so [`serializeChangelog`](/docs/libraries/versioning/changelog#api-serializeChangelog) writes the release body with the same formatting rules that wrote the file:

```js
import { createChangelog, serializeChangelog } from '@hyperfrontend/versioning/changelog'

const body = serializeChangelog(createChangelog({ header: { title: '', description: [], links: [] }, entries: [entry] }), {
  includeCompareUrls: false,
}).trim()
```

Turning off compare URLs keeps the version heading plain text, since the release page is already named after the tag. The rest of [`SerializeOptions`](/docs/libraries/versioning/changelog#api-SerializeOptions) tunes the same output: section order, headings, list markers, and whether commit and issue references come along.

## 6. Lead with what a reader needs to see first

Every [`ChangelogItem`](/docs/libraries/versioning/changelog#api-ChangelogItem) carries `breaking`, lifted off the item text during parsing, so an upgrade warning is one pass over the sections. The entry's `compareUrl` is the diff against the previous release:

```js
const breaking = entry.sections.some((section) => section.items.some((item) => item.breaking))

const notes = [
  breaking ? '> **This release contains breaking changes.**\n\n' : '',
  body,
  entry.compareUrl ? `\n\n**Full changelog**: ${entry.compareUrl}` : '',
].join('')
```

## 7. Publish the release

Add `releasesOf` to the import from `@hyperfrontend/forge/any-host`, then end the script with:

```js
if (tag === null) {
  process.stdout.write(notes)
} else {
  const { value: releases, reason } = releasesOf(ci, process.env)
  if (releases === null) throw new Error(reason)
  const release = await releases.create({
    tag,
    title: tag,
    notes,
    prerelease: false,
  })
  console.log(release.url)
}
```

[`releasesOf`](/docs/libraries/forge/any-host#api-releasesOf) opens the releases of the repository the job runs for, through the adapter of the host it runs on, and takes its token from the variables: `GITHUB_TOKEN`, `GITLAB_TOKEN` or `FORGEJO_TOKEN`. Without one it answers `null` and a reason that names the variable, which the script throws. [`create`](/docs/libraries/forge#api-Releases-method-create) publishes the tag's release, or answers the one that exists as it is, so a job run twice publishes once. To change the notes of a release that exists, edit them on its page.

## 8. Run it when a tag is pushed

Add the job file for your host.

### GitHub Actions

Create `.github/workflows/release.yml`:

```yaml
on:
  push:
    tags: ['v*']

permissions:
  contents: write

jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: actions/setup-node@v6
        with:
          node-version: 24
      - run: npm ci
      - run: node release-notes.mjs
        env:
          GITHUB_TOKEN: ${{ github.token }}
```

[`contents: write`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#permissions) lets the job's own token create the release. A release that token creates starts no other workflow, so a workflow that publishes on `release: published` has to run on the tag instead.

### GitLab CI

Create `.gitlab-ci.yml`:

```yaml
release:
  image: node:24
  rules:
    - if: $CI_COMMIT_TAG =~ /^v/
  script:
    - npm ci
    - node release-notes.mjs
```

The script needs a token of its own, not the job's:

1. Create a [project access token](https://docs.gitlab.com/user/project/settings/project_access_tokens/) with the Developer role and the `api` scope. On GitLab.com's Free tier, which has no project access tokens, use a personal access token with the `api` scope from an account that is a member of the project.
2. In the project's **Settings > CI/CD > Variables**, add it as `GITLAB_TOKEN`, masked. Mark it protected only if your `v*` tags are [protected](https://docs.gitlab.com/user/project/protected_tags/): a protected variable reaches only pipelines for protected branches and tags, and a release of a protected tag needs a token whose role may create that tag.

### Forgejo Actions and Codeberg

Turn Actions on in the repository's settings, under **Units**, then create `.forgejo/workflows/release.yml`:

```yaml
on:
  push:
    tags: ['v*']

jobs:
  release:
    runs-on: codeberg-small
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - run: npm ci
      - run: node release-notes.mjs
```

`runs-on` names a [runner of Codeberg's](https://codeberg.org/actions/meta); on your own instance, name a label your runner was registered with. The job's own token, which Forgejo hands every step as [`FORGEJO_TOKEN`](https://forgejo.org/docs/latest/user/actions/reference/), creates the release. If you pass a personal access token as `FORGEJO_TOKEN` instead, give it the `write:repository` scope.

## Check it worked

Run the script against a version you have already released:

```bash
node release-notes.mjs 1.4.0
```

It prints that version's sections and nothing from its neighbours, with the breaking marker still on the items that had it. Ask for a version the file does not mention and it exits `1` with the version named. Ask for the same version twice and you get byte-identical notes.

Then commit the script and the job file, and push a tag for a version your `CHANGELOG.md` holds:

```bash
git tag v1.4.0
git push origin main v1.4.0
```

The job prints the release's address, and its page holds the notes the script printed. Run the job again and it prints the same address, with the release left as it was. Push a tag for a version the file does not mention and the job fails with the version named, and no release is created.
