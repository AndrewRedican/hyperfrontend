#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, posix, relative, resolve, sep } from 'node:path'
import { logger } from '@hyperfrontend/logging'
import { duplicateIds } from '../src/lib/duplicate-ids'

logger.setLogLevel('log')

/** Where `next build` writes every prerendered page. */
const PAGES_DIR = resolve(__dirname, '../.next/server/app')

/**
 * Fail the build when a prerendered page gives one id to more than one element, so a deep
 * link, a symbol of the API reference above all, always lands on the element it names.
 */
function validateIds(): void {
  logger.log('🔗 Validating element ids...\n')
  if (!existsSync(PAGES_DIR)) {
    logger.error(`❌ No prerendered pages at ${PAGES_DIR}: run next build first.`)
    process.exit(1)
  }
  const files = readdirSync(PAGES_DIR, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
    .map((entry) => join(entry.parentPath, entry.name))
  const findings = files.flatMap((file) =>
    duplicateIds(readFileSync(file, 'utf-8')).map(
      ([id, count]) => `${relative(PAGES_DIR, file).split(sep).join(posix.sep)}: id "${id}" ×${count}`
    )
  )
  logger.log(`📄 Pages: ${files.length}`)
  if (findings.length === 0) {
    logger.log('✅ Every id names one element.')
    return
  }
  for (const finding of findings) logger.error(`  ${finding}`)
  logger.error(`\n❌ ${findings.length} ids are given to more than one element.`)
  process.exit(1)
}

validateIds()
