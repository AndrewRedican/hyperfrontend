# vfs

A file tree that buffers writes, renames and deletes in memory over a directory, so a batch of changes can be previewed, then applied to disk or discarded.

## Reading through pending changes

[`createTree`](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/#api-createTree) opens a [`Tree`](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/#api-Tree) over a real directory, and nothing it is told reaches the disk before a commit. Its reads see the pending changes path by path: a file written to the tree reads back with its new content, and a deleted file reads as `null`. Deleting a directory deletes everything beneath it and drops the writes buffered there. It is one change, whose diff names only the directory, so delete its files first when a review should show what goes. A file written inside it afterwards is a create.

A rename is a write of the file's content to the new path and a delete of the old one, and it moves files only: renaming a directory throws `Source file not found`. A write takes a [`Mode`](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/#api-Mode): [`Overwrite`](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/#api-Mode) by default, [`ExclusiveCreate`](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/#api-Mode) to throw when the path already exists on disk or in the tree, and [`SkipIfExists`](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/#api-Mode) to leave an existing file as it is.

[`listChanges`](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/#api-Tree-method-listChanges) returns the pending changes in path order, each a create, an update carrying the content it replaces, or a delete. [`generateAllDiffs`](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/#api-generateAllDiffs) turns them into line diffs and [`formatUnifiedDiff`](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/#api-formatUnifiedDiff) prints one as a unified diff that `git apply` accepts, which is how a tool shows what it is about to do:

```typescript
import { commitChanges, createTree, formatUnifiedDiff, generateAllDiffs } from '@hyperfrontend/project-scope/vfs'

const tree = createTree('./my-project')
tree.write('src/version.ts', "export const version = '2.0.0'\n")
tree.rename('src/old-name.ts', 'src/new-name.ts')

for (const diff of generateAllDiffs(tree)) console.log(formatUnifiedDiff(diff))

const result = commitChanges(tree)
console.log(`${result.created} created, ${result.updated} updated, ${result.deleted} deleted`)
```

## A commit can stop part-way

[`commitChanges`](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/#api-commitChanges) applies the deletes first, then the creates, then the updates, each group in path order, creating parent directories as it goes. When every change is applied it clears the tree and returns the counts and the changes it applied.

It is not atomic. The first change that fails throws an error naming it, such as `Failed to create src/a/b.ts: ENOTDIR ...`; the changes applied before it stay on disk and nothing is undone. The tree still lists every change, the applied ones included, so committing the same tree again writes those again.

With [`dryRun`](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/#api-CommitOptions-prop-dryRun) set, a commit returns the counts and writes nothing. [`rollbackChanges`](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/#api-rollbackChanges) discards the pending changes and never touches the disk, so it cannot undo a commit that has already written.

## Path and symlink checks

Every path is resolved against the tree's root. A path that climbs out of it (`Path escapes tree root: ../x`) or carries a NUL byte throws before anything is buffered.

Reads and writes follow symbolic links only while they stay inside the root. Every link along a path counts, whether it is the path itself, a directory above it or a link another link leads to, and one that resolves outside the root throws (`Symlink target escapes tree root: dist -> /tmp/out`) before anything is buffered. With [`followSymlinks`](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/#api-CreateTreeOptions-prop-followSymlinks) set to `false`, any read or write that passes through a link throws. The check runs when a change is buffered, so a link created on disk between the write and the commit is followed.

## In memory

[`createMemoryTree`](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/#api-createMemoryTree) holds every file in memory, for tests and previews of code that works through a [`Tree`](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/#api-Tree). The starting files are its base layer: they read as existing files and never appear in [`listChanges`](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/#api-Tree-method-listChanges), while later writes, renames and deletes are buffered and reported exactly as a disk-backed tree reports them.

```typescript
import { createMemoryTree } from '@hyperfrontend/project-scope/vfs'

const tree = createMemoryTree({
  'package.json': '{"workspaces":["packages/*"]}',
  'packages/app/package.json': '{"name":"app","version":"1.0.0"}',
})

tree.write('packages/app/package.json', '{"name":"app","version":"1.1.0"}')
tree.listChanges() // one UPDATE, with the original content attached
```

[`commitChanges`](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/#api-commitChanges) applies a memory tree's changes to its own files and never to disk. Directories exist wherever a file path implies them. Relative paths resolve against the root, `/workspace` unless [`root`](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/#api-MemoryTreeOptions-prop-root) names another, and absolute paths must lie under it.
