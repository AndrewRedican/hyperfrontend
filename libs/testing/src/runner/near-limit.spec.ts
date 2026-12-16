import type { TestConfig } from './config'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { createTempDir } from '../fs/temp-dir'
import { gatherNearLimits, serialiseNearLimit } from './near-limit'

const CONFIG: TestConfig = { environments: [], coverageInclude: [] }
const SERVER = { file: 'src/server.spec.ts', test: null, durationMs: 271_400, limitMs: 300_000 }
const WIDGET = { file: 'src/widget.browser.spec.ts', test: 'widget > mounts', durationMs: 29_000, limitMs: 30_000 }

describe('serialiseNearLimit', () => {
  it('states the limits a configuration leaves unstated', () => {
    assert.deepEqual(JSON.parse(serialiseNearLimit(CONFIG, 'near-limit.node.json')), {
      share: 0.8,
      testTimeout: 30_000,
      fileTimeout: null,
      reportPath: 'near-limit.node.json',
    })
  })

  it('states the share and the limits a configuration declares', () => {
    const declared = { ...CONFIG, nearLimitShare: 0.5, testTimeout: 5_000, fileTimeout: 60_000 }
    assert.deepEqual(JSON.parse(serialiseNearLimit(declared, 'near-limit.node.json')), {
      share: 0.5,
      testTimeout: 5_000,
      fileTimeout: 60_000,
      reportPath: 'near-limit.node.json',
    })
  })

  for (const share of [0, -0.5, 1.5, Number.NaN]) {
    it(`refuses a share of ${share}`, () => {
      assert.throws(
        () => serialiseNearLimit({ ...CONFIG, nearLimitShare: share }, 'near-limit.node.json'),
        /nearLimitShare must be above 0/
      )
    })
  }
})

describe('gatherNearLimits', () => {
  it('joins the entries of every environment and passes over one that wrote none', () => {
    const temp = createTempDir({
      prefix: 'hf-near-limit-',
      tree: { 'near-limit.node.json': JSON.stringify([SERVER]), 'near-limit.browser.json': JSON.stringify([WIDGET]) },
    })
    const reports = ['near-limit.node.json', 'near-limit.crashed.json', 'near-limit.browser.json'].map((name) => temp.resolve(name))
    assert.deepEqual(gatherNearLimits(reports, temp.path), [SERVER, WIDGET])
  })

  it('leaves the one report of the run beside the coverage', () => {
    const temp = createTempDir({ prefix: 'hf-near-limit-', tree: { 'near-limit.node.json': JSON.stringify([SERVER]) } })
    gatherNearLimits([temp.resolve('near-limit.node.json')], temp.path)
    assert.deepEqual(JSON.parse(readFileSync(temp.resolve('near-limit.json'), 'utf8')), [SERVER])
  })
})
