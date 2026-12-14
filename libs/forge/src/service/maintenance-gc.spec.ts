import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { maintenanceBench } from './__test-utils__/maintenance'
import { MIRRORED_ID } from './__test-utils__/mirrors'

// note: Git packs on its own past 6,700 loose objects, which it estimates from one of its 256 directories: of the objects of this many files, 34 land there, above the 27 the threshold allows.
const FILES = 6701

describe("maintenance's gc of a real repository", () => {
  const temp = useTempDir()

  /**
   * Builds a bench whose repository `acme/widgets` holds a commit of that many files, every object loose, and runs one turn.
   *
   * @param files - How many files the commit holds.
   * @returns What the turn's own `count-objects`, read right after its gc, printed, by name.
   */
  const turned = async (files: number): Promise<Readonly<Record<string, string>>> => {
    const counts: string[] = []
    const built = await maintenanceBench({
      root: temp.path,
      git: async (call, real) => {
        const result = await real(call)
        if (call.args.includes('count-objects')) counts.push(result.stdout.toString('utf8'))
        return result
      },
    })
    await built.bench.repository('widgets', null)
    await built.loose(built.bench.directory(MIRRORED_ID), files)
    await built.turn()
    return fromEntries(
      counts
        .join('')
        .split(/\r?\n/)
        .filter((line) => line !== '')
        .map((line) => line.split(': ') as [string, string])
    )
  }

  it('packs a repository of more loose objects than 6,700 in one turn, its gc returning only once it had', async () => {
    const counted = await turned(FILES)
    expect({ loose: counted['count'], packed: counted['in-pack'], packs: counted['packs'] }).toEqual({
      loose: '0',
      packed: `${FILES + 2}`,
      packs: '1',
    })
  })

  it('packs nothing of a repository below the threshold', async () => {
    const counted = await turned(10)
    expect({ loose: counted['count'], packs: counted['packs'] }).toEqual({ loose: '12', packs: '0' })
  })
})
