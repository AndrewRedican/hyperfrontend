import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { promiseReject } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { redirectScript, settingsModule, withSettingsRedirect } from './settings-redirect'

const ROOT = resolve('/repo')
const PROJECT_CONFIG = join(ROOT, 'apps', 'hello', 'service.config.ts')

const workspace = useTempDir({
  prefix: 'service-settings-redirect-',
  tree: {
    'apps/hello/service.config.ts': 'the project settings\n',
    'configs/hello.ts': 'the named settings\n',
    'other.txt': 'another file\n',
  },
})

/** A script that reads the project's settings through every reader of `node:fs`, by an absolute and a relative path, and another file, and prints what each gave. */
const READER = [
  "const fs = require('node:fs')",
  "const { readFile } = require('node:fs/promises')",
  "const absolute = require('node:path').resolve('apps/hello/service.config.ts')",
  "fs.readFile(absolute, 'utf8', (error, callback) => readFile(absolute, 'utf8').then((promised) => console.log(JSON.stringify({",
  "  sync: fs.readFileSync(absolute, 'utf8'),",
  "  relative: fs.readFileSync('apps/./hello/service.config.ts', 'utf8'),",
  '  callback,',
  '  promised,',
  "  other: fs.readFileSync('other.txt', 'utf8'),",
  '}))))',
].join('\n')

describe('settingsModule', () => {
  it('re-exports settings beside the project without their .ts extension', () => {
    expect(settingsModule(PROJECT_CONFIG, join(ROOT, 'apps', 'hello', 'staging.config.ts'))).toBe(
      'export * from "./staging.config"\nexport { default } from "./staging.config"\n'
    )
  })

  it('re-exports settings elsewhere in the workspace by a path that climbs from the project', () => {
    expect(settingsModule(PROJECT_CONFIG, join(ROOT, 'configs', 'hello.ts'))).toBe(
      'export * from "../../configs/hello"\nexport { default } from "../../configs/hello"\n'
    )
  })

  it('keeps an extension other than .ts', () => {
    expect(settingsModule(PROJECT_CONFIG, join(ROOT, 'apps', 'hello', 'config', 'hello.mts'))).toBe(
      'export * from "./config/hello.mts"\nexport { default } from "./config/hello.mts"\n'
    )
  })
})

describe('redirectScript', () => {
  it('hands every read of the one file the bytes of the other, and leaves other files alone', () => {
    const script = workspace.write(
      'redirect.cjs',
      redirectScript(workspace.resolve('apps', 'hello', 'service.config.ts'), workspace.resolve('configs', 'hello.ts'))
    )
    const printed = execFileSync(process.execPath, ['--require', script, '-e', READER], { cwd: workspace.path, encoding: 'utf8' })
    expect(parse(printed)).toEqual({
      sync: 'the named settings\n',
      relative: 'the named settings\n',
      callback: 'the named settings\n',
      promised: 'the named settings\n',
      other: 'another file\n',
    })
  })
})

describe('withSettingsRedirect', () => {
  it("bundles with no argument of its own for the project's settings", async () => {
    const plan = { projectRoot: workspace.resolve('apps', 'hello'), configFile: workspace.resolve('apps', 'hello', 'service.config.ts') }
    expect(await withSettingsRedirect(plan, async (execArgv) => execArgv)).toEqual([])
  })

  it('starts the worker with a script that redirects the project settings to a module re-exporting the named ones', async () => {
    const plan = { projectRoot: workspace.resolve('apps', 'hello'), configFile: workspace.resolve('configs', 'hello.ts') }
    const { moduleFile, ...seen } = await withSettingsRedirect(plan, async (execArgv) => {
      const file = join(dirname(execArgv[1] as string), 'service.config.ts')
      return {
        flag: execArgv[0],
        script: readFileSync(execArgv[1] as string, 'utf8'),
        module: readFileSync(file, 'utf8'),
        moduleFile: file,
      }
    })
    expect(seen).toEqual({
      flag: '--require',
      script: redirectScript(workspace.resolve('apps', 'hello', 'service.config.ts'), moduleFile),
      module: 'export * from "../../configs/hello"\nexport { default } from "../../configs/hello"\n',
    })
  })

  it('removes its files once the bundle is written', async () => {
    const plan = { projectRoot: workspace.resolve('apps', 'hello'), configFile: workspace.resolve('configs', 'hello.ts') }
    const script = await withSettingsRedirect(plan, async (execArgv) => execArgv[1] as string)
    expect(existsSync(dirname(script))).toBe(false)
  })

  it('removes its files when the bundle fails, and throws the failure on', async () => {
    const plan = { projectRoot: workspace.resolve('apps', 'hello'), configFile: workspace.resolve('configs', 'hello.ts') }
    let script = ''
    const failure = await withSettingsRedirect(plan, (execArgv) => {
      script = execArgv[1] as string
      return promiseReject(createError('rollup worker exited with code 1'))
    }).catch((error: Error) => error.message)
    expect({ failure, left: existsSync(dirname(script)) }).toEqual({ failure: 'rollup worker exited with code 1', left: false })
  })
})
