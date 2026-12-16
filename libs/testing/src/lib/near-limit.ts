/**
 * Environment variable holding the limits a run is measured against, as the runner serialised
 * them for the reporter.
 */
export const NEAR_LIMIT_VAR = 'HF_TEST_NEAR_LIMIT'

/**
 * Environment variable holding the id of the process whose reporter reads what a test says about
 * itself. Only the spec files that process starts itself say it: a run a spec starts inherits the
 * variable, and has a reporter of its own that would print it.
 */
export const READER_VAR = 'HF_TEST_NEAR_LIMIT_READER'

/**
 * What starts the diagnostic a test describes itself in, which the reporter reads and never prints.
 */
const TEST_MARK = 'hf:test '

/**
 * What a test says about itself that no event of the runner carries on every supported release of Node.js.
 */
export type TestStatement = {
  /** The limit the test states for itself, in milliseconds, when it states one. */
  limitMs?: number
  /** Absolute path of the spec file whose process runs the test, wherever the test is declared. */
  file?: string
}

/**
 * Renders what a test says about itself as the text of a diagnostic.
 *
 * @param statement - The limit and the spec file.
 * @returns The text, for {@link readStatement}.
 * @example Stating a limit and the spec file
 * ```ts
 * context.diagnostic(writeStatement({ limitMs: 5_000, file: context.filePath }))
 * ```
 */
export function writeStatement(statement: TestStatement): string {
  return `${TEST_MARK}${JSON.stringify(statement)}`
}

/**
 * Reads what a test said about itself.
 *
 * @param message - The text of a diagnostic, when the event has one.
 * @returns The limit and the spec file, or undefined for any other diagnostic.
 * @example Telling a statement from a diagnostic of the runner
 * ```ts
 * readStatement(writeStatement({ limitMs: 5_000 })) // => { limitMs: 5000 }
 * readStatement('tests 12') // => undefined
 * ```
 */
export function readStatement(message: string | undefined): TestStatement | undefined {
  return message?.startsWith(TEST_MARK) ? (JSON.parse(message.slice(TEST_MARK.length)) as TestStatement) : undefined
}
