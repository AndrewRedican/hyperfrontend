import type { MessagePort } from 'node:worker_threads'
import type { ReadmeParser, RenderedReadme } from './markdown'
import { isMainThread, parentPort, workerData } from 'node:worker_threads'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { renderReadme } from './markdown'

/** What the service starts its render worker with, and what tells that worker from any other thread of the consumer's. */
export type ReadmeWorkerData = {
  /** Always `readme`. */
  readonly forge: 'readme'
}

/** One render the service posts to its worker. */
export type ReadmeRender = {
  /** The README's Markdown, at most 65,536 bytes. */
  readonly source: string
}

/** What the worker posts back for a render: the parts, or `null` for a README it gave up on. */
export type ReadmeAnswer = RenderedReadme | null

/** The data a render worker is started with. */
export const README_WORKER_DATA: ReadmeWorkerData = /*#__PURE__*/ freeze({ forge: 'readme' })

/** What a render worker posts once it serves renders. */
export const README_READY = 'ready'

/**
 * Renders one README with the consumer's parser.
 *
 * @param parse - The consumer's parser.
 * @param source - The README's Markdown.
 * @returns The parts, or `null` when the parser threw or the tree or its parts passed a bound.
 */
function answerOf(parse: ReadmeParser, source: string): ReadmeAnswer {
  try {
    return renderReadme(parse(source))
  } catch {
    return null
  }
}

/**
 * Tells whether this thread is the README render worker a Forge instance started: not the main thread, and started with Forge's own
 * worker data. The module named by the `readmeWorker` option asks it first and serves renders when it is true.
 *
 * @returns `true` on the render worker, `false` on the main thread and on any other worker.
 *
 * @example A main that is also its own render worker
 * ```typescript
 * import { isReadmeWorker, runForge, serveReadmeWorker } from '@hyperfrontend/forge/service'
 *
 * if (isReadmeWorker()) serveReadmeWorker(parse)
 * else void runForge({ settings, readmeWorker: new URL(import.meta.url) })
 * ```
 */
export function isReadmeWorker(): boolean {
  return !isMainThread && (workerData as Partial<ReadmeWorkerData> | null | undefined)?.forge === README_WORKER_DATA.forge
}

/**
 * Serves renders on the README render worker with the consumer's parser: each README the service posts is parsed, rendered to parts and
 * posted back, and a README whose parser throws or whose tree passes a bound is answered as a give-up. The service bounds the worker in
 * time and memory, so the parser may be far from linear.
 *
 * @param parse - The parser: Markdown in, its tree out.
 * @throws {TypeError} On any thread but the render worker.
 *
 * @example A worker module with a parser of its own
 * ```typescript
 * import { isReadmeWorker, serveReadmeWorker } from '@hyperfrontend/forge/service'
 *
 * if (isReadmeWorker()) {
 *   serveReadmeWorker((source) => ({
 *     kind: 'root',
 *     children: source.split(/\n{2,}/).map((text) => ({ kind: 'paragraph', children: [{ kind: 'text', value: text }] })),
 *   }))
 * }
 * ```
 */
export function serveReadmeWorker(parse: ReadmeParser): void {
  if (!isReadmeWorker())
    throw createTypeError('serveReadmeWorker runs only on the README render worker: call it when isReadmeWorker() is true.')
  const port = parentPort as MessagePort
  port.on('message', (render: ReadmeRender) => port.postMessage(answerOf(parse, render.source)))
  port.postMessage(README_READY)
}
