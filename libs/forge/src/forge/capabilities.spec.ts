import { describe, expect, it } from '@hyperfrontend/testing'
import { forgeChangeRequests, forgeCiHost, forgeReleases, forgeRunRecords, forgeRunSink, forgeRunStatus } from './capabilities'

describe('the capabilities Forge v0 lacks', () => {
  it.each([
    ['change requests', forgeChangeRequests, "Forge v0 has no change requests; they are on the mirror's host"],
    ['a CI host', forgeCiHost, "Forge v0 has no runners; runs happen on the mirror's host"],
    ['run status', forgeRunStatus, 'Forge v0 shows no run state'],
    ['run records', forgeRunRecords, 'Forge v0 shows no run state'],
    ['a run sink', forgeRunSink, 'Forge v0 shows no run state'],
    ['releases', forgeReleases, 'Forge v0 has no release pages; the artifact host holds release manifests'],
  ] as const)('answers %s absent with the contract sentence', (_name, factory, reason) => {
    expect(factory()).toEqual({ value: null, reason })
  })
})
