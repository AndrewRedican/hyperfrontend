import type { IncomingMessage } from 'node:http'

/** Why a request's framing is refused before any step: a transfer coding other than plain chunked, or a transfer coding over HTTP/1.0. */
export type FramingRefusal = 'unsupported-transfer-coding' | 'malformed-framing'

/**
 * Judges the framing Node's parser admitted. Node accepts `Transfer-Encoding: gzip, chunked`, removes the chunking and hands the body on
 * still gzip-coded with no `Content-Encoding`; it also accepts `Transfer-Encoding` on HTTP/1.0, which a proxy in front may read otherwise.
 * A request without `Transfer-Encoding` is never refused here.
 *
 * @param req - Node's request: its `transfer-encoding` header and its HTTP version are read.
 * @returns `unsupported-transfer-coding` for a value that, trimmed and lower-cased, is not exactly `chunked`; `malformed-framing` for
 * `Transfer-Encoding` on HTTP/1.0; else `null`.
 *
 * @example Telling a coding the listener cannot remove from plain chunking
 * ```typescript
 * framingRefusal({ httpVersion: '1.1', headers: { 'transfer-encoding': 'gzip, chunked' } }) // 'unsupported-transfer-coding'
 * framingRefusal({ httpVersion: '1.1', headers: { 'transfer-encoding': 'Chunked' } }) // null
 * framingRefusal({ httpVersion: '1.0', headers: { 'transfer-encoding': 'chunked' } }) // 'malformed-framing'
 * ```
 */
export function framingRefusal(req: Pick<IncomingMessage, 'headers' | 'httpVersion'>): FramingRefusal | null {
  const coding = req.headers['transfer-encoding']
  if (coding === undefined) {
    return null
  }
  if (coding.trim().toLowerCase() !== 'chunked') {
    return 'unsupported-transfer-coding'
  }
  return req.httpVersion === '1.0' ? 'malformed-framing' : null
}
