import type { Writing } from './response-wait'
import { createUint8Array } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'
import { flushed, written } from './response-wait'

// note: What the last write of a body whose bytes all went out before carries: nothing, so its callback says the socket took the rest.
const NO_BYTES = /*#__PURE__*/ createUint8Array(0)

/**
 * Holds back the end of a response whose exchange has ended, so that a client still sending its request can read the whole answer before the
 * connection closes: the rest of the request is read and dropped, and the response is ended when the request completes, when the connection
 * closes, or when `lingerMs` has passed, whichever comes first. The connection counts as busy in the registry until then.
 *
 * @param writing - The response whose exchange has just ended as sent.
 * @param release - Releases the registry's hold on the connection.
 */
function hold(writing: Writing, release: () => void): void {
  const { exchange, clock, limits } = writing
  const { req, res, socket } = exchange
  if (req.complete) {
    res.end()
    release()
    return
  }
  const end = (): void => {
    clock.clearTimeout(timer)
    req.removeListener('end', end)
    socket.removeListener('close', end)
    res.end()
    release()
  }
  const timer = clock.setTimeout(end, limits.lingerMs as number)
  req.on('end', end)
  socket.on('close', end)
  // how: the body's readers let go of the request when the exchange ended, so with no data listener left each chunk is dropped as it arrives
  req.resume()
}

/**
 * Ends the exchange as sent, then holds the response's end.
 *
 * @param writing - The response whose answer is out.
 */
function lingerAfter(writing: Writing): void {
  const release = writing.connection.hold()
  writing.exchange.complete()
  hold(writing, release)
}

/**
 * Ends a response that has a body: at once, with its last bytes, and waits for the flush, as for any request that was received completely;
 * or, for one whose head was written while its request was still arriving, by writing those bytes, ending the exchange as sent once the socket
 * has taken them, and holding the response's end back (see {@link endBodiless} for an answer without body bytes).
 *
 * @param writing - The response on its way out, its head already written.
 * @param last - The last bytes of the body, or `null` when every byte was written before.
 *
 * @example Ending a buffer answer with its last slice
 * ```typescript
 * writeHead(writing, response, `${body.length}`)
 * await endWith(writing, body.subarray(offset)) // sent, and for an unfinished upload the close waits for the client
 * ```
 */
export async function endWith(writing: Writing, last: Uint8Array | null): Promise<void> {
  const { res } = writing.exchange
  if (!writing.lingers) {
    if (last === null) {
      res.end()
    } else {
      res.end(last)
    }
    await flushed(writing)
    return
  }
  if (await written(writing, last ?? NO_BYTES)) {
    lingerAfter(writing)
  }
}

/**
 * Ends a response that carries no body bytes: a `HEAD` request's, a 204, a 304, or one whose body is `null`. Node writes a head only with a
 * write or the end, and ignores a write on a response that may have no body, so for a request still arriving the head is flushed on its own,
 * the exchange ends as sent at once, and the response's end is held back.
 *
 * @param writing - The response on its way out, its head already set.
 *
 * @example Ending an early 204 to an upload still arriving
 * ```typescript
 * writeHead(writing, { status: 204, headers: {}, body: null }, null)
 * await endBodiless(writing) // the head is on the wire now, and the close waits for the client
 * ```
 */
export async function endBodiless(writing: Writing): Promise<void> {
  const { res } = writing.exchange
  if (!writing.lingers) {
    res.end()
    await flushed(writing)
    return
  }
  res.flushHeaders()
  lingerAfter(writing)
}
