import type { LinesCall } from '@hyperfrontend/server/lines'
import { after } from 'node:test'
import { defineForge } from '@hyperfrontend/forge/service'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { startInstance, stopInstances } from './__test-utils__/instance'
import { SPEC_SETTINGS, SPEC_VARIABLES } from './__test-utils__/settings'
import { withShippedLines } from './lines'

const ORIGIN = 'http://logs.example:8080'
const KEY = 'a-writer-key-of-the-log-store-00000'

/** A call the shipper made. */
interface Sent {
  /** The address called. */
  readonly url: string
  /** The call. */
  readonly call: LinesCall
}

const bare = defineForge({ settings: SPEC_SETTINGS })
const { environment } = withShippedLines(bare)
const valid = { ...SPEC_VARIABLES, PORT: '0', FORGE_ORIGIN: 'http://127.0.0.1:8080', FORGE_DATA_DIR: process.cwd() }

describe('withShippedLines', () => {
  const dir = useTempDir({ prefix: 'service-forge-lines-' })
  after(stopInstances)

  /**
   * Runs an instance from its start to its stop.
   *
   * @param env - The log store's variables.
   * @returns What the shipper sent, and what the runner wrote.
   */
  async function ran(env: Readonly<Record<string, string>>): Promise<{ sent: readonly Sent[]; written: string }> {
    const sent: Sent[] = []
    const fetch = (url: string, call: LinesCall): Promise<{ status: number }> => {
      sent.push({ url, call })
      return promiseResolve({ status: 204 })
    }
    const instance = await startInstance({ dataDir: dir.path, env, wrap: (forge) => withShippedLines(forge, { fetch }) })
    await instance.stop()
    return { sent, written: instance.written.join('') }
  }

  it('reads the log store’s two variables after Forge’s own', () => {
    expect(environment.variables.slice(bare.environment.variables.length).map(({ name }) => name)).toEqual(['LOGS_ORIGIN', 'LOGS_KEY'])
  })

  it('reads every variable Forge reads', () => {
    expect(environment.variables.slice(0, bare.environment.variables.length)).toEqual(bare.environment.variables)
  })

  it('names the problems of Forge’s variables and of the log store’s in one list', () => {
    expect(environment.check({ ...valid, PORT: 'x', LOGS_KEY: 'short' }).map(({ name }) => name)).toEqual(['PORT', 'LOGS_KEY'])
  })

  it('gives Forge the values of its own groups', () => {
    expect(environment.load(valid).http.FORGE_ORIGIN).toBe(valid.FORGE_ORIGIN)
  })

  it('ships nothing while the log store’s variables are unset', async () => {
    expect((await ran({})).sent).toEqual([])
  })

  it('ships nothing with an origin and no key', async () => {
    expect((await ran({ LOGS_ORIGIN: ORIGIN })).sent).toEqual([])
  })

  it('sends the lines to the log store with the instance’s key', async () => {
    const [first] = (await ran({ LOGS_ORIGIN: ORIGIN, LOGS_KEY: KEY })).sent
    expect(first).toMatchObject({ url: `${ORIGIN}/v1/lines`, call: { headers: { 'x-api-key': KEY } } })
  })

  it('ships every line the runner wrote, from the first to the last', async () => {
    const { sent, written } = await ran({ LOGS_ORIGIN: ORIGIN, LOGS_KEY: KEY })
    const shipped = sent.flatMap(({ call }) =>
      (JSON.parse(call.body) as { lines: { line: string }[] }).lines.map(({ line }) => `${line}\n`)
    )
    expect(shipped.join('')).toBe(written)
  })
})
