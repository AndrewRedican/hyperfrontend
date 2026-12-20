/** What a consumer pays for loaded code: minified, and minified compressed. */
export interface Loaded {
  /** The bytes terser writes, at its defaults. */
  readonly min: number
  /** Gzip at level 9 of the minified bytes. */
  readonly minGzip: number
  /** Brotli at quality 11 of the minified bytes. */
  readonly minBrotli: number
}

/** A file as the tarball holds it: raw, and raw compressed. */
export interface Shipped {
  /** The bytes of the file as the tarball holds it. */
  readonly raw: number
  /** Gzip at level 9 of the raw bytes; null for a `binary` file. */
  readonly gzip: number | null
  /** Brotli at quality 11 of the raw bytes; null for a `binary` file. */
  readonly brotli: number | null
}

/** What a file of a package is for. */
export type FileRole = 'own' | 'shared' | 'workspace' | 'npm' | 'types' | 'docs' | 'licences' | 'manifest' | 'binary' | 'other'

/** The module format of a JS file. */
export type FileFormat = 'esm' | 'cjs' | 'iife' | 'umd' | 'script'

/** One file of the tarball: its shipped sizes, what it is, and its loaded sizes where a consumer loads it. */
export interface SizedFile extends Shipped {
  /** The path inside the package, without the tarball's `package/` prefix. */
  readonly path: string
  /** What the file is for. */
  readonly role: FileRole
  /** The package a bundled dependency's file belongs to; null for any other role. */
  readonly owner: string | null
  /** The module format of a JS file; null for any other file. */
  readonly format: FileFormat | null
  /** Whether the file's name ends `.min.js`. */
  readonly minified: boolean
  /** The SHA-256 of the raw bytes, in 64 lowercase hexadecimal characters. */
  readonly sha256: string
  /** The file minified alone; null where no consumer loads it. */
  readonly loaded: Loaded | null
}

/** A bundle of an entry or an export: its loaded sizes, the files it retained, the bytes rendered of each and what it leaves external. */
export interface SizedBundle extends Loaded {
  /** The package's files the bundle retained, by path. */
  readonly files: readonly string[]
  /** The bytes rollup rendered of each retained file, after tree-shaking and before minification, in the order of `files`. */
  readonly rendered: readonly number[]
  /**
   * The specifiers the bundle imports and leaves external, sorted and each once: Node.js built-ins, peer dependencies and the package's
   * own dependencies, where retained code uses a binding of one or imports it dynamically.
   */
  readonly external: readonly string[]
}

/** One export of an entry taken alone. */
export interface SizedExport extends SizedBundle {
  /** The export's name. */
  readonly name: string
}

/** One subpath of the manifest's `exports`. */
export interface SizedEntry {
  /** The subpath, `.` for the root. */
  readonly subpath: string
  /** The subpath's targets by condition, nested conditions joined by `/`. */
  readonly conditions: Readonly<Record<string, string>>
  /** The ESM entry as a bundler takes it, every export kept; null without an `import` condition. */
  readonly bundle: SizedBundle | null
  /** Each export alone, by name; null without an `import` condition. */
  readonly exports: readonly SizedExport[] | null
}

/** The package version a report measures. */
export interface SizeSubject {
  /** The package's name. */
  readonly name: string
  /** The version. */
  readonly version: string
  /** `sha512-` and the base64 of the SHA-512 of the tarball, npm's form. */
  readonly integrity: string
  /** The bytes of the tarball. */
  readonly packed: number
  /** The sum of the sizes of the tarball's regular files. */
  readonly unpacked: number
  /** The count of the tarball's regular files. */
  readonly files: number
}

/** The analyser and toolchain a report was measured with. */
export interface SizeMeasuredWith {
  /** The analyser's format, raised with any change to what it measures, how, or what it writes. */
  readonly format: number
  /** The version of rollup. */
  readonly rollup: string
  /** The version of terser. */
  readonly terser: string
  /** The version of Node.js. */
  readonly node: string
  /** The gzip level of every gzip figure. */
  readonly gzipLevel: 9
  /** The brotli quality of every brotli figure. */
  readonly brotliQuality: 11
}

/** One entry's bundle minified, as a headline names it. */
export interface SizeHeadlineEntry {
  /** The subpath. */
  readonly entry: string
  /** The bundle minified, in bytes. */
  readonly bytes: number
}

/**
 * The figure a size badge shows: what importing one entry of the package costs, from the cheapest entry that holds code to the dearest,
 * since a consumer pays for the entries it imports and not for the root alone.
 */
export interface SizeHeadlineFigure {
  /** `min`: the largest entry's bundle minified; `packed`: the tarball, where no entry has an `import` condition. */
  readonly kind: 'min' | 'packed'
  /** The subpath of the largest entry's bundle; null for the packed size. */
  readonly entry: string | null
  /** The figure, in bytes: the largest entry's bundle minified, or the tarball. */
  readonly bytes: number
  /** The smallest other entry whose bundle holds code; null where no other entry does, and for the packed size. */
  readonly smallest: SizeHeadlineEntry | null
}

/** The size analysis of one published version of a package. */
export interface SizeReport {
  /** The schema of the report. */
  readonly schema: 1
  /** The package version measured. */
  readonly subject: SizeSubject
  /** The analyser and toolchain. */
  readonly measuredWith: SizeMeasuredWith
  /** The figure a size badge shows. */
  readonly headline: SizeHeadlineFigure
  /** Every file of the tarball, by path. */
  readonly files: readonly SizedFile[]
  /** Every `exports` subpath, in the manifest's order. */
  readonly entries: readonly SizedEntry[]
  /** Relative specifiers that could not be followed because they are not string literals. */
  readonly unfollowed: number
}

/** Why an analyser of a format cannot measure a version, in a way it would meet again on the same tarball. */
export type SizeFailureReason = 'bound-exceeded' | 'analyser-error'

/** The record that the analyser of a format cannot measure a version. */
export interface SizeFailure {
  /** The schema of the record. */
  readonly schema: 1
  /** The analyser's format that failed. */
  readonly format: number
  /** Why. */
  readonly reason: SizeFailureReason
  /** What failed, at most 512 visible characters. */
  readonly detail: string
}
