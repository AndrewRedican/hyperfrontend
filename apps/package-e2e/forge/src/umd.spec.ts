/**
 * UMD bundle E2E tests for `@hyperfrontend/forge`.
 *
 * The packed tarball is installed into a consumer outside the workspace, and the bundle is read from the
 * installed package and run both ways a UMD wrapper is loaded: as a classic script, and as a CommonJS module.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from '@hyperfrontend/testing'
import { usePackedConsumer } from '@hyperfrontend/testing/consumer'

/** What the bundle exports, as far as these tests call it. */
interface ForgeGlobal {
  /** Answers a capability a host lacks. */
  absent(reason: string): unknown
}

const consumer = usePackedConsumer({ tarball: process.env.HF_E2E_TARBALL })

/**
 * The source of a bundle the installed package ships.
 *
 * @param file - The bundle's file name
 * @returns Its code
 */
function bundle(file: string): string {
  return readFileSync(join(consumer.path, 'node_modules', ...consumer.packageName.split('/'), 'bundle', file), 'utf-8')
}

/**
 * Runs a bundle as a classic script and answers what it attached to the window.
 *
 * @param code - The bundle's code
 * @returns The global, or undefined when the bundle attached none
 */
function attached(code: string): unknown {
  const target = window as unknown as Record<string, unknown>
  target['HyperfrontendForge'] = undefined
  ;(0, eval)(code)
  return target['HyperfrontendForge']
}

/**
 * Loads a bundle the way a CommonJS `require` does and answers what it exported.
 *
 * @param code - The bundle's code
 * @returns The module's exports
 */
function required(code: string): unknown {
  const module = { exports: {} }
  new Function('module', 'exports', code)(module, module.exports)
  return module.exports
}

describe('@hyperfrontend/forge UMD bundle', () => {
  it('attaches HyperfrontendForge to the window when loaded as a script', () => {
    expect(attached(bundle('index.umd.js'))).toEqual(expect.any(Object))
  })

  it('assigns its exports to a CommonJS module', () => {
    expect(required(bundle('index.umd.js'))).toEqual(expect.any(Object))
  })

  it('ships a minified twin that attaches the same global', () => {
    expect(attached(bundle('index.umd.min.js'))).toEqual(expect.any(Object))
  })

  it('carries the capability rule and the error of the main entry', () => {
    const entry = required(bundle('index.umd.js')) as Record<string, unknown>
    expect(
      Object.keys(entry)
        .filter((name) => typeof entry[name] === 'function')
        .sort()
    ).toEqual(['absent', 'forgeError', 'isForgeError', 'present'])
  })

  it('answers a capability a host lacks, with its reason', () => {
    const forge = required(bundle('index.umd.js')) as ForgeGlobal
    expect(forge.absent('This host has no release pages.')).toEqual({ value: null, reason: 'This host has no release pages.' })
  })
})
