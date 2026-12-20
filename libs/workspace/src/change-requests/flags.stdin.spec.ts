import type { Mock } from '@hyperfrontend/testing'
import { readFileSync } from 'node:fs'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { readPushFlags } from './flags'

jest.mock('node:fs', () => ({
  ...jest.requireActual<typeof import('node:fs')>('node:fs'),
  readFileSync: jest.fn(),
}))

describe('readPushFlags with the body on standard input', () => {
  it('reads the body from standard input for -', () => {
    ;(readFileSync as unknown as Mock).mockImplementation((file: unknown) => (file === 0 ? 'From the pipe.\n' : ''))
    expect(readPushFlags(['--body-file=-']).body).toBe('From the pipe.\n')
  })
})
