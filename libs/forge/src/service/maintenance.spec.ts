import type { AuditActor } from '@hyperfrontend/server/store'
import type { MaintenanceBench, MaintenanceBenchSetup } from './__test-utils__/maintenance'
import type { GitStandIn } from './__test-utils__/mirrors'
import type { BufferedCall } from './git/run'
import type { ProfileRecord, RepositoryRecord } from './registry/documents'
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { maintenanceBench } from './__test-utils__/maintenance'
import { MIRRORED_ID } from './__test-utils__/mirrors'
import { MAINTENANCE_SCHEDULE } from './maintenance'

const OTHER_ID = 'b'.repeat(32)
const DAY_MS = 86400000
const OWNER: AuditActor = {
  issuer: 'https://one.test',
  subject: 'owner',
  tenant: 'forge',
  credential: { kind: 'session', id: 's1', via: null },
}

/**
 * Names the Git command of a call of maintenance.
 *
 * @param call - A buffered call the bench saw.
 * @returns `gc`, `count-objects` or `for-each-ref`.
 */
function commandOf(call: BufferedCall): string {
  return call.args.find((argument) => ['gc', 'count-objects', 'for-each-ref'].includes(argument)) as string
}

/**
 * Tells whether a call runs a Git command.
 *
 * @param call - A buffered call.
 * @param command - The command's name.
 * @returns `true` for a call of that command.
 */
function isCommand(call: BufferedCall, command: string): boolean {
  return commandOf(call) === command
}

describe('the schedule of maintenance', () => {
  const temp = useTempDir()

  it('is named maintenance, every six hours, its turns an hour long at the default bound of a background call', async () => {
    const { schedule } = await maintenanceBench({ root: temp.path })
    expect({ name: schedule.name, everyMs: schedule.everyMs, maxTurnMs: schedule.maxTurnMs, memory: schedule.memory }).toEqual({
      name: 'maintenance',
      everyMs: 21600000,
      maxTurnMs: 3600000,
      memory: undefined,
    })
  })

  it('gives its turns three times a longer bound of a background call', async () => {
    const { schedule } = await maintenanceBench({ root: temp.path, backgroundTimeoutMs: 1800000 })
    expect(schedule.maxTurnMs).toBe(5400000)
  })

  it('does nothing while the instance does not hold its lease', async () => {
    const { bench, turn } = await maintenanceBench({ root: temp.path })
    await bench.repository('widgets', null)
    bench.state.held = false
    await turn()
    expect(bench.calls).toEqual([])
  })
})

