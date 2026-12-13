/* lint-disable workspace/lib-require-jsdoc-example */
import type { ChildProcess } from 'node:child_process'
import type { Readable } from 'node:stream'
import type { ServiceClock } from '@hyperfrontend/server'
import type { GitRunner } from '../git/run'
import { PassThrough } from 'node:stream'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** One transfer's child and the response body it feeds. */
export interface Session {
  /** The Git child. */
  readonly child: ChildProcess
  /** The response body. */
  readonly body: PassThrough
  /** Stops forwarding the child's output: what it writes from now on is discarded. */
  detach(): void
  /** Writes bytes of Forge's own to the body, counted with the child's. */
  write(bytes: Buffer): void
}

/** What a session is opened with. */
export interface SessionCall {
  /** Git's arguments. */
  readonly args: readonly string[]
  /** The repository's id. */
  readonly repository: string
  /** The checked `Git-Protocol`, or `null`. */
  readonly protocol: string | null
  /** Whether the child's input is piped. */
  readonly input: boolean
  /** Bytes written ahead of the child's first byte: the advertisement's service line, or none. */
  readonly prefix: Buffer
}

/** What a session reports when it ends. */
export interface SessionEnds {
  /** The response body closed, after this many bytes were written to it. */
  readonly bodyClosed: (bytes: number) => void
  /** The child closed with this exit code, `null` for a signal. */
  readonly childClosed: (code: number | null) => void
}

/** What a session needs of the instance. */
export interface SessionDeps {
  /** The Git runner. */
  readonly git: Pick<GitRunner, 'spawn' | 'end'>
  /** The timers. */
  readonly clock: ServiceClock
  /** The transfer ceiling, counted from the spawn. */
  readonly ceilingMs: number
}

/**
 * Spawns a transfer's child and returns the response body its output streams into: the prefix before its first byte, backpressure both
 * ways, a failure of the child before the head a 500 and after it a cut transfer, and the transfer ceiling cutting a response that every
 * other bound let run. When the body closes, for any reason, the child is ended and what it still writes is discarded, so it closes.
 *
 * @param deps - The runner, the timers and the ceiling.
 * @param call - The child's arguments, repository, protocol, input and prefix.
 * @param ends - What is told when the body and the child close.
 * @returns The child, the body and the two controls.
 */
export function openSession(deps: SessionDeps, call: SessionCall, ends: SessionEnds): Session {
  const child = deps.git.spawn({ args: call.args, repository: call.repository, protocol: call.protocol, input: call.input })
  const body = new PassThrough()
  // why: until the kernel holds the stream, a failure of the child destroys it with nobody listening
  body.on('error', () => undefined)
  const output = child.stdout as Readable
  let forwarding = true
  let first = true
  let bytes = 0
  const write = (chunk: Buffer): boolean => {
    bytes += chunk.length
    return body.write(chunk)
  }
  output.on('data', (chunk: Buffer) => {
    if (!forwarding) return
    if (first && call.prefix.length > 0) write(call.prefix)
    first = false
    if (!write(chunk)) output.pause()
  })
  body.on('drain', () => output.resume())
  const ceiling = deps.clock.setTimeout(() => body.destroy(createError('transfer ceiling reached')), deps.ceilingMs)
  child.once('error', (error) => {
    if (forwarding) body.destroy(error)
  })
  child.once('close', (code: number | null) => {
    if (forwarding) {
      if (code === 0) body.end()
      else body.destroy(createError('the git child failed'))
    }
    ends.childClosed(code)
  })
  body.once('close', () => {
    // why: a body that closed while it was full left the child's output paused, and a child whose output nobody reads never closes, so whatever waits on its close, its slot among them, would wait for ever
    forwarding = false
    output.resume()
    deps.clock.clearTimeout(ceiling)
    deps.git.end(child)
    ends.bodyClosed(bytes)
  })
  return freeze({
    child,
    body,
    detach: () => {
      forwarding = false
      output.resume()
    },
    write: (chunk: Buffer) => {
      write(chunk)
    },
  })
}
