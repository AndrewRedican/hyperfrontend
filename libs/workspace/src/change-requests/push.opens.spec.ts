import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { readPushFlags } from './flags'
import { opensChangeRequest } from './push'

describe('opensChangeRequest', () => {
  const dir = useTempDir({ tree: { 'PR.md': 'A page.\n' } })

  it('opens nothing where nothing asks for it', () => {
    expect(opensChangeRequest(readPushFlags(['origin']), undefined)).toBe(false)
  })

  it('opens where the settings turn opening on', () => {
    expect(opensChangeRequest(readPushFlags(['origin']), { open: true })).toBe(true)
  })

  it('opens under --change-request where nothing else asks for it', () => {
    expect(opensChangeRequest(readPushFlags(['--change-request']), undefined)).toBe(true)
  })

  it('opens nothing under --no-change-request where the settings turn opening on', () => {
    expect(opensChangeRequest(readPushFlags(['--no-change-request']), { open: true })).toBe(false)
  })

  it('refuses a base on a push that opens nothing', () => {
    expect(() => opensChangeRequest(readPushFlags(['--base=main']), undefined)).toThrow(
      '--base opens nothing by itself: add --change-request, or set changeRequests.open to true in hooks.config.ts'
    )
  })

  it('refuses a body on a push that opens nothing', () => {
    expect(() => opensChangeRequest(readPushFlags(['--no-change-request', `--body-file=${dir.resolve('PR.md')}`]), { open: true })).toThrow(
      '--body-file opens nothing by itself'
    )
  })
})
