import { describe, expect, it } from '@hyperfrontend/testing'
import { framingRefusal } from './request-framing'

describe('framingRefusal', () => {
  it('refuses a coding before chunked as unsupported', () => {
    expect(framingRefusal({ httpVersion: '1.1', headers: { 'transfer-encoding': 'gzip, chunked' } })).toBe('unsupported-transfer-coding')
  })

  it('admits chunked in another letter case', () => {
    expect(framingRefusal({ httpVersion: '1.1', headers: { 'transfer-encoding': 'Chunked' } })).toBeNull()
  })

  it('admits chunked with spaces around it', () => {
    expect(framingRefusal({ httpVersion: '1.1', headers: { 'transfer-encoding': ' chunked ' } })).toBeNull()
  })

  it('refuses chunked over HTTP/1.0 as malformed framing', () => {
    expect(framingRefusal({ httpVersion: '1.0', headers: { 'transfer-encoding': 'chunked' } })).toBe('malformed-framing')
  })

  it('admits a request without Transfer-Encoding', () => {
    expect(framingRefusal({ httpVersion: '1.0', headers: {} })).toBeNull()
  })
})
