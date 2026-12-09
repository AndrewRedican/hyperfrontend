/* lint-disable workspace/lib-require-jsdoc-example */
import type { Inflate } from 'node:zlib'
import { createInflate } from 'node:zlib'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'

/** Which size of an object passed the bound. */
export type RefusedPart = 'object' | 'delta-base' | 'delta-result'

/** What the check refused, and why. */
export type PackRefusal = TooLarge | Malformed

/** An object whose declared size passed the bound. */
export interface TooLarge {
  /** Always `object-too-large`. */
  readonly reason: 'object-too-large'
  /** Its place in the pack, from 0. */
  readonly index: number
  /** The size that passed the bound. */
  readonly size: number
  /** Which size it was. */
  readonly part: RefusedPart
}

/** A body that is not what Git sends. */
export interface Malformed {
  /** Always `pack-malformed`. */
  readonly reason: 'pack-malformed'
}

/** One command of a push: the ref it changes. */
export interface PushCommand {
  /** The ref's full name. */
  readonly ref: string
}

/** The check of one push's body, fed chunk by chunk. */
export interface PackCheck {
  /** Judges every byte of a chunk; resolves `true` when the chunk may be forwarded, `false` once the push is refused. */
  write(chunk: Buffer): Promise<boolean>
  /** Judges the end of the body; answers `false` when it ended where a push may not. */
  end(): boolean
  /** The refusal, once there is one. */
  refusal(): PackRefusal | null
  /** The commands read, in the order sent. */
  commands(): readonly PushCommand[]
  /** The first command's capabilities. */
  capabilities(): readonly string[]
  /** Whether the body was a lone flush, Git's probe before a large push. */
  probe(): boolean
}

/** Where the reading stands. */
type Phase = 'commands' | 'options' | 'header' | 'entry' | 'data' | 'trailer' | 'done' | 'refused'

// note: The bounds of a pkt-line's length, the four digits included.
const LEAST_PKT = 5
const MOST_PKT = 65520

// note: The most bytes a varint of an entry's header, an offset or a delta's size takes.
const MOST_VARINT = 10

const HEX = /^[0-9a-f]+$/

/**
 * Builds the check of a push's body: the commands, the pack header, each entry's header and data, and the trailer. Every object's declared
 * size, each delta's data, base and result is judged against the bound before Git acts on it.
 *
 * @param bound - The most bytes any object, delta, base or result may have.
 * @param idBytes - The repository's object id length: 20, or 32 for SHA-256.
 * @returns The check, before its first byte.
 */
