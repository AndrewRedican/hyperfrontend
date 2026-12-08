import { posix } from 'node:path'
import { gzipSync } from 'node:zlib'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** How one entry of a test tarball is written. */
export interface TarEntryDraft {
  /** The path the archive names, `package/` included. */
  readonly path: string
  /** The content. */
  readonly content: string | Buffer
  /** The type flag; `0` when omitted. */
  readonly type?: string
  /** Whether a pax header names the path, as npm writes one for a long path; the ustar name then holds a stand-in. */
  readonly pax?: boolean
  /** The ustar magic; `ustar` when omitted. */
  readonly magic?: string
}

/**
 * One ustar header block.
 *
 * @param path - The path, split into prefix and name where it is longer than 100 bytes.
 * @param size - The content's size.
 * @param type - The type flag.
 * @param magic - The ustar magic the header carries.
 * @returns The block.
 */
function header(path: string, size: number, type: string, magic: string): Buffer {
  const block = Buffer.alloc(512)
  const split = path.length > 100 ? path.lastIndexOf(posix.sep, 155) : -1
  block.write(split === -1 ? path : path.slice(split + 1), 0, 100)
  if (split !== -1) block.write(path.slice(0, split), 345, 155)
  block.write('000644 \0', 100)
  block.write(`${size.toString(8).padStart(11, '0')}\0`, 124)
  block.write('16677035344\0', 136)
  block.write(type, 156)
  block.write(magic, 257)
  block.write('00', 263)
  block.fill(0x20, 148, 156)
  let sum = 0
  for (const byte of block) sum += byte
  block.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148)
  return block
}

/**
 * One entry: its header and its content padded to a block.
 *
 * @param path - A path inside the package.
 * @param content - The file's bytes.
 * @param type - The type flag.
 * @param magic - The ustar magic the header carries.
 * @returns The bytes.
 */
function entry(path: string, content: Buffer, type: string, magic: string): Buffer {
  return Buffer.concat([header(path, content.length, type, magic), content, Buffer.alloc((512 - (content.length % 512)) % 512)])
}

/**
 * The pax body npm writes before a long path: `path`, `mtime` and `size` records, each with its own length first.
 *
 * @param path - A path inside the package.
 * @param size - The size of the file it names.
 * @returns The records, each with its own length first.
 */
export function paxBody(path: string, size: number): Buffer {
  const record = (text: string): string => {
    let length = text.length + 3
    while (`${length} ${text}\n`.length !== length) length += 1
    return `${length} ${text}\n`
  }
  return Buffer.from(`${record(`path=${path}`)}${record('mtime=499162500')}${record(`size=${size}`)}`)
}

/**
 * Writes a gzipped tarball in memory as `npm pack` writes one, or with one thing changed.
 *
 * @param drafts - The entries.
 * @param end - The zero blocks that end the archive; two when omitted.
 * @returns The tarball's bytes.
 */
export function tarball(drafts: readonly TarEntryDraft[], end = 2): Buffer {
  const parts = drafts.flatMap((draft) => {
    const content = typeof draft.content === 'string' ? Buffer.from(draft.content) : draft.content
    const magic = draft.magic ?? 'ustar'
    const own = entry(draft.pax === true ? 'package/PaxHeader' : draft.path, content, draft.type ?? '0', magic)
    return draft.pax === true
      ? [entry(posix.join('PaxHeader', posix.basename(draft.path)), paxBody(draft.path, content.length), 'x', magic), own]
      : [own]
  })
  return gzipSync(Buffer.concat([...parts, Buffer.alloc(512 * end)]))
}

/**
 * A package's tarball from its files, each under `package/`.
 *
 * @param files - The content of each file by its path inside the package; a manifest object is written as JSON.
 * @returns The tarball's bytes.
 */
export function packageTarball(files: Readonly<Record<string, string | Buffer | object>>): Buffer {
  return tarball(
    entries(files).map(([path, content]) => ({
      path: posix.join('package', path),
      content: typeof content === 'string' || Buffer.isBuffer(content) ? content : stringify(content),
    }))
  )
}

/** A package with a file of every role: its own ESM and CommonJS, shared code, a bundled workspace and npm package, browser bundles, declarations, documents, licences, an executable and a file of no kind. */
export const EVERY_ROLE: Readonly<Record<string, string | Buffer | object>> = {
  'package.json': {
    name: '@acme/sample',
    version: '1.2.3',
    sideEffects: false,
    exports: {
      '.': { types: './index.d.ts', import: './index.mjs', require: './index.cjs' },
      './tools': { node: { import: './tools.mjs' }, default: './tools.cjs' },
      './styles': ['./missing.css', './styles.css'],
      './gone': null,
      './package.json': './package.json',
    },
  },
  'index.mjs': [
    "import { shared } from './_shared/shared.mjs'",
    "import { util } from './_dependencies/@hyperfrontend/util/index.mjs'",
    "export { pick } from './_dependencies/lodash-es/pick.mjs'",
    "export const small = () => 'small'",
    'export const large = () => shared(util(Array.from({ length: 50 }, (_, index) => `item ${index}`).join(", ")))',
    "export const later = () => import('./lazy.mjs')",
    '',
  ].join('\n'),
  'index.cjs':
    "const { shared } = require('./_shared/shared.cjs')\nconst name = 'x'\nrequire(name)\nexports.small = () => shared('small')\n",
  'tools.mjs': "import { util } from './_dependencies/@hyperfrontend/util/index.mjs'\nexport const tool = () => util('tool')\n",
  'tools.cjs': "exports.tool = () => 'tool'\n",
  'lazy.mjs': "export const lazy = 'a module loaded later'\n",
  '_shared/shared.mjs': 'export const shared = (text) => `shared ${text}`\n',
  '_shared/shared.cjs': 'exports.shared = (text) => `shared ${text}`\n',
  '_dependencies/@hyperfrontend/util/index.mjs': 'export const util = (text) => text.toUpperCase()\n',
  '_dependencies/lodash-es/pick.mjs': 'export const pick = (value, key) => value[key]\n',
  'bundle/index.iife.js':
    'var Sample = (function (exports) {\n  exports.small = function () { return "small" }\n  return exports\n})({})\n',
  'bundle/index.iife.min.js': 'var Sample=function(e){return e.small=function(){return"small"},e}({});',
  'index.d.ts': 'export declare const small: () => string\n',
  'index.d.ts.map': '{"version":3}',
  'README.md': '# sample\n',
  'LICENSE.md': 'MIT\n',
  'THIRD_PARTY_LICENSES.txt': 'none\n',
  'bin/tool': Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.alloc(64, 7)]),
  'unreached.js': 'console.log("never loaded")\n',
  'styles.css': 'body { color: red }\n',
}
