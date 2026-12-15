import type { ReadmeAnswer } from '../web/readme-worker'
import { once } from 'node:events'
import { pathToFileURL } from 'node:url'
import { Worker } from 'node:worker_threads'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { COMMAND_MODULE } from '../__test-utils__/command-worker'
import { README_WORKER_DATA } from '../web/readme-worker'
import { findReadmeParser, handReadmeParser } from './readme-parser'

// note: A linter whose parser answers the whole README as one paragraph, and one from before it had a parser.
const PARSES =
  "exports.parseMarkdown = (source) => ({ kind: 'root', children: [{ kind: 'paragraph', children: [{ kind: 'text', value: source }] }] })\n"
const OLDER = 'exports.parseCode = () => null\n'

// why: the specs' loader answers every name of this workspace from its sources, so the stand-in has a name of its own
const ENTRY = '@orchard/linter/helpers'

describe('the parser of READMEs', () => {
  const temp = useTempDir()

  /**
   * Installs a stand-in for the linter into the spec's directory.
   *
   * @param helpers - The source of its entry.
   * @returns The entry's path.
   */
  const install = (helpers: string): string => {
    temp.write(
      'node_modules/@orchard/linter/package.json',
      stringify({ name: '@orchard/linter', exports: { './helpers': './helpers.cjs' } })
    )
    return temp.write('node_modules/@orchard/linter/helpers.cjs', helpers)
  }

  it('is found from a directory whose install holds the linter', () => {
    const entry = install(PARSES)
    expect(findReadmeParser(temp.path, ENTRY)).toEqual({ kind: 'found', href: pathToFileURL(entry).href })
  })

  it('is found from a module of that install', () => {
    const entry = install(PARSES)
    expect(findReadmeParser(pathToFileURL(temp.write('node_modules/@hyperfrontend/forge/bin/forge.mjs', '')), ENTRY)).toEqual({
      kind: 'found',
      href: pathToFileURL(entry).href,
    })
  })

  it('is absent where no linter is installed', () => {
    expect(findReadmeParser(temp.path, ENTRY)).toEqual({ kind: 'absent' })
  })

  it('is outdated where the linter installed has no entry for it', () => {
    temp.write('node_modules/@orchard/linter/package.json', stringify({ name: '@orchard/linter', exports: { '.': './index.cjs' } }))
    expect(findReadmeParser(temp.path, ENTRY)).toEqual({ kind: 'outdated' })
  })

  it('is the linter’s unless another entry is named', () => {
    expect(findReadmeParser(temp.path)).toEqual({ kind: 'found', href: expect.stringMatching(/\/linter\/src\/helpers\/index\.ts$/) })
  })

  it('renders on the worker the command’s module is started as', async () => {
    handReadmeParser(pathToFileURL(install(PARSES)).href)
    const worker = new Worker(COMMAND_MODULE, { workerData: README_WORKER_DATA })
    worker.once('message', () => worker.postMessage({ source: 'Read <me>' }))
    const answer = await new Promise<ReadmeAnswer>((resolve, reject) => {
      worker.on('message', (message: ReadmeAnswer | 'ready') => (message === 'ready' ? undefined : resolve(message)))
      worker.once('error', reject)
    }).finally(() => worker.terminate())
    expect(answer).toEqual({ parts: ['<p>Read &lt;me&gt;</p>'], html: false })
  })

  it('fails the worker when the linter found has no parser', async () => {
    handReadmeParser(pathToFileURL(install(OLDER)).href)
    const worker = new Worker(COMMAND_MODULE, { workerData: README_WORKER_DATA })
    const [error] = (await once(worker, 'error')) as [Error]
    expect(error.message).toBe('@hyperfrontend/linter/helpers exports no parseMarkdown: install a newer version of it')
  })
})
