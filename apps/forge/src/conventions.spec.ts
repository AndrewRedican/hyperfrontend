import { describe, expect, it } from '@hyperfrontend/testing'
import { CONVENTIONS } from './conventions'

describe('the conventions the pages read history by', () => {
  it('class a conventional commit by its type', () => {
    expect(CONVENTIONS.classify('fix(registry): a removed widget frees its name')).toEqual({ type: 'fix', breaking: false })
  })

  it('say when a conventional commit breaks', () => {
    expect(CONVENTIONS.classify('feat(cli)!: print a widget from the command line')).toEqual({ type: 'feat', breaking: true })
  })

  it('leave a subject that is no conventional commit unclassed', () => {
    expect(CONVENTIONS.classify("Merge branch 'hardening'")).toBeNull()
  })

  it('order two versions by their numbers and not by their letters', () => {
    expect(CONVENTIONS.compareVersions('v1.2.0', 'v1.10.0')).toBeLessThan(0)
  })

  it('leave a tag that is no version unordered', () => {
    expect(CONVENTIONS.compareVersions('v1.2.0', 'nightly')).toBeNull()
  })
})
