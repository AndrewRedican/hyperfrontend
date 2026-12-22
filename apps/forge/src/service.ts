import { defineForge } from '@hyperfrontend/forge/service'
import config from '../service.config'
import { CONVENTIONS } from './conventions'
import { withShippedLines } from './lines'
import { MARKS, THEME } from './look'

/** The service as the runner runs it: the Forge of the settings it is built with, its pages in the project's theme and under its mark, its history read by the conventions this repository keeps, its own main as the README render worker's module, and its lines shipped to the log store. */
export const service = withShippedLines(
  // why: a built service is one file, so the worker is started on the file Node.js was started with, whose absolute path is the second argument of the process
  defineForge({ settings: config.immutable, readmeWorker: process.argv[1], theme: THEME, marks: MARKS, conventions: CONVENTIONS })
)
