/**
 * The summary of the GitHub Actions job a dependency-free script runs in, which the pipeline's
 * scripts write without installing the workspace.
 *
 * @module host/github/step-summary
 */
import { appendFileSync } from 'node:fs'

/**
 * Appending Markdown to the summary of the job, when the script runs in one.
 *
 * @param {Readonly<Record<string, string | undefined>>} env - The process environment
 * @returns {((markdown: string) => void) | null} The writer, which appends the Markdown as it is, or null outside a job
 */
export function stepSummary(env) {
  const file = env.GITHUB_STEP_SUMMARY
  return file ? (markdown) => appendFileSync(file, markdown) : null
}
