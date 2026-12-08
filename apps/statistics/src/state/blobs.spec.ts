import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { directoryReportBlobs } from './blobs'

const DIGEST = '2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae'

describe('directoryReportBlobs', () => {
  const temp = useTempDir()

  it('holds nothing before its first report', () => {
    expect(directoryReportBlobs(temp.path).held()).toBe(0)
  })

  it('reads back the bytes it stored under their digest', async () => {
    const blobs = directoryReportBlobs(temp.path)
    await blobs.put(DIGEST, Buffer.from('foo'))
    expect(Buffer.from((await blobs.get(DIGEST)) ?? []).toString()).toBe('foo')
  })

  it('counts the bytes it holds', async () => {
    const blobs = directoryReportBlobs(temp.path)
    await blobs.put(DIGEST, Buffer.from('foo'))
    expect(blobs.held()).toBe(3)
  })

  it('answers null for a digest it holds no bytes of', async () => {
    expect(await directoryReportBlobs(temp.path).get(DIGEST)).toBeNull()
  })

  it('removes the bytes of a replaced report', async () => {
    const blobs = directoryReportBlobs(temp.path)
    await blobs.put(DIGEST, Buffer.from('foo'))
    await blobs.remove(DIGEST)
    expect({ read: await blobs.get(DIGEST), held: blobs.held() }).toEqual({ read: null, held: 0 })
  })
})
