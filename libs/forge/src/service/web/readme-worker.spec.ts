import { once } from 'node:events'
import { afterEach } from 'node:test'
import { Worker } from 'node:worker_threads'
import { describe, expect, it } from '@hyperfrontend/testing'
import { STAND_IN, STAND_IN_MODULE } from '../__test-utils__/readme-worker'
import { README_MOST_BYTES } from './markdown'
import { isReadmeWorker, README_READY, README_WORKER_DATA, serveReadmeWorker } from './readme-worker'

const started: Worker[] = []

/**
 * Starts the stand-in module on a worker, which is ended after the case whatever the case came to.
 *
 * @param workerData - The data the worker is started with.
 * @returns The worker.
 */
function start(workerData: unknown): Worker {
  const worker = new Worker(STAND_IN_MODULE, { workerData })
  started.push(worker)
  return worker
}

/**
 * Waits for the next thing a worker posts.
 *
 * @param worker - A started worker.
 * @returns What it posted.
 */
async function posted(worker: Worker): Promise<unknown> {
  const [message] = (await once(worker, 'message')) as [unknown]
  return message
}

/**
 * Posts one README to a render worker that serves and waits for its answer.
 *
 * @param source - The README.
 * @returns What the worker answered.
 */
async function answerTo(source: string): Promise<unknown> {
  const worker = start(README_WORKER_DATA)
  await posted(worker)
  worker.postMessage({ source })
  return posted(worker)
}

afterEach(async () => {
  await Promise.all(started.splice(0).map((worker) => worker.terminate()))
})

describe('isReadmeWorker', () => {
  it('is false on the main thread', () => {
    expect(isReadmeWorker()).toBe(false)
  })

  it('is false on a worker started with other data, which serves nothing and ends', async () => {
    expect(await once(start({ forge: 'other' }), 'exit')).toEqual([0])
  })

  it('is false on a worker started without data, which serves nothing and ends', async () => {
    expect(await once(start(undefined), 'exit')).toEqual([0])
  })
})

describe('serveReadmeWorker', () => {
  it('refuses to serve on the main thread', () => {
    expect(() => serveReadmeWorker(() => ({ kind: 'root' }))).toThrow(TypeError)
  })

  it('says it is ready once it serves', async () => {
    expect(await posted(start(README_WORKER_DATA))).toBe(README_READY)
  })

  it('answers a README as its parts', async () => {
    expect(await answerTo('hello')).toEqual({ parts: ['<p>hello</p>'], html: false })
  })

  it('answers a README its parser throws on as a give-up', async () => {
    expect(await answerTo(STAND_IN.throw)).toBeNull()
  })

  it('answers a README whose parts pass their bound as a give-up', async () => {
    expect(await answerTo(`${STAND_IN.fill}${README_MOST_BYTES + 1}`)).toBeNull()
  })

  it('answers one render after another', async () => {
    const worker = start(README_WORKER_DATA)
    await posted(worker)
    worker.postMessage({ source: 'one' })
    await posted(worker)
    worker.postMessage({ source: 'two' })
    expect(await posted(worker)).toEqual({ parts: ['<p>two</p>'], html: false })
  })
})
