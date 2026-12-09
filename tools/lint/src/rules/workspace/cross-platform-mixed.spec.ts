import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { testRule } from '@hyperfrontend/linter/testing'
import { describe, it } from '@hyperfrontend/testing'
import { createCrossPlatformWorkspace, recordedMessage } from './__test-utils__/cross-platform-workspace.ts'
import rule from './cross-platform.ts'

const workspace = createCrossPlatformWorkspace()
const MIXED = join(workspace.mixed, 'src', 'file.ts')
const NODE = join(workspace.node, 'src', 'file.ts')

// why: a value named like a path is reported only on Node; a library that also declares browser support is on Node only in files that import `node:` themselves
testRule(rule, {
  valid: [
    {
      name: 'a file of a library with browser support that imports nothing from node: builds addresses freely',
      path: MIXED,
      text: 'declare const root: string\nexport const runs = `${root}/runs`',
    },
  ],
  invalid: [
    {
      name: 'a file of a library with browser support that imports node: is on Node',
      path: MIXED,
      text: "import { join } from 'node:path'\ndeclare const root: string\nexport const runs = `${root}/runs`\nexport const other = join(root)",
      errors: [{ message: recordedMessage('separatorJoin'), line: 3, column: 21 }],
    },
    {
      name: 'a file of a library on Node alone is on Node without importing node:',
      path: NODE,
      text: 'declare const root: string\nexport const runs = `${root}/runs`',
      errors: [{ message: recordedMessage('separatorJoin'), line: 2, column: 21 }],
    },
  ],
})

describe('the disposable workspace', () => {
  it('is removed', () => {
    rmSync(workspace.root, { recursive: true, force: true })
  })
})
