# How to review generated edits before they reach the disk

You will make a generator, codemod or migration script stage every edit it makes, print the whole batch as a patch for someone to read, and write it to the project only once it is approved. A run that fails part-way, or a change nobody wanted, then leaves nothing behind.

A script that writes as it goes cannot show its work first, and when it throws on the fifth file the first four are already changed. [`@hyperfrontend/project-scope`](/docs/libraries/project-scope) holds the edits in a [`Tree`](/docs/libraries/project-scope/vfs#api-Tree) instead, a file tree that buffers them in memory over the real directory.

```bash
npm install @hyperfrontend/project-scope
```

The examples add a component to a project and remove a folder of legacy code; your own edits take their place.

## 1. Open a tree over the project

[`createTree`](/docs/libraries/project-scope/vfs#api-createTree) takes the directory your tool works on, relative or absolute, and throws when it does not exist:

```ts
import { createTree } from '@hyperfrontend/project-scope/vfs'

const tree = createTree(projectRoot)
```

Nothing the tree is told reaches the disk until step 4.

## 2. Make every edit through the tree

Write your edits as functions that take the tree, so the same code runs against the disk now and against memory in step 5. Paths are relative to the tree's root:

```ts
import type { Tree } from '@hyperfrontend/project-scope/vfs'
import { Mode } from '@hyperfrontend/project-scope/vfs'

export function addComponent(tree: Tree, name: string): void {
  const source = `export const ${name} = () => null\n`
  tree.write(`src/components/${name}.tsx`, source, { mode: Mode.ExclusiveCreate })

  const line = `export { ${name} } from './${name}'\n`
  tree.changeFile('src/components/index.ts', (content) => Buffer.from(`${content}${line}`))
}
```

[`write`](/docs/libraries/project-scope/vfs#api-Tree-method-write) overwrites by default. Pass a [`Mode`](/docs/libraries/project-scope/vfs#api-Mode) to decide what happens to a file that is already there: `ExclusiveCreate` throws, so a generator never replaces a file the user wrote, and `SkipIfExists` leaves it alone. [`changeFile`](/docs/libraries/project-scope/vfs#api-Tree-method-changeFile) transforms a file's content, and [`rename`](/docs/libraries/project-scope/vfs#api-Tree-method-rename) moves a file.

Reads see the staged edits, so a later step builds on an earlier one: after `addComponent`, [`read`](/docs/libraries/project-scope/vfs#api-Tree-method-read) returns the index with the new export in it.

To remove a directory, delete its files and then the directory:

```ts
import { findFilesInTree } from '@hyperfrontend/project-scope/project/traversal'

export function removeLegacy(tree: Tree): void {
  for (const file of findFilesInTree(tree, 'src/legacy/**')) tree.delete(file)
  tree.delete('src/legacy')
}
```

[`delete`](/docs/libraries/project-scope/vfs#api-Tree-method-delete) on the directory alone would remove it too, but as one change whose diff names only the directory. Deleting the files first puts each one's content in the review. [`findFilesInTree`](/docs/libraries/project-scope/project/traversal#api-findFilesInTree) lists the files as the tree sees them, staged edits included.

## 3. Print the batch for review

[`listChanges`](/docs/libraries/project-scope/vfs#api-Tree-method-listChanges) gives a one-line summary per file. [`generateAllDiffs`](/docs/libraries/project-scope/vfs#api-generateAllDiffs) and [`formatUnifiedDiff`](/docs/libraries/project-scope/vfs#api-formatUnifiedDiff) give the full diff:

```ts
import { writeFileSync } from 'node:fs'
import { formatUnifiedDiff, generateAllDiffs } from '@hyperfrontend/project-scope/vfs'

addComponent(tree, 'Button')
removeLegacy(tree)

for (const change of tree.listChanges()) console.log(change.type.padEnd(6), change.path)

const patch = generateAllDiffs(tree).map(formatUnifiedDiff).join('\n') + '\n'
writeFileSync('changes.patch', patch)
```

```text
CREATE src/components/Button.tsx
UPDATE src/components/index.ts
DELETE src/legacy
DELETE src/legacy/a.ts
DELETE src/legacy/deep/b.ts
```

The patch is a unified diff that `git apply` accepts, so a reviewer can read it, attach it to a pull request, or apply it to another checkout. Each [`FileDiff`](/docs/libraries/project-scope/vfs#api-FileDiff) also counts its [`additions`](/docs/libraries/project-scope/vfs#api-FileDiff-prop-additions) and [`deletions`](/docs/libraries/project-scope/vfs#api-FileDiff-prop-deletions) when a shorter summary will do.

## 4. Write the batch, or discard it

Decide from your tool's own flag or prompt. [`commitChanges`](/docs/libraries/project-scope/vfs#api-commitChanges) writes everything and returns what it did; with [`dryRun`](/docs/libraries/project-scope/vfs#api-CommitOptions-prop-dryRun) set, it returns the same counts and writes nothing:

```ts
import { commitChanges } from '@hyperfrontend/project-scope/vfs'

if (process.argv.includes('--dry-run')) {
  const { created, updated, deleted } = commitChanges(tree, { dryRun: true })
  console.log(`Would write ${created} created, ${updated} updated, ${deleted} deleted`)
} else {
  try {
    const { created, updated, deleted } = commitChanges(tree)
    console.log(`Wrote ${created} created, ${updated} updated, ${deleted} deleted`)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
```

A tool that keeps running after the user declines calls [`rollbackChanges`](/docs/libraries/project-scope/vfs#api-rollbackChanges) to empty the tree; a tool that exits simply lets it go.

The commit applies the changes one at a time and [stops at the first that fails](/docs/libraries/project-scope/vfs#a-commit-can-stop-part-way), leaving the ones before it on disk; the error names the file that failed. Run your tool on a project under version control, and tell the user so, because then `git status` shows what a failed commit wrote and `git checkout` puts it back.

## 5. Test the edits in memory

[`createMemoryTree`](/docs/libraries/project-scope/vfs#api-createMemoryTree) takes the files a test starts from and keeps everything in memory. Pass it to the same edit functions and assert on what they staged:

```ts
import { createMemoryTree } from '@hyperfrontend/project-scope/vfs'

const tree = createMemoryTree({
  'src/components/index.ts': "export { Card } from './Card'\n",
  'src/legacy/a.ts': 'old\n',
})

addComponent(tree, 'Button')
removeLegacy(tree)

for (const change of tree.listChanges()) console.log(change.type, change.path)
// CREATE src/components/Button.tsx
// UPDATE src/components/index.ts
// DELETE src/legacy
// DELETE src/legacy/a.ts

tree.read('src/components/index.ts', 'utf-8')
// "export { Card } from './Card'\nexport { Button } from './Button'\n"
```

The starting files are not changes, so only your edits are listed. Calling `addComponent(tree, 'Button')` a second time throws `File already exists`, which is the test that the generator never overwrites a component.

## Check it worked

Run your tool with `--dry-run` in a clean checkout of a real project: it prints the summary and writes `changes.patch`, `git status` lists only the patch, and `git apply --check changes.patch` passes. Run it again without the flag and `git diff` shows the same edits the patch held. Point it at a project where the component already exists and it stops before writing anything.
