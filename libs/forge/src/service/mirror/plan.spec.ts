import type { MirrorPush } from './plan'
import { describe, expect, it } from '@hyperfrontend/testing'
import { BATCH_CHARACTERS, BATCH_REFS, batchesOf, planMirror, pushArguments, readPushReport, readRefLines } from './plan'

const ONE = '1'.repeat(40)
const TWO = '2'.repeat(40)
const THREE = '3'.repeat(40)
const MAIN = 'refs/heads/main'

/**
 * Plans one ref from what each side holds of it.
 *
 * @param local - The object id Forge holds, or `null`.
 * @param remote - The object id the remote holds, or `null`.
 * @param mirrored - The object id last mirrored, or `null`.
 * @returns The plan, its map of equal refs as entries.
 */
function planOf(local: string | null, remote: string | null, mirrored: string | null): Record<string, unknown> {
  const plan = planMirror(
    new Map(local === null ? [] : [[MAIN, local]]),
    new Map(remote === null ? [] : [[MAIN, remote]]),
    mirrored === null ? {} : { [MAIN]: mirrored }
  )
  return { ...plan, same: [...plan.same] }
}

const NOTHING = { same: [], pushes: [], checks: [], deleted: [], extra: [], gone: [] }

describe('the plan of a push mirror', () => {
  it('records a ref both sides hold alike, never mirrored', () => {
    expect(planOf(ONE, ONE, null)).toEqual({ ...NOTHING, same: [[MAIN, ONE]] })
  })

  it('records a ref both sides hold alike, whatever was mirrored before', () => {
    expect(planOf(ONE, ONE, TWO)).toEqual({ ...NOTHING, same: [[MAIN, ONE]] })
  })

  it('creates a ref the remote lacks and never had from Forge', () => {
    expect(planOf(ONE, null, null)).toEqual({ ...NOTHING, pushes: [{ ref: MAIN, local: ONE, expect: null }] })
  })

  it('leaves alone a ref someone deleted on the remote after Forge mirrored it', () => {
    expect(planOf(ONE, null, ONE)).toEqual({ ...NOTHING, deleted: [MAIN] })
  })

  it('updates a ref the remote still holds as Forge last mirrored it', () => {
    expect(planOf(TWO, ONE, ONE)).toEqual({ ...NOTHING, pushes: [{ ref: MAIN, local: TWO, expect: ONE }] })
  })

  it('checks the history of a ref the remote holds at a value Forge never mirrored', () => {
    expect(planOf(TWO, ONE, null)).toEqual({ ...NOTHING, checks: [{ ref: MAIN, local: TWO, remote: ONE }] })
  })

  it('checks the history of a ref the remote moved away from what Forge mirrored', () => {
    expect(planOf(TWO, THREE, ONE)).toEqual({ ...NOTHING, checks: [{ ref: MAIN, local: TWO, remote: THREE }] })
  })

  it('deletes a ref Forge no longer holds while the remote still holds what Forge mirrored', () => {
    expect(planOf(null, ONE, ONE)).toEqual({ ...NOTHING, pushes: [{ ref: MAIN, local: null, expect: ONE }] })
  })

  it('leaves alone a ref the remote holds that Forge lacks and never mirrored', () => {
    expect(planOf(null, ONE, null)).toEqual({ ...NOTHING, extra: [MAIN] })
  })

  it('leaves alone a ref Forge deleted that the remote moved meanwhile', () => {
    expect(planOf(null, TWO, ONE)).toEqual({ ...NOTHING, extra: [MAIN] })
  })

  it('forgets a ref neither side holds any more', () => {
    expect(planOf(null, null, ONE)).toEqual({ ...NOTHING, gone: [MAIN] })
  })

  it('lists every ref once, in the order of the names', () => {
    const plan = planMirror(
      new Map([
        ['refs/tags/v1', ONE],
        ['refs/heads/b', ONE],
      ]),
      new Map([['refs/heads/a', TWO]]),
      { 'refs/heads/a': TWO, 'refs/heads/b': TWO }
    )
    expect(plan.pushes.map((push) => push.ref)).toEqual(['refs/heads/a', 'refs/tags/v1'])
  })

  it('is frozen', () => {
    expect(Object.isFrozen(planMirror(new Map(), new Map(), {}))).toBe(true)
  })
})

describe('the arguments of one ref of a push', () => {
  it('lease a new ref on the remote lacking it', () => {
    expect(pushArguments({ ref: 'refs/heads/new', local: ONE, expect: null })).toEqual([
      '--force-with-lease=refs/heads/new:',
      `${ONE}:refs/heads/new`,
    ])
  })

  it('lease an update on the value the remote is expected to hold, and send the object by its id', () => {
    expect(pushArguments({ ref: MAIN, local: TWO, expect: ONE })).toEqual([`--force-with-lease=${MAIN}:${ONE}`, `${TWO}:${MAIN}`])
  })

  it('lease a deletion on the value the remote is expected to hold', () => {
    expect(pushArguments({ ref: 'refs/tags/v1', local: null, expect: ONE })).toEqual([
      `--force-with-lease=refs/tags/v1:${ONE}`,
      ':refs/tags/v1',
    ])
  })
})

