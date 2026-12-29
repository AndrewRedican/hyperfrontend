import { describe, expect, it } from '@hyperfrontend/testing'
import { toUtf8, bufferToString, stripBom, addBom } from './convert'
import { UTF8_BOM, UTF8_BOM_BYTES } from './detect'

describe('core/encoding/convert', () => {
  describe('toUtf8', () => {
    it('returns string as-is', () => {
      expect(toUtf8('hello')).toBe('hello')
    })

    it('converts buffer to string', () => {
      const buffer = Buffer.from('hello', 'utf-8')
      expect(toUtf8(buffer)).toBe('hello')
    })
  })

  describe('bufferToString', () => {
    it('converts buffer with specified encoding', () => {
      const buffer = Buffer.from('hello', 'utf-8')
      expect(bufferToString(buffer, 'utf-8')).toBe('hello')
    })

    it('auto-detects encoding and strips BOM', () => {
      const buffer = Buffer.from([...UTF8_BOM_BYTES, 0x68, 0x65, 0x6c, 0x6c, 0x6f])
      expect(bufferToString(buffer)).toBe('hello')
    })

    it('throws for binary content', () => {
      const buffer = Buffer.from([0x89, 0x50, 0x4e, 0x47])
      expect(() => bufferToString(buffer)).toThrow(/Cannot convert binary/)
    })
  })

  describe('stripBom', () => {
    it('strips BOM from string', () => {
      expect(stripBom(UTF8_BOM + 'hello')).toBe('hello')
    })

    it('returns string unchanged if no BOM', () => {
      expect(stripBom('hello')).toBe('hello')
    })
  })

  describe('addBom', () => {
    it('adds BOM to string', () => {
      expect(addBom('hello')).toBe(UTF8_BOM + 'hello')
    })

    it('does not double-add BOM', () => {
      expect(addBom(UTF8_BOM + 'hello')).toBe(UTF8_BOM + 'hello')
    })
  })
})

describe('bufferToString with UTF-16', () => {
  it('decodes a UTF-16 LE file', () => {
    const buffer = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('héllo', 'utf16le')])

    expect(bufferToString(buffer)).toBe('héllo')
  })

  it('decodes a UTF-16 BE file', () => {
    const buffer = Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from('héllo', 'utf16le').swap16()])

    expect(bufferToString(buffer)).toBe('héllo')
  })

  it('leaves the bytes of a UTF-16 BE buffer as they were', () => {
    const buffer = Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from('hi', 'utf16le').swap16()])
    const before = Buffer.from(buffer)
    bufferToString(buffer)

    expect(buffer.equals(before)).toBe(true)
  })

  it('ignores a trailing odd byte of a UTF-16 BE file', () => {
    const buffer = Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from('hi', 'utf16le').swap16(), Buffer.from([0x00])])

    expect(bufferToString(buffer)).toBe('hi')
  })
})
