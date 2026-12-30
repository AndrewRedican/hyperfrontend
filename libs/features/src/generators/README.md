# generators

Pure code generators that turn a resolved feature config and parsed contract into staged output files.

Each generator writes only into the [`@hyperfrontend/project-scope`](https://www.hyperfrontend.dev/docs/libraries/project-scope/) virtual tree it is handed and writes nothing to disk. The caller decides what happens to the staged files: `hf build` commits a shell into a staging directory and bundles it from there, and `hf init --dry-run` reports the change set without writing it.

The shell, its metadata and the contract declaration file are machine-owned: each run rewrites them, and the declaration file is staged only beside a `.json` contract, since a `.ts` contract derives its types with `typeof`. The integration module written into the feature app belongs to its author once edited: it is regenerated only while still byte-identical to what the generator produced from the previous config, and kept otherwise. The generators that write into the feature app report whether they created, updated, kept or skipped their file, so a caller can tell the user what changed.

```typescript
import { commitChanges, createTree } from '@hyperfrontend/project-scope/vfs'
import { generateShell } from '@hyperfrontend/features/generators'

const contract = { emitted: [{ type: 'tick' }], accepted: [{ type: 'set-timezone' }] }

const config = {
  name: 'clock',
  version: '1.0.0',
  contract: './clock.contract.json',
  url: '/clock',
}

const tree = createTree('/tmp/clock-shell')
generateShell(config, contract, tree)
commitChanges(tree)
```
