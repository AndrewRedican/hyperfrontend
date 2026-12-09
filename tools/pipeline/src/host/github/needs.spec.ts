import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { neededJobs } from './needs'

describe('neededJobs', () => {
  it('reads each needed job ended with its result, a result that is not success, cancelled or skipped a failure', () => {
    const text = stringify({
      plan: { result: 'success', outputs: { 'has-work': 'true' } },
      linux: { result: 'cancelled' },
      budget: { result: 'skipped' },
      check: { result: 'failure' },
      odd: null,
    })
    expect(neededJobs(text)).toEqual([
      { name: 'plan', leg: null, state: 'ended', outcome: 'success' },
      { name: 'linux', leg: null, state: 'ended', outcome: 'cancelled' },
      { name: 'budget', leg: null, state: 'ended', outcome: 'skipped' },
      { name: 'check', leg: null, state: 'ended', outcome: 'failure' },
      { name: 'odd', leg: null, state: 'ended', outcome: 'failure' },
    ])
  })

  it.each([
    ['no text', undefined],
    ['text that is no JSON', '{'],
    ['JSON that is no object', '"plan"'],
    ['JSON null', 'null'],
  ])('reads nothing of %s', (_case, text) => {
    expect(neededJobs(text)).toBeNull()
  })
})
