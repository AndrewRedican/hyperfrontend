# How to name a build by its content and check every copy of it

You will give each build a name that changes whenever one byte of it changes, and check any copy of it, on a server, in a cache or in a downloaded package, against that name before you use it. A name and a version can be built twice into different bytes; a digest of the content cannot, so a deployment record, a lock or a release page can say exactly which build it means.

The build writes a release manifest, `hf-release.json`, that lists every file by path, size and SHA-256, and the SHA-256 of the manifest itself names the build. Both halves come with the [`/manifest`](/docs/libraries/server/manifest) entry of [`@hyperfrontend/server`](/docs/libraries/server), which reads the disk with Node.js. The links marked "example" lead to the tools and the package host of this project, which name its feature shells and its services this way.

## 1. Write the manifest at the end of the build

Run a script over the finished output directory, once nothing else will be written to it. [`createReleaseManifest`](/docs/libraries/server/manifest#api-createReleaseManifest) indexes every file below the root, and [`serializeReleaseManifest`](/docs/libraries/server/manifest#api-serializeReleaseManifest) writes the one spelling a reader accepts:

```ts
// write-manifest.ts: node write-manifest.ts <dir> <name> <version>
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  RELEASE_MANIFEST_FILENAME,
  createReleaseManifest,
  releaseManifestDigest,
  serializeReleaseManifest,
} from '@hyperfrontend/server/manifest'

const [root, name, version] = process.argv.slice(2)
const manifest = createReleaseManifest({ root, name, version })
const bytes = Buffer.from(serializeReleaseManifest(manifest), 'utf8')

writeFileSync(join(root, RELEASE_MANIFEST_FILENAME), bytes)
console.log(releaseManifestDigest(bytes))
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/features/src/cli/commands/build.ts#L279-L287)

The version must be a semantic version, and the directory must hold only regular files: a symbolic link stops the script with its path. Leave out anything that differs from one build to the next, such as a timestamp, or two builds of the same sources get two names.

## 2. Keep the digest somewhere you trust

The script prints [`releaseManifestDigest`](/docs/libraries/server/manifest#api-releaseManifestDigest), the SHA-256 of the manifest's bytes. Record it where the copy cannot change it: in the CI job's output, in your deployment record, or in the configuration that says which build to run. A manifest is not a signature, so whoever can replace a file of the directory can replace the manifest beside it; the digest you kept apart is what makes the check mean something.

## 3. Check a copy before you use it

Compare the copy's manifest with the digest you kept, then hold the directory to the manifest with [`verifyRelease`](/docs/libraries/server/manifest#api-verifyRelease). Decode the manifest strictly, since the digest is of the bytes:

```ts
// check-release.ts: node check-release.ts <dir> <digest>
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { RELEASE_MANIFEST_FILENAME, parseReleaseManifest, releaseManifestDigest, verifyRelease } from '@hyperfrontend/server/manifest'

const [root, expected] = process.argv.slice(2)
const source = join(root, RELEASE_MANIFEST_FILENAME)
const bytes = readFileSync(source)

if (releaseManifestDigest(bytes) !== expected) {
  console.error(`${source} is not the release ${expected}`)
  process.exit(1)
}

const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
const issues = verifyRelease(root, parseReleaseManifest(text, source))
for (const issue of issues) console.error(`${issue.code} ${issue.path}`)
process.exit(issues.length === 0 ? 0 : 1)
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/server/src/service/run-build.ts#L162-L175)

Run it where the copy is used: before a deploy switches traffic to it, when a server starts, or after a download. It reports a changed file, a missing one and one that is not listed, each by its [code](/docs/libraries/server/manifest#verification). Anything the copy writes at run time, such as a database or a cache, belongs outside the directory, or the check fails on it.

## 4. Receive releases on a service of your own

To collect builds from CI on a host you run, take each upload as a whole directory with its manifest, refuse it unless the manifest is canonical and every file matches its entry, and store the files by their SHA-256, so the same file is kept once however many releases carry it. Let CI publish [without a stored secret](/docs/guides/let-ci-jobs-write-to-your-service-without-a-stored-secret), keep the files in a [blob store](/docs/guides/take-and-serve-large-files), and serve each release by its digest, which never changes, with a long cache lifetime. [(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/artifact-host/src/upload/verify.ts#L125-L200)

## Check it worked

Build twice from the same sources, writing the manifest each time, and keep the digest:

```bash
DIGEST=$(node write-manifest.ts dist @acme/site 1.4.0)
echo "$DIGEST"
```

Both runs print the same 64 hexadecimal characters. Copy the directory, check the copy, then change one file and add another and check it again:

```bash
cp -r dist copy
node check-release.ts copy "$DIGEST" && echo same build

echo 'console.log(2)' > copy/main.js
echo notes > copy/notes.txt
node check-release.ts copy "$DIGEST"
```

```text
same build
file-sha256-mismatch main.js
file-unlisted notes.txt
```

Give it any other digest and it refuses the copy before reading a single file of it.
