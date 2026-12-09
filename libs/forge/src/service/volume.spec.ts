import { tmpdir } from 'node:os'
import { describe, expect, it } from '@hyperfrontend/testing'
import { freeBytesOf } from './volume'

describe('freeBytesOf', () => {
  it('answers the free bytes of the volume a path is on', () => {
    expect(freeBytesOf(tmpdir())).toBeGreaterThan(0)
  })
})
