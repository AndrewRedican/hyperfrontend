import { describe, expect, it } from 'vitest'
import { initialism, normalize, queryWords, stem, textWords, tokenize } from './search-text'

describe('normalize and tokenize', () => {
  it('collapses non-alphanumeric runs to single spaces', () => {
    expect(normalize('@hyperfrontend/nexus!!')).toBe('hyperfrontend nexus')
  })

  it('returns no tokens for a blank or symbol-only query', () => {
    expect([tokenize('   '), tokenize('@/#!')]).toEqual([[], []])
  })
})

describe('queryWords', () => {
  it('drops stop words when other words remain', () => {
    expect(queryWords('encrypt a string with a password')).toEqual(['encrypt', 'string', 'password'])
  })

  it('keeps a query made only of stop words', () => {
    expect(queryWords('how to')).toEqual(['how', 'to'])
  })

  it('removes repeated words', () => {
    expect(queryWords('git Git')).toEqual(['git'])
  })
})

describe('textWords', () => {
  it('splits an identifier at its case boundaries and keeps it whole too', () => {
    expect(textWords('createBroker')).toEqual(['create', 'broker', 'createbroker'])
  })

  it('splits an acronym from the word after it', () => {
    expect(textWords('JSONSchema')).toEqual(['json', 'schema', 'jsonschema'])
  })

  it('splits a constant at its underscores', () => {
    expect(textWords('NX_CONFIG_FILES')).toEqual(['nx', 'config', 'files'])
  })

  it('splits a package name at its punctuation', () => {
    expect(textWords('@hyperfrontend/network-protocol')).toEqual(['hyperfrontend', 'network', 'protocol'])
  })

  it('keeps digits attached to their word', () => {
    expect(textWords('base64Encode')).toEqual(['base64', 'encode', 'base64encode'])
  })

  it('returns nothing for empty text', () => {
    expect(textWords('')).toEqual([])
  })
})

describe('stem', () => {
  it('folds a y-ending word with its plural and progressive', () => {
    expect(['retry', 'retries', 'retrying'].map(stem)).toEqual(['retry', 'retry', 'retry'])
  })

  it('folds an e-ending word with its plural and past', () => {
    expect(['release', 'releases', 'released'].map(stem)).toEqual(['releas', 'releas', 'releas'])
  })

  it('folds a plain plural', () => {
    expect(['session', 'sessions'].map(stem)).toEqual(['session', 'session'])
  })

  it('leaves short words and double s alone', () => {
    expect(['git', 'bus', 'class', 'use'].map(stem)).toEqual(['git', 'bus', 'class', 'use'])
  })
})

describe('initialism', () => {
  it('abbreviates a keyword of three or more words', () => {
    expect(initialism('Content-Security-Policy')).toBe('csp')
  })

  it('gives none for a shorter keyword', () => {
    expect(initialism('static server')).toBeUndefined()
  })
})