describe('the pushes of one run', () => {
  /**
   * Lists refs to send, each named after its place.
   *
   * @param count - How many.
   * @param tail - What every name ends with.
   * @returns The refs.
   */
  const pushes = (count: number, tail = ''): MirrorPush[] =>
    Array.from({ length: count }, (_, index) => ({ ref: `refs/heads/b${index}${tail}`, local: ONE, expect: null }))

  it('hold a hundred refs each at most', () => {
    expect(batchesOf(pushes(250)).map((batch) => batch.length)).toEqual([BATCH_REFS, BATCH_REFS, 50])
  })

  it('keep the refs in their order', () => {
    expect(
      batchesOf(pushes(101))
        .flat()
        .map((push) => push.ref)
    ).toEqual(pushes(101).map((push) => push.ref))
  })

  it('are none for no ref', () => {
    expect(batchesOf([])).toEqual([])
  })

  it('hold no more characters of arguments than a command line takes on every platform', () => {
    const sizes = batchesOf(pushes(100, 'x'.repeat(1000))).map((batch) =>
      batch.reduce((sum, push) => sum + pushArguments(push).join(' ').length, 0)
    )
    expect(sizes.every((size) => size <= BATCH_CHARACTERS)).toBe(true)
  })

  it('split a hundred long refs over several', () => {
    expect(batchesOf(pushes(100, 'x'.repeat(1000))).length > 1).toBe(true)
  })

  it('send alone a ref whose own arguments pass the bound', () => {
    const long = { ref: `refs/heads/${'x'.repeat(BATCH_CHARACTERS)}`, local: ONE, expect: null }
    expect(batchesOf([...pushes(1), long, ...pushes(1)]).map((batch) => batch.length)).toEqual([1, 1, 1])
  })
})

describe('the refs Git printed', () => {
  it('are read from the lines of for-each-ref, an object id, a space and a name', () => {
    expect([...readRefLines(`${ONE} refs/heads/main\n${TWO} refs/tags/v1\n`, ' ')]).toEqual([
      ['refs/heads/main', ONE],
      ['refs/tags/v1', TWO],
    ])
  })

  it('are read from the lines of ls-remote, an object id, a tab and a name', () => {
    expect([...readRefLines(`${ONE}\trefs/heads/main\n`, '\t')]).toEqual([['refs/heads/main', ONE]])
  })

  it('leave out the peeled line of an annotated tag', () => {
    expect([...readRefLines(`${ONE}\trefs/tags/v1\n${TWO}\trefs/tags/v1^{}\n`, '\t')]).toEqual([['refs/tags/v1', ONE]])
  })

  it('leave out every ref that is neither a branch nor a tag', () => {
    expect([...readRefLines(`${ONE}\trefs/pull/1/head\n${ONE}\tHEAD\n${ONE}\trefs/other/refs/heads/x\n`, '\t')]).toEqual([])
  })

  it('are read from lines that end as Windows ends them', () => {
    expect([...readRefLines(`${ONE} refs/heads/main\r\n${TWO} refs/heads/next\r\n`, ' ')]).toEqual([
      ['refs/heads/main', ONE],
      ['refs/heads/next', TWO],
    ])
  })

  it('leave out a line without an object id', () => {
    expect([...readRefLines(' refs/heads/main\nrefs/heads/next\n', ' ')]).toEqual([])
  })

  it('keep a branch named in another script', () => {
    expect([...readRefLines(`${ONE} refs/heads/ветка\n`, ' ')]).toEqual([['refs/heads/ветка', ONE]])
  })
})

describe('the report of a push', () => {
  const TO = 'To https://git.acme.example/acme/widgets.git\n'

  it('counts as taken a ref updated, created, deleted, forced or already there', () => {
    const lines = [
      ` \t${TWO}:refs/heads/main\t${'1'.repeat(7)}..${'2'.repeat(7)}`,
      `*\t${ONE}:refs/heads/new\t[new branch]`,
      '-\t:refs/tags/v1\t[deleted]',
      `+\t${ONE}:refs/heads/forced\t${'2'.repeat(7)}...${'1'.repeat(7)} (forced update)`,
      `=\t${ONE}:refs/heads/same\t[up to date]`,
    ]
    expect(readPushReport(`${TO}${lines.join('\n')}\nDone\n`)).toEqual({
      taken: ['refs/heads/main', 'refs/heads/new', 'refs/tags/v1', 'refs/heads/forced', 'refs/heads/same'],
      stale: [],
      refused: [],
    })
  })

  it('counts as stale a ref the remote no longer held as expected', () => {
    expect(readPushReport(`${TO}!\t${ONE}:refs/heads/main\t[rejected] (stale info)\nDone\n`)).toEqual({
      taken: [],
      stale: ['refs/heads/main'],
      refused: [],
    })
  })

  it('counts as stale a deletion the remote no longer held as expected', () => {
    expect(readPushReport(`${TO}!\t(delete):refs/tags/v1\t[rejected] (stale info)\n`).stale).toEqual(['refs/tags/v1'])
  })

  it('counts as refused a ref the remote would not take for any other reason', () => {
    expect(readPushReport(`${TO}!\t:refs/heads/kept\t[remote rejected] (deletion prohibited)\nDone\n`)).toEqual({
      taken: [],
      stale: [],
      refused: ['refs/heads/kept'],
    })
  })

  it('reads lines that end as Windows ends them', () => {
    expect(readPushReport(`${TO}!\t${ONE}:refs/heads/main\t[rejected] (stale info)\r\nDone\r\n`).stale).toEqual(['refs/heads/main'])
  })

  it('reads nothing from a line of fewer than three fields', () => {
    expect(readPushReport(`${TO}*\trefs/heads/half\nDone\n`)).toEqual({ taken: [], stale: [], refused: [] })
  })

  it('reads nothing from a push that printed nothing', () => {
    expect(readPushReport('')).toEqual({ taken: [], stale: [], refused: [] })
  })

  it('is frozen', () => {
    expect(Object.isFrozen(readPushReport(''))).toBe(true)
  })
})
