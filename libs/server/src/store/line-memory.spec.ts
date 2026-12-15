import { describe, expect, it } from '@hyperfrontend/testing'
import { lineConformance } from './__test-utils__/conformance-lines'
import { memoryLineStore } from './line-memory'

lineConformance(
  { describe, it, expect },
  {
    label: 'memory',
    unitMs: 1,
    exact: true,
    open: async () => ({ store: memoryLineStore(), pass: async () => undefined, close: async () => undefined }),
  }
)