describe('a turn of maintenance', () => {
  const temp = useTempDir()

  /**
   * Builds a bench with the repository `acme/widgets`, holding one commit on `main`.
   *
   * @param over - What differs from the bench's own.
   * @returns The bench.
   */
  const maintained = async (over: Partial<MaintenanceBenchSetup> = {}): Promise<MaintenanceBench> => {
    const built = await maintenanceBench({ root: temp.path, ...over })
    await built.bench.repository('widgets', null)
    built.bench.send(built.bench.directory(MIRRORED_ID), `${built.bench.commit('one')}:refs/heads/main`)
    return built
  }

  /**
   * Builds a stand-in that does something of the spec's once the real call of a command has ended, and answers what that call did.
   *
   * @param command - The command's name.
   * @param then - What the spec does after the call.
   * @returns The stand-in.
   */
  const after =
    (command: string, then: (call: BufferedCall) => void | Promise<void>): GitStandIn =>
    async (call, real) => {
      const result = await real(call)
      if (isCommand(call, command)) await then(call)
      return result
    }

  it("removes a cut push's quarantine from the object store", async () => {
    const { bench, turn } = await maintained()
    const quarantine = join(bench.directory(MIRRORED_ID), 'objects', 'tmp_objdir-incoming-AbCdEf')
    mkdirSync(join(quarantine, 'pack'), { recursive: true })
    writeFileSync(join(quarantine, 'pack', 'tmp_pack_x'), 'cut')
    await turn()
    expect(existsSync(quarantine)).toBe(false)
  })

  it("removes a cut fetch's temporary files of a pack, however new, and nothing else there", async () => {
    const { bench, turn } = await maintained()
    const packs = join(bench.directory(MIRRORED_ID), 'objects', 'pack')
    for (const name of ['tmp_pack_AbCdEf', 'tmp_idx_AbCdEf', 'kept.keep']) writeFileSync(join(packs, name), 'cut')
    await turn()
    expect(readdirSync(packs)).toEqual(['kept.keep'])
  })

  it('records the refs no push recorded, as a reconciliation', async () => {
    const { bench, turn } = await maintained()
    await turn()
    expect(await bench.actions()).toEqual([['refs.reconciled', expect.objectContaining({ created: 1, refs: 'refs/heads/main' })]])
  })

  it('leaves the locked step of a repository another holds to a later turn, and still packs and measures it', async () => {
    const { bench, registry, turn } = await maintained()
    const quarantine = join(bench.directory(MIRRORED_ID), 'objects', 'tmp_objdir-incoming-AbCdEf')
    mkdirSync(quarantine)
    const unlock = registry.locks.tryAcquire(MIRRORED_ID)
    await turn()
    unlock?.()
    expect({ quarantine: existsSync(quarantine), calls: bench.calls.map(commandOf), codes: bench.codes() }).toEqual({
      quarantine: true,
      calls: ['gc', 'count-objects'],
      codes: [],
    })
  })

  it('gives the lock and the background slot back after each repository', async () => {
    const { runtime, registry, turn } = await maintained()
    await turn()
    const unlock = registry.locks.tryAcquire(MIRRORED_ID)
    unlock?.()
    expect({ lock: unlock !== null, slots: runtime.pools.background.inUse() }).toEqual({ lock: true, slots: 0 })
  })

  it('packs with a call of its own settings, in the foreground, bounded as a background call and naming the repository', async () => {
    const { bench, turn } = await maintained({ backgroundTimeoutMs: 120000 })
    await turn()
    const gc = bench.calls.find((call) => isCommand(call, 'gc'))
    expect({ args: gc?.args, repository: gc?.repository, timeoutMs: gc?.timeoutMs }).toEqual({
      args: [
        '-c',
        'gc.auto=6700',
        '-c',
        'gc.autoDetach=false',
        '-c',
        'pack.threads=1',
        '-c',
        'pack.windowMemory=64m',
        '-c',
        'pack.deltaCacheSize=32m',
        '--git-dir',
        bench.directory(MIRRORED_ID),
        'gc',
        '--auto',
        '--quiet',
      ],
      repository: MIRRORED_ID,
      timeoutMs: 120000,
    })
  })

  it("leaves the repository's lock free while its gc runs, so a push lands without waiting for it", async () => {
    const free: boolean[] = []
    const built = await maintained({
      git: async (call, real) => {
        if (!isCommand(call, 'gc')) return real(call)
        // how: the real gc is in flight from here on, and what follows runs before the loop can hear that it ended
        const running = real(call)
        const unlock = built.registry.locks.tryAcquire(MIRRORED_ID)
        free.push(unlock !== null)
        unlock?.()
        return running
      },
    })
    await built.turn()
    expect(free).toEqual([true])
  })

  it('has a deletion during its gc refused as repository-busy, with the record and the directory left in place', async () => {
    const refusals: unknown[] = []
    const built = await maintained({
      git: async (call, real) => {
        if (!isCommand(call, 'gc')) return real(call)
        // how: the real gc is in flight from here on, and the deletion reads the calls in flight before the loop can hear that it ended
        const running = real(call)
        const stored = await built.registry.collections.repositories.get('forge', 'acme/widgets')
        await built.registry.repositories
          .delete(stored?.value as RepositoryRecord, stored?.version as number, OWNER, new AbortController().signal)
          .catch((error: unknown) => refusals.push(error))
        return running
      },
    })
    await built.turn()
    expect({
      refusals,
      record: (await built.stored('widgets'))?.id,
      directory: existsSync(built.bench.directory(MIRRORED_ID)),
      closing: built.runtime.git.closing(MIRRORED_ID),
    }).toEqual({
      refusals: [expect.objectContaining({ status: 409, code: 'repository-busy' })],
      record: MIRRORED_ID,
      directory: true,
      closing: false,
    })
  })

  it("measures the repository's size on disk into its record, in bytes, at the instance's time", async () => {
    const { bench, turn, stored } = await maintained({
      git: async (call, real) =>
        isCommand(call, 'count-objects')
          ? {
              ...(await real(call)),
              stdout: Buffer.from(
                'count: 3\nsize: 4\nin-pack: 9\npacks: 1\nsize-pack: 10\nprune-packable: 0\ngarbage: 1\nsize-garbage: 2\n'
              ),
            }
          : real(call),
    })
    bench.clock.now += 5000
    await turn()
    const record = await stored('widgets')
    expect({ sizeBytes: record?.sizeBytes, sizeMeasuredAt: record?.sizeMeasuredAt }).toEqual({
      sizeBytes: 16384,
      sizeMeasuredAt: bench.clock.now,
    })
  })

  it('measures what Git itself counts of a real repository', async () => {
    const { bench, loose, turn, stored } = await maintenanceBench({ root: temp.path })
    await bench.repository('widgets', null)
    // why: Git counts loose objects in whole KiB, of their blocks where the platform has them and of their bytes on Windows, where a commit of one short file comes to 0; a hundred files come to more than 1 KiB anywhere, and stay loose under `gc --auto`
    await loose(bench.directory(MIRRORED_ID), 100)
    await turn()
    expect((await stored('widgets'))?.sizeBytes).toBeGreaterThan(0)
  })

  it('writes no size into the record of a repository whose deletion began beside the count', async () => {
    const built = await maintained({ git: after('count-objects', () => built.runtime.git.close(MIRRORED_ID)) })
    await built.turn()
    expect((await built.stored('widgets'))?.sizeBytes).toBeNull()
  })

  it('writes no record for a repository deleted beside the count', async () => {
    const built = await maintained({
      git: after('count-objects', async () => {
        const { collections } = built.registry
        const found = await collections.repositories.get('forge', 'acme/widgets')
        await collections.repositories.delete('forge', 'acme/widgets', found?.version as number)
      }),
    })
    await built.turn()
    expect(await built.stored('widgets')).toBeNull()
  })

  it('writes no size into a record made again at the path beside the count', async () => {
    const built = await maintained({
      git: after('count-objects', async () => {
        const { collections } = built.registry
        const found = await collections.repositories.get('forge', 'acme/widgets')
        await collections.repositories.put(
          'forge',
          'acme/widgets',
          { ...(found?.value as RepositoryRecord), id: OTHER_ID },
          found?.version as number
        )
      }),
    })
    await built.turn()
    expect(await built.stored('widgets')).toEqual(expect.objectContaining({ id: OTHER_ID, sizeBytes: null }))
  })

  it('reports a repository whose gc failed by a code alone, under the name of its schedule, and measures nothing of it', async () => {
    const { bench, turn, stored } = await maintained({
      git: async (call, real) => (isCommand(call, 'gc') ? { ...(await real(call)), code: 1 } : real(call)),
    })
    await turn()
    expect({ events: bench.events, sizeBytes: (await stored('widgets'))?.sizeBytes }).toEqual({
      events: [
        {
          type: 'failure',
          code: 'maintenance-failed',
          name: 'Error',
          method: null,
          route: null,
          path: null,
          schedule: MAINTENANCE_SCHEDULE,
        },
      ],
      sizeBytes: null,
    })
  })

  it('goes on to the next repository after one that failed', async () => {
    const { bench, turn } = await maintained({
      git: async (call, real) =>
        isCommand(call, 'gc') && call.repository === MIRRORED_ID ? { ...(await real(call)), code: 1 } : real(call),
    })
    await bench.repository('zebra', null, OTHER_ID)
    await turn()
    expect(bench.calls.filter((call) => call.repository === OTHER_ID).map(commandOf)).toEqual(['for-each-ref', 'gc', 'count-objects'])
  })

  it('leaves a repository that is closing alone, reports nothing of it and goes on to the next', async () => {
    const { bench, runtime, turn } = await maintained()
    await bench.repository('zebra', null, OTHER_ID)
    runtime.git.close(MIRRORED_ID)
    await turn()
    expect({ codes: bench.codes(), ran: bench.calls.filter((call) => isCommand(call, 'gc')).map((call) => call.repository) }).toEqual({
      codes: [],
      ran: [OTHER_ID],
    })
  })

  it('makes no call for a record whose directory is missing, and reports nothing of it', async () => {
    const { bench, turn } = await maintained()
    rmSync(bench.directory(MIRRORED_ID), { recursive: true })
    await turn()
    expect({ calls: bench.calls, codes: bench.codes() }).toEqual({ calls: [], codes: [] })
  })
})

