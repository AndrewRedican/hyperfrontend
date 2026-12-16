import type { CommandOutput, CommandStream } from '../commands/arguments'

/** How a command ended, and what it wrote. */
export interface CommandRun {
  /** Its exit code. */
  readonly code: number
  /** Everything it wrote to standard output. */
  readonly stdout: string
  /** Everything it wrote to standard error. */
  readonly stderr: string
}

/**
 * Runs a command on streams that keep what they are given.
 *
 * @param command - The command, given where to write.
 * @returns The exit code and what each stream holds.
 */
export async function runOnStreams(command: (output: CommandOutput) => Promise<number>): Promise<CommandRun> {
  const held = { stdout: '', stderr: '' }
  const stream = (name: 'stdout' | 'stderr'): CommandStream => ({ write: (text) => (held[name] += text) })
  const code = await command({ stdout: stream('stdout'), stderr: stream('stderr') })
  return { code, ...held }
}
