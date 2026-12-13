import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { SYSTEM_CLOCK } from '../clock'
import { openSession } from './session'

/**
 * Builds a stand-in child whose output a spec writes.
 *
 * @returns The child and its output.
 */
function standIn(): { child: ChildProcess; output: PassThrough } {
  const output = new PassThrough()
  const child = Object.assign(new EventEmitter(), { stdout: output, stdin: new PassThrough(), pid: 1 }) as unknown as ChildProcess
  return { child, output }
}

/**
 * Reads a stream to its end or its failure.
 *
 * @param body - The stream.
 * @returns Its text, or the failure's message.
 */
function settle(body: PassThrough): Promise<string> {
  const chunks: Buffer[] = []
  return new Promise((resolve) => {
    body.on('data', (chunk: Buffer) => chunks.push(chunk))
    body.on('end', () => resolve(Buffer.concat(chunks).toString()))
    body.on('error', (error) => resolve(`failed: ${error.message}`))
  })
}

const CALL = { args: [], repository: 'r', protocol: null, input: false, prefix: Buffer.from('P') }

describe('openSession', () => {
  it("writes the prefix ahead of the child's first byte and ends with it", async () => {
    const { child, output } = standIn()
    const bodyClosed = jest.fn()
    const session = openSession({ git: { spawn: () => child, end: jest.fn() }, clock: SYSTEM_CLOCK, ceilingMs: 60000 }, CALL, {
      bodyClosed,
      childClosed: jest.fn(),
    })
    const text = settle(session.body)
    output.write('abc')
    child.emit('close', 0)
    expect(await text).toBe('Pabc')
  })

  it('cuts the body when the child fails', async () => {
    const { child } = standIn()
    const session = openSession({ git: { spawn: () => child, end: jest.fn() }, clock: SYSTEM_CLOCK, ceilingMs: 60000 }, CALL, {
      bodyClosed: jest.fn(),
      childClosed: jest.fn(),
    })
    const text = settle(session.body)
    child.emit('close', 128)
    expect(await text).toBe('failed: the git child failed')
  })

  it('cuts the body when the child cannot spawn', async () => {
    const { child } = standIn()
    const session = openSession({ git: { spawn: () => child, end: jest.fn() }, clock: SYSTEM_CLOCK, ceilingMs: 60000 }, CALL, {
      bodyClosed: jest.fn(),
      childClosed: jest.fn(),
    })
    const text = settle(session.body)
    child.emit('error', new Error('spawn ENOENT'))
    expect(await text).toBe('failed: spawn ENOENT')
  })

  it('cuts the body at the transfer ceiling and ends the child', async () => {
    const { child } = standIn()
    const end = jest.fn()
    const session = openSession({ git: { spawn: () => child, end }, clock: SYSTEM_CLOCK, ceilingMs: 10 }, CALL, {
      bodyClosed: jest.fn(),
      childClosed: jest.fn(),
    })
    const text = await settle(session.body)
    await new Promise((resolve) => setImmediate(resolve))
    expect({ text, ended: end.mock.calls.length }).toEqual({ text: 'failed: transfer ceiling reached', ended: 1 })
  })

  it("discards the child's output once detached, and leaves the body to Forge", async () => {
    const { child, output } = standIn()
    const childClosed = jest.fn()
    const session = openSession({ git: { spawn: () => child, end: jest.fn() }, clock: SYSTEM_CLOCK, ceilingMs: 60000 }, CALL, {
      bodyClosed: jest.fn(),
      childClosed,
    })
    const text = settle(session.body)
    session.detach()
    output.write('child')
    child.emit('error', new Error('late'))
    child.emit('close', 1)
    session.write(Buffer.from('report'))
    session.body.end()
    expect({ text: await text, closed: childClosed.mock.calls }).toEqual({ text: 'report', closed: [[1]] })
  })

  it('pauses the child while the body is full and counts what was written', async () => {
    const { child, output } = standIn()
    const bodyClosed = jest.fn()
    const session = openSession(
      { git: { spawn: () => child, end: jest.fn() }, clock: SYSTEM_CLOCK, ceilingMs: 60000 },
      { ...CALL, prefix: Buffer.alloc(0) },
      { bodyClosed, childClosed: jest.fn() }
    )
    output.write(Buffer.alloc(100000))
    await new Promise((resolve) => setImmediate(resolve))
    const paused = output.isPaused()
    const text = settle(session.body)
    await new Promise((resolve) => setImmediate(resolve))
    const resumed = !output.isPaused()
    child.emit('close', 0)
    await text
    await new Promise((resolve) => setImmediate(resolve))
    expect({ paused, resumed, bytes: bodyClosed.mock.calls }).toEqual({ paused: true, resumed: true, bytes: [[100000]] })
  })

  it("reads the child's output again once a body that was full has closed, so the child can close", async () => {
    const { child, output } = standIn()
    const session = openSession(
      { git: { spawn: () => child, end: jest.fn() }, clock: SYSTEM_CLOCK, ceilingMs: 60000 },
      { ...CALL, prefix: Buffer.alloc(0) },
      { bodyClosed: jest.fn(), childClosed: jest.fn() }
    )
    output.write(Buffer.alloc(100000))
    await new Promise((resolve) => setImmediate(resolve))
    const paused = output.isPaused()
    const closed = new Promise((resolve) => session.body.once('close', resolve))
    session.body.destroy()
    await closed
    expect({ paused, read: !output.isPaused() }).toEqual({ paused: true, read: true })
  })
})
