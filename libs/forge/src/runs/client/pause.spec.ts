import { describe, expect, it } from '@hyperfrontend/testing'
import { pause } from './pause'

describe('pause', () => {
  it('resolves once the time has passed', async () => {
    expect(await pause(1)).toBeUndefined()
  })
})
