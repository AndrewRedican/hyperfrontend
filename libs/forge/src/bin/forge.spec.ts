import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { forgeCommand } from '../service/commands/command'
import { runForgeCommand } from './forge'

jest.mock('../service/commands/command', () => ({ forgeCommand: jest.fn(async () => 64) }))

describe('runForgeCommand', () => {
  it('answers the exit code of the command', async () => {
    await expect(runForgeCommand()).resolves.toBe(64)
  })

  it('hands the command the arguments of this process and its own module', async () => {
    await runForgeCommand()
    expect(forgeCommand).toHaveBeenLastCalledWith({
      argv: process.argv.slice(2),
      module: expect.objectContaining({ pathname: expect.stringMatching(/\/bin\/forge\.ts$/) }),
    })
  })
})
