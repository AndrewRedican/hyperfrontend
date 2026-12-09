import type { AddressRange } from './address'
import { describe, expect, it } from '@hyperfrontend/testing'
import { addressKey, isPublicAddress, parseRange, rangeCovers, rangeHolds, subjectRange } from './address'

/**
 * Reads a range a spec knows to be valid.
 *
 * @param text - The range as written.
 * @returns The parsed range, or a thrown error for text that is no range.
 */
function range(text: string): AddressRange {
  const parsed = parseRange(text)
  if (parsed === null) {
    throw new Error(`not a range: ${text}`)
  }
  return parsed
}

describe('parseRange', () => {
  it.each([
    ['203.0.113.7', '203.0.113.7/32'],
    ['203.0.113.7/24', '203.0.113.0/24'],
    ['203.0.113.255/31', '203.0.113.254/31'],
    ['0.0.0.0/0', '0.0.0.0/0'],
    ['2001:DB8:0:0:1::', '2001:db8:0:0:1::/128'],
    ['2001:db8::/32', '2001:db8::/32'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2:3:4:5:6/128'],
    ['2001:db8:0:1:0:0:0:1', '2001:db8:0:1::1/128'],
    ['::', '::/128'],
    ['::1', '::1/128'],
    ['1::', '1::/128'],
    ['2001:db8::1/127', '2001:db8::/127'],
    ['2001:db8:ffff::/33', '2001:db8:8000::/33'],
    ['::ffff:203.0.113.7', '203.0.113.7/32'],
    ['::ffff:203.0.113.7/24', '203.0.113.0/24'],
    ['64:ff9b::203.0.113.7', '64:ff9b::cb00:7107/128'],
  ])('reads %s as %s', (text, expected) => {
    expect(parseRange(text)?.text).toBe(expected)
  })

  it.each([
    [''],
    ['203.0.113'],
    ['203.0.113.7.1'],
    ['203.0.113.256'],
    ['203.0.113.07'],
    ['203.0.113.x'],
    ['203.0.113.7/33'],
    ['203.0.113.7/'],
    ['203.0.113.7/08'],
    ['203.0.113.7/-1'],
    ['203.0.113.7/24/1'],
    ['2001:db8::/129'],
    ['1:2:3:4:5:6:7'],
    ['1:2:3:4:5:6:7:8:9'],
    ['1::2::3'],
    ['1:2:3:4:5:6:7::8'],
    ['2001:db8::g'],
    ['2001:db8::12345'],
    ['::ffff:203.0.113.300'],
    ['203.0.113.7::1'],
    [`2001:db8:${'0'.repeat(60)}::1`],
  ])('refuses %j', (text) => {
    expect(parseRange(text)).toBeNull()
  })

  it('reads the family, the network bytes and the prefix of an IPv4 range', () => {
    expect(parseRange('203.0.113.77/26')).toEqual({ family: 4, bytes: [203, 0, 113, 64], prefix: 26, text: '203.0.113.64/26' })
  })

  it('reads the family of an IPv6 range', () => {
    expect(parseRange('2001:db8::/48')?.family).toBe(6)
  })
})

describe('subjectRange', () => {
  it.each([
    ['203.0.113.7', '203.0.113.7/32'],
    ['2001:db8:1:2:aaaa::1', '2001:db8:1:2::/64'],
    ['2001:db8:1:2::9', '2001:db8:1:2::/64'],
    ['::ffff:198.51.100.3', '198.51.100.3/32'],
  ])('names %s by %s', (address, expected) => {
    expect(subjectRange(address)?.text).toBe(expected)
  })

  it('names nothing for text that is no address', () => {
    expect(subjectRange('unknown')).toBeNull()
  })
})

describe('addressKey', () => {
  it.each([
    ['203.0.113.7', '203.0.113.7/32'],
    ['2001:db8:1:2:aaaa::1', '2001:db8:1:2::/64'],
    ['', 'unknown'],
    ['not an address', 'unknown'],
  ])('keys %j as %s', (address, expected) => {
    expect(addressKey(address)).toBe(expected)
  })
})

describe('rangeHolds', () => {
  it.each([
    ['203.0.113.0/24', '203.0.113.99', true],
    ['203.0.113.0/24', '198.51.100.1', false],
    ['203.0.113.64/26', '203.0.113.127', true],
    ['203.0.113.64/26', '203.0.113.128', false],
    ['2001:db8::/32', '2001:db8:ffff::1', true],
    ['2001:db8::/32', '2001:db9::1', false],
    ['203.0.113.0/24', '::ffff:203.0.113.5', true],
    ['203.0.113.0/24', '2001:db8::1', false],
    ['2001:db8::/32', '203.0.113.5', false],
    ['203.0.113.0/24', 'nonsense', false],
    ['0.0.0.0/0', '198.51.100.1', true],
  ])('says %s holds %s: %s', (network, address, expected) => {
    expect(rangeHolds(range(network), address)).toBe(expected)
  })
})

describe('rangeCovers', () => {
  it.each([
    ['203.0.113.0/24', '203.0.113.64/26', true],
    ['203.0.113.64/26', '203.0.113.0/24', false],
    ['203.0.113.0/24', '203.0.113.0/24', true],
    ['203.0.113.0/24', '198.51.100.0/26', false],
    ['2001:db8::/32', '2001:db8:1::/48', true],
    ['2001:db8::/32', '203.0.113.0/24', false],
  ])('says %s covers %s: %s', (outer, inner, expected) => {
    expect(rangeCovers(range(outer), range(inner))).toBe(expected)
  })
})

describe('isPublicAddress', () => {
  it.each([
    ['203.0.113.7', true],
    ['198.51.100.1', true],
    ['2001:db8::1', true],
    ['8.8.8.8', true],
    ['10.1.2.3', false],
    ['100.64.0.3', false],
    ['127.0.0.1', false],
    ['192.168.1.1', false],
    ['172.20.0.1', false],
    ['169.254.1.1', false],
    ['0.0.0.0', false],
    ['224.0.0.1', false],
    ['::1', false],
    ['::', false],
    ['fd12:5975:74b:1:1000:5b:3e3a:bdbd', false],
    ['fe80::1', false],
    ['ff02::1', false],
    ['::ffff:10.0.0.1', false],
    ['not an address', false],
    ['', false],
  ])('judges %j public: %s', (address, expected) => {
    expect(isPublicAddress(address)).toBe(expected)
  })
})
