import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { extractMarkdownSections } from '@/lib/slug'
import { describe, expect, it } from 'vitest'
import { repositoryAt } from '@hyperfrontend/forge/hosts'
import { EXAMPLE_REMOTES, TRY_IT_ANCHOR } from './forge-content'

/** The package README the overview page renders. */
const README = readFileSync(resolve(process.cwd(), '../../libs/forge/README.md'), 'utf-8')

describe('the Forge page content', () => {
  it('sends "Try it on your machine" to a section the package overview has', () => {
    expect(extractMarkdownSections(README).map((section) => section.anchor)).toContain(TRY_IT_ANCHOR)
  })

  it('computes its link example only for remotes the hosts entry recognises', () => {
    expect(EXAMPLE_REMOTES.filter((remote) => repositoryAt(remote) === null)).toEqual([])
  })
})