export function createPackCheck(bound: number, idBytes: number): PackCheck {
  const hexLength = idBytes * 2
  let phase: Phase = 'commands'
  let failure: PackRefusal | null = null
  let held = Buffer.alloc(0)
  let shallowAllowed = true
  let sawLine = false
  let lone = false
  const found: PushCommand[] = []
  let caps: readonly string[] = []
  let offset = 0
  let count = 0
  let index = 0
  let entryType = 0
  let declared = 0
  let produced = 0
  let deltaHead: number[] = []
  let inflater: Inflate | null = null
  let ended = false
  let broken = false

  const refuse = (refusal: PackRefusal): false => {
    phase = 'refused'
    failure = refusal
    inflater?.destroy()
    return false
  }
  const malformed = (): false => refuse({ reason: 'pack-malformed' })

  const line = (payload: string): boolean => {
    const text = payload.endsWith('\n') ? payload.slice(0, -1) : payload
    if (phase === 'options') return true
    if (text.startsWith('shallow ')) {
      const id = text.slice('shallow '.length)
      return shallowAllowed && id.length === hexLength && HEX.test(id) ? true : malformed()
    }
    const nul = text.indexOf('\0')
    if ((found.length === 0) !== (nul !== -1)) return malformed()
    const command = nul === -1 ? text : text.slice(0, nul)
    const [before = '', after = '', ref = '', ...rest] = command.split(' ')
    if (rest.length > 0 || ref === '' || [before, after].some((id) => id.length !== hexLength || !HEX.test(id))) return malformed()
    if (nul !== -1)
      caps = text
        .slice(nul + 1)
        .split(' ')
        .filter((cap) => cap !== '')
    shallowAllowed = false
    found.push(freeze({ ref }))
    return true
  }

  const flush = (): boolean => {
    if (phase === 'options') {
      phase = 'header'
      return true
    }
    if (found.length === 0) {
      if (sawLine) return malformed()
      lone = true
      phase = 'done'
      return true
    }
    phase = caps.includes('push-options') ? 'options' : 'header'
    return true
  }

  const readCommands = (): boolean => {
    while (held.length >= 4 && (phase === 'commands' || phase === 'options')) {
      const digits = held.subarray(0, 4).toString('latin1')
      if (!/^[0-9a-f]{4}$/.test(digits)) return malformed()
      const length = parseInt(digits, 16)
      if (length === 0) {
        held = held.subarray(4)
        offset += 4
        if (!flush()) return false
        continue
      }
      if (length < LEAST_PKT || length > MOST_PKT) return malformed()
      if (held.length < length) return true
      const payload = held.subarray(4, length).toString('utf8')
      held = held.subarray(length)
      offset += length
      sawLine = true
      if (!line(payload)) return false
    }
    return true
  }

  const readHeader = (): boolean => {
    if (held.length < 12) return true
    const version = held.readUInt32BE(4)
    if (held.subarray(0, 4).toString('latin1') !== 'PACK' || (version !== 2 && version !== 3)) return malformed()
    count = held.readUInt32BE(8)
    held = held.subarray(12)
    offset = 12
    phase = count === 0 ? 'trailer' : 'entry'
    return true
  }

  // how: an entry's header is gathered whole before it is judged, so every byte of it is read here or not at all
  const readEntry = (): boolean => {
    let position = 0
    const at = (): number | undefined => held[position]
    const first = at()
    if (first === undefined) return true
    entryType = (first >> 4) & 7
    let size = first & 15
    let shift = 4
    let more = (first & 128) !== 0
    position = 1
    while (more) {
      const next = at()
      if (next === undefined) return position < MOST_VARINT ? true : malformed()
      if (position >= MOST_VARINT) return malformed()
      size += (next & 127) * 2 ** shift
      shift += 7
      more = (next & 128) !== 0
      position += 1
      if (size > bound) return refuse({ reason: 'object-too-large', index, size, part: 'object' })
    }
    if (entryType === 0 || entryType === 5) return malformed()
    if (entryType === 6) {
      let back = 0
      let groups = 0
      for (;;) {
        const next = at()
        if (next === undefined) return groups < MOST_VARINT ? true : malformed()
        if (groups >= MOST_VARINT) return malformed()
        back = groups === 0 ? next & 127 : (back + 1) * 128 + (next & 127)
        groups += 1
        position += 1
        if ((next & 128) === 0) break
      }
      const base = offset - back
      if (back === 0 || base < 12) return malformed()
    }
    if (entryType === 7) {
      if (held.length < position + idBytes) return true
      position += idBytes
    }
    held = held.subarray(position)
    offset += position
    declared = size
    produced = 0
    deltaHead = []
    ended = false
    broken = false
    const current = createInflate()
    current.on('data', (output: Buffer) => {
      produced += output.length
      if (entryType >= 6 && deltaHead.length < 20) deltaHead.push(...output.subarray(0, 20 - deltaHead.length))
      // why: output past the declared size is malformed, and the inflater is stopped at once so a small input never inflates past what was admitted
      if (produced > declared) current.destroy()
    })
    current.on('end', () => {
      ended = true
    })
    current.on('error', () => {
      broken = true
    })
    inflater = current
    phase = 'data'
    return true
  }

  const deltaSizes = (): readonly number[] | null => {
    const sizes: number[] = []
    let position = 0
    for (let which = 0; which < 2; which++) {
      let value = 0
      let shift = 0
      for (let step = 0; ; step++) {
        const next = deltaHead[position]
        if (next === undefined || step >= MOST_VARINT) return null
        value += (next & 127) * 2 ** shift
        shift += 7
        position += 1
        if ((next & 128) === 0) break
      }
      sizes.push(value)
    }
    return sizes
  }

  const judgeOutput = (): boolean => {
    if (entryType < 6) return true
    const sizes = deltaSizes()
    if (sizes === null) return ended || deltaHead.length >= 20 ? malformed() : true
    const [base = 0, result = 0] = sizes
    if (base > bound) return refuse({ reason: 'object-too-large', index, size: base, part: 'delta-base' })
    if (result > bound) return refuse({ reason: 'object-too-large', index, size: result, part: 'delta-result' })
    return true
  }

  const feedData = async (): Promise<boolean> => {
    const current = inflater as Inflate
    const before = current.bytesWritten
    const slice = held
    await createPromise<void>((resolve) => {
      current.once('close', () => resolve())
      current.write(slice, () => resolve())
    })
    if (!ended && !current.destroyed) await createPromise<void>((resolve) => setImmediate(resolve))
    if (current.destroyed && !ended) broken = true
    if (broken || !judgeOutput()) return broken ? malformed() : false
    if (!ended) {
      offset += slice.length
      held = Buffer.alloc(0)
      return true
    }
    const used = current.bytesWritten - before
    if (produced !== declared) return malformed()
    held = held.subarray(used)
    offset += used
    index += 1
    inflater = null
    phase = index === count ? 'trailer' : 'entry'
    return true
  }

  return freeze({
    write: async (chunk: Buffer) => {
      if (phase === 'refused') return false
      held = Buffer.concat([held, chunk])
      for (;;) {
        const before = held.length
        const was = phase
        const progressed =
          phase === 'commands' || phase === 'options'
            ? readCommands()
            : phase === 'header'
              ? readHeader()
              : phase === 'entry'
                ? readEntry()
                : phase === 'data'
                  ? held.length > 0
                    ? await feedData()
                    : true
                  : phase === 'trailer'
                    ? held.length <= idBytes || malformed()
                    : held.length === 0 || malformed()
        if (!progressed) return false
        if (phase === 'trailer' && held.length === idBytes) {
          held = Buffer.alloc(0)
          phase = 'done'
        }
        if ((held.length === before && phase === was) || held.length === 0) return true
      }
    },
    end: () => {
      if (phase === 'refused') return false
      if (phase === 'done' || (phase === 'header' && held.length === 0)) return true
      return malformed()
    },
    refusal: () => failure,
    commands: () => found,
    capabilities: () => caps,
    probe: () => lone,
  })
}