describe('a turn of maintenance told to stop', () => {
  const temp = useTempDir()

  /**
   * Builds a bench with `acme/widgets` and `acme/zebra`, whose turn is told to stop where the spec says.
   *
   * @param git - Runs each Git call, with the controller that stops the turn at hand.
   * @returns The bench and the controller.
   */
  const stopping = async (git: (stop: AbortController) => GitStandIn): Promise<{ built: MaintenanceBench; stop: AbortController }> => {
    const stop = new AbortController()
    const built = await maintenanceBench({ root: temp.path, git: git(stop) })
    await built.bench.repository('widgets', null)
    await built.bench.repository('zebra', null, OTHER_ID)
    mkdirSync(join(built.runtime.layout.trash, `${'c'.repeat(32)}-0.git`))
    return { built, stop }
  }

  /**
   * Stops the turn once the count of a repository has ended.
   *
   * @param repository - The repository's id.
   * @returns The stand-in's builder.
   */
  const afterCountOf =
    (repository: string) =>
    (stop: AbortController): GitStandIn =>
    async (call, real) => {
      const result = await real(call)
      if (isCommand(call, 'count-objects') && call.repository === repository) stop.abort()
      return result
    }

  it('maintains no repository after the one it was stopped in', async () => {
    const { built, stop } = await stopping(afterCountOf(MIRRORED_ID))
    await built.turn(stop.signal)
    expect(built.bench.calls.filter((call) => call.repository === OTHER_ID)).toEqual([])
  })

  it('is followed by a turn that starts after the repository it reached, and comes round to the first', async () => {
    const { built, stop } = await stopping(afterCountOf(MIRRORED_ID))
    await built.turn(stop.signal)
    built.bench.calls.length = 0
    await built.turn()
    expect(built.bench.calls.filter((call) => isCommand(call, 'gc')).map((call) => call.repository)).toEqual([OTHER_ID, MIRRORED_ID])
  })

  it('empties no trash once it was stopped in its last repository', async () => {
    const { built, stop } = await stopping(afterCountOf(OTHER_ID))
    built.bench.clock.now += 400 * DAY_MS
    await built.turn(stop.signal)
    expect(readdirSync(built.runtime.layout.trash)).toHaveLength(1)
  })

  it('reports nothing of the call it cut, and maintains no repository after it', async () => {
    const { built, stop } = await stopping((controller) => (call, real) => {
      if (isCommand(call, 'gc')) controller.abort()
      return real(call)
    })
    await built.turn(stop.signal)
    expect({ codes: built.bench.codes(), calls: built.bench.calls.map((call) => [commandOf(call), call.repository]) }).toEqual({
      codes: [],
      calls: [
        ['for-each-ref', MIRRORED_ID],
        ['gc', MIRRORED_ID],
      ],
    })
  })

  it('stops waiting for the background slot, and makes no call', async () => {
    const { built, stop } = await stopping(() => (call, real) => real(call))
    const slot = await built.runtime.pools.background.acquire(false, 1000, stop.signal)
    const turned = built.turn(stop.signal)
    await built.bench.slotAsked(2)
    stop.abort()
    await turned
    slot?.()
    expect({ calls: built.bench.calls, codes: built.bench.codes() }).toEqual({ calls: [], codes: [] })
  })
})

