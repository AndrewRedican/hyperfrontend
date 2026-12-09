import { describe, expect, it } from '@hyperfrontend/testing'
import { nativeDispatches } from './native'

describe('nativeDispatches', () => {
  it('starts one build per new tag of a project that builds binaries, and says so of a project the run did not tag', () => {
    expect(
      nativeDispatches(
        ['lib-builder@1.0.0', 'lib-a@1.0.0', 'lib-builder-x@1.0.0'],
        { 'lib-builder': 'native', 'lib-other': 'other-native' },
        'main'
      )
    ).toEqual({
      runs: [{ pipeline: 'native', branch: 'main', inputs: { 'release-tag': 'lib-builder@1.0.0' } }],
      lines: ['Dispatching native for tag lib-builder@1.0.0', 'This run created no lib-other@* tag, so nothing is dispatched'],
    })
  })
})
