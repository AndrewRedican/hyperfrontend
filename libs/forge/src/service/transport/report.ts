/* lint-disable workspace/lib-require-jsdoc-example */
import type { PackRefusal, PushCommand } from './pack-check'

// note: The most bytes of report one side-band packet carries: 65,515 with side-band-64k, 995 with side-band, the band byte apart.
const BAND_64K = 65515
const BAND_SMALL = 995

/**
 * Frames a payload as a pkt-line.
 *
 * @param payload - The payload's bytes.
 * @returns The length in four hexadecimal digits, then the payload.
 */
export function pkt(payload: Buffer): Buffer {
  return Buffer.concat([Buffer.from((payload.length + 4).toString(16).padStart(4, '0')), payload])
}

/**
 * Writes the line the client prints after `remote:` for a refusal.
 *
 * @param refusal - What the check refused.
 * @param bound - The bound on every object.
 * @returns The line, ending in a line feed.
 */
function errorLine(refusal: PackRefusal, bound: number): string {
  if (refusal.reason === 'pack-malformed') return 'error: the pack is malformed\n'
  const what =
    refusal.part === 'object'
      ? `${refusal.size} bytes`
      : refusal.part === 'delta-base'
        ? `a delta on a base of ${refusal.size} bytes`
        : `a delta to ${refusal.size} bytes`
  return `error: object ${refusal.index} of the pack is ${what}; this instance takes objects of at most ${bound} bytes\n`
}

/**
 * Writes the answer Git itself gives a refused unpack: the report (`unpack <reason>` and an `ng` line per command, then a flush), in band 1
 * after a band 2 line of the error when the client asked for a side band, and nothing at all without `report-status` or
 * `report-status-v2`. One report serves both: v2 differs only by option lines after an `ok`, and a refused unpack has none.
 *
 * @param refusal - What the check refused.
 * @param commands - The commands, in the order sent.
 * @param capabilities - The first command's capabilities.
 * @param bound - The bound on every object.
 * @returns The body of the answer.
 */
export function refusalReport(
  refusal: PackRefusal,
  commands: readonly PushCommand[],
  capabilities: readonly string[],
  bound: number
): Buffer {
  if (!capabilities.includes('report-status') && !capabilities.includes('report-status-v2')) return Buffer.alloc(0)
  const report = Buffer.concat([
    pkt(Buffer.from(refusal.reason === 'pack-malformed' ? 'unpack malformed pack\n' : 'unpack object too large\n')),
    ...commands.map((command) => pkt(Buffer.from(`ng ${command.ref} unpacker error\n`))),
    Buffer.from('0000'),
  ])
  const size = capabilities.includes('side-band-64k') ? BAND_64K : capabilities.includes('side-band') ? BAND_SMALL : 0
  if (size === 0) return report
  const bands: Buffer[] = [pkt(Buffer.concat([Buffer.from([2]), Buffer.from(errorLine(refusal, bound))]))]
  for (let offset = 0; offset < report.length; offset += size)
    bands.push(pkt(Buffer.concat([Buffer.from([1]), report.subarray(offset, offset + size)])))
  return Buffer.concat([...bands, Buffer.from('0000')])
}