describe("maintenance's keeping of the trash and the profiles", () => {
  const temp = useTempDir()
  const IDLE = 'd'.repeat(32)

  it('removes from the trash what was deleted longer ago than its days, and nothing else', async () => {
    const { bench, runtime, turn } = await maintenanceBench({ root: temp.path, limits: { trashDays: 2 } })
    const old = `${'c'.repeat(32)}-${bench.clock.now - 2 * DAY_MS - 1}.git`
    const young = `${'c'.repeat(32)}-${bench.clock.now - 2 * DAY_MS}.git`
    for (const entry of [old, young, 'not-of-forge']) mkdirSync(join(runtime.layout.trash, entry, 'objects'), { recursive: true })
    await turn()
    expect(readdirSync(runtime.layout.trash).sort()).toEqual([young, 'not-of-forge'].sort())
  })

  it('deletes a profile that is idle and attached to nothing, and counts it out', async () => {
    const { bench, registry, profile, turn } = await maintenanceBench({ root: temp.path })
    await profile(IDLE, { lastSignInAt: bench.clock.now - 180 * DAY_MS - 1 })
    await turn()
    expect({
      profile: await registry.collections.profiles.get('forge', IDLE),
      profiles: (await registry.collections.counters.get('forge', 'instance'))?.value.profiles,
    }).toEqual({ profile: null, profiles: 0 })
  })

  it('walks every page of the profiles', async () => {
    const { bench, registry, profile, turn } = await maintenanceBench({ root: temp.path })
    for (let index = 0; index < 201; index++) {
      await profile(`${index}`.padStart(32, '0'), { lastSignInAt: bench.clock.now - 180 * DAY_MS - 1 })
    }
    await turn()
    expect((await registry.collections.counters.get('forge', 'instance'))?.value.profiles).toBe(0)
  })

  it('keeps a profile that signed in within the idle days', async () => {
    const { bench, registry, profile, turn } = await maintenanceBench({ root: temp.path, limits: { profileIdleDays: 30 } })
    await profile(IDLE, { lastSignInAt: bench.clock.now - 30 * DAY_MS })
    await turn()
    expect(await registry.collections.profiles.get('forge', IDLE)).not.toBeNull()
  })

  it('keeps the profile of an owner, however idle', async () => {
    const { registry, profile, turn } = await maintenanceBench({
      root: temp.path,
      owners: [{ issuer: 'https://one.test', subject: 'the-owner' }],
    })
    await profile(IDLE, { subject: 'the-owner' })
    await turn()
    expect(await registry.collections.profiles.get('forge', IDLE)).not.toBeNull()
  })

  it('deletes an idle profile that shares only its subject, or only its issuer, with an owner', async () => {
    const { registry, profile, turn } = await maintenanceBench({
      root: temp.path,
      owners: [{ issuer: 'https://one.test', subject: 'the-owner' }],
    })
    await profile(IDLE, { issuer: 'https://two.test', subject: 'the-owner' })
    await profile('e'.repeat(32), { subject: 'another' })
    await turn()
    expect((await registry.collections.profiles.list('forge', { limit: 200 })).data).toEqual([])
  })

  it('keeps an idle profile that holds a live token', async () => {
    const { registry, profile, turn } = await maintenanceBench({ root: temp.path })
    await profile(IDLE, {})
    await registry.tokens.issue({ profile: IDLE, issuer: 'https://one.test', subject: IDLE }, 'ci', 'read', 366, null, 'command')
    await turn()
    expect(await registry.collections.profiles.get('forge', IDLE)).not.toBeNull()
  })

  it('deletes an idle profile whose only token has run out', async () => {
    const { bench, registry, profile, turn } = await maintenanceBench({ root: temp.path })
    await profile(IDLE, {})
    await registry.tokens.issue({ profile: IDLE, issuer: 'https://one.test', subject: IDLE }, 'ci', 'read', 1, null, 'command')
    bench.clock.now += DAY_MS
    await turn()
    expect(await registry.collections.profiles.get('forge', IDLE)).toBeNull()
  })

  it('keeps an idle profile that collaborates on a repository', async () => {
    const { bench, registry, profile, turn } = await maintenanceBench({ root: temp.path })
    const { collections } = registry
    await bench.repository('widgets', null)
    await profile(IDLE, {})
    await collections.collaborators.put('forge', `${MIRRORED_ID}/${IDLE}`, { schema: 1, access: 'read', addedAt: 0 }, null)
    await collections.profileAccess.put('forge', `${IDLE}/${MIRRORED_ID}`, { schema: 1, access: 'read', path: 'acme/widgets' }, null)
    await turn()
    expect(await collections.profiles.get('forge', IDLE)).not.toBeNull()
  })

  it('keeps a profile, and its count, that signed in beside the turn', async () => {
    const built = await maintenanceBench({
      root: temp.path,
      liveOf: async (id, real) => {
        const { profiles } = built.registry.collections
        const found = await profiles.get('forge', id)
        await profiles.put(
          'forge',
          id,
          { ...(found?.value as ProfileRecord), lastSignInAt: built.bench.clock.now },
          found?.version as number
        )
        return real(id)
      },
    })
    await built.profile(IDLE, {})
    await built.turn()
    expect({
      lastSignInAt: (await built.registry.collections.profiles.get('forge', IDLE))?.value.lastSignInAt,
      profiles: (await built.registry.collections.counters.get('forge', 'instance'))?.value.profiles,
    }).toEqual({ lastSignInAt: built.bench.clock.now, profiles: 1 })
  })

  it('deletes no profile after it was told to stop', async () => {
    const stop = new AbortController()
    const { registry, profile, turn } = await maintenanceBench({
      root: temp.path,
      liveOf: (id, real) => {
        stop.abort()
        return real(id)
      },
    })
    await profile(IDLE, {})
    await profile('e'.repeat(32), {})
    await turn(stop.signal)
    expect((await registry.collections.profiles.list('forge', { limit: 200 })).data.map((entry) => entry.id)).toEqual(['e'.repeat(32)])
  })
})
