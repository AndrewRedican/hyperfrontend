// context: the render worker module of the specs, started as the `readmeWorker` option names it; its stand-in parser does what the first word of a README tells it, so a spec chooses a failure by what it writes
import type { ReadmeNode } from '../web/markdown'
import { parentPort } from 'node:worker_threads'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { isReadmeWorker, serveReadmeWorker } from '../web/readme-worker'

/** This module, as the `readmeWorker` option names it. */
export const STAND_IN_MODULE = createURL(import.meta.url)

/** The words a README of the specs may start with, each a way the stand-in parser behaves. */
export const STAND_IN = {
  /** Never returns, so only the deadline ends the render. */
  spin: 'spin',
  /** Throws, as a parser does on an input it cannot read. */
  throw: 'throw',
  /** Allocates until the worker passes its memory limit. */
  allocate: 'allocate',
  /** Ends the worker's thread without an answer. */
  exit: 'exit',
  /** Answers, then ends the worker's thread while it holds no render. */
  leave: 'leave',
  /** Posts things that are no answer before it answers, as a module's other code might. */
  stray: 'stray',
  /** Answers a paragraph of as many characters as the number after the colon. */
  fill: 'fill:',
} as const

/**
 * Parses a README as a spec wrote it: a failure by its first word, a tree written as JSON, or else one paragraph of the text.
 *
 * @param source - The README.
 * @returns The tree.
 */
function standInParse(source: string): ReadmeNode {
  if (source.startsWith(STAND_IN.spin)) for (;;);
  if (source.startsWith(STAND_IN.throw)) throw createError('the stand-in parser cannot read this')
  if (source.startsWith(STAND_IN.allocate)) {
    const held: number[][] = []
    for (;;) held.push(new Array<number>(1048576).fill(held.length))
  }
  if (source.startsWith(STAND_IN.exit)) process.exit(0)
  if (source.startsWith(STAND_IN.leave)) setImmediate(() => process.exit(0))
  if (source.startsWith(STAND_IN.stray)) for (const stray of [{ stray: true }, 'stray', undefined]) parentPort?.postMessage(stray)
  if (source.startsWith(STAND_IN.fill)) {
    return { kind: 'root', children: [{ kind: 'text', value: 'x'.repeat(Number(source.slice(STAND_IN.fill.length).split(':')[0])) }] }
  }
  return source.startsWith('{')
    ? (parse(source) as ReadmeNode)
    : { kind: 'root', children: [{ kind: 'paragraph', children: [{ kind: 'text', value: source }] }] }
}

if (isReadmeWorker()) serveReadmeWorker(standInParse)
