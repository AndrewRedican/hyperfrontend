import { describe, expect, it } from '@hyperfrontend/testing'
import { absent, present } from './capability'

describe('present', () => {
  it('answers the capability itself, with no reason', () => {
    const releases = { find: async () => null }
    expect(present(releases)).toEqual({ value: releases, reason: null })
  })

  it('keeps the very value it was given', () => {
    const releases = { find: async () => null }
    expect(present(releases).value).toBe(releases)
  })

  it('answers a frozen value', () => {
    expect(Object.isFrozen(present(1))).toBe(true)
  })
})

describe('absent', () => {
  it('answers no capability, with the reason', () => {
    expect(absent('This host has no releases.')).toEqual({ value: null, reason: 'This host has no releases.' })
  })

  it('answers a frozen value', () => {
    expect(Object.isFrozen(absent('This host has no releases.'))).toBe(true)
  })
})
