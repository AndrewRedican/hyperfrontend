import { describe, expect, it } from '@hyperfrontend/testing'
import { idAt, namesAt, pageAt, textAt, valueAt } from './record'

describe('valueAt', () => {
  it('walks down the members', () => {
    expect(valueAt({ head: { repo: { id: 7 } } }, 'head', 'repo', 'id')).toBe(7)
  })

  for (const repo of [null, [], 'text', undefined]) {
    it(`finds nothing below ${JSON.stringify(repo)}`, () => {
      expect(valueAt({ head: { repo } }, 'head', 'repo', 'id')).toBeUndefined()
    })
  }
})

describe('textAt', () => {
  it('names the member an answer lacks', () => {
    expect(() => textAt({ head: {} }, 'head', 'sha')).toThrow("The host's answer does not hold head.sha.")
  })
})

describe('idAt', () => {
  it('reads a number as its digits', () => {
    expect(idAt({ id: 7702499309 }, 'id')).toBe('7702499309')
  })

  for (const id of ['7', 1.5, 2 ** 60]) {
    it(`rejects ${JSON.stringify(id)}`, () => {
      expect(() => idAt({ id }, 'id')).toThrow("The host's answer does not hold id.")
    })
  }
})

describe('pageAt', () => {
  it('writes an address the way a parsed one is written', () => {
    expect(pageAt({ url: 'https://example.com/a\u001b b' }, 'url')).toBe('https://example.com/a%1B%20b')
  })

  for (const url of ['javascript:alert(1)', 'not an address']) {
    it(`rejects ${url}`, () => {
      expect(() => pageAt({ url }, 'url')).toThrow("The host's answer does not hold a web address in url.")
    })
  }
})

describe('namesAt', () => {
  it('reads names and objects that have one, and passes over the rest', () => {
    expect(namesAt({ labels: ['a', { name: 'b' }, { name: 1 }, null] }, 'labels')).toEqual(['a', 'b'])
  })

  it('reads a list that was left out as empty', () => {
    expect(namesAt({}, 'labels')).toEqual([])
  })
})
