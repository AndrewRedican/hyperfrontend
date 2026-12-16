import type { ReadmeNode } from '@hyperfrontend/forge/service'
import { parseMarkdown } from '@hyperfrontend/linter/helpers'
import { describe, expect, it } from '@hyperfrontend/testing'

describe('the tree of the linter’s Markdown parser', () => {
  it('is a tree Forge renders', () => {
    // why: the annotation is the check, made by the typecheck: the linter's tree has to stay assignable to the one Forge reads
    const tree: ReadmeNode = parseMarkdown('# Widgets\n')
    expect(tree).toMatchObject({ kind: 'root', children: [{ kind: 'heading', depth: 1, children: [{ kind: 'text', value: 'Widgets' }] }] })
  })
})
