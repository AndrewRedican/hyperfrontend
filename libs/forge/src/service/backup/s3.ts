import type { ReadableStream as WebStream } from 'node:stream/web'
import type { S3Credentials } from './s3-sign'
import type { BackupBody, BackupObject, BackupStore } from './store'
import { createHash } from 'node:crypto'
import { Readable } from 'node:stream'
import { dateNow, dateParse } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createError, createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { isLoopbackHttp, parsedUrl } from '../text'
import { elementsOf, readBounded, textOf } from './s3-read'
import { EMPTY_SHA256, encodeKey, queryText, signS3 } from './s3-sign'
import { isBackupKey } from './store'

/** How an S3-compatible store is reached. A member that is none of these is refused. */
export interface S3BackupStoreOptions {
  /** The store's origin: `https:`, or `http:` on a loopback host, with no path, query or credentials. */
  readonly endpoint: string
  /** The region requests are signed for. */
  readonly region: string
  /** The bucket. */
  readonly bucket: string
  /** What every object's key starts with inside the bucket, a slash added when it ends in none; nothing when omitted. */
  readonly prefix?: string
  /** The access key's id. */
  readonly accessKeyId: string
  /** The secret access key. */
  readonly secretAccessKey: string
  /** Whether a `PUT` carries `If-None-Match: *`, for a provider that honours it; `false` when omitted, since a provider may refuse the header. */
  readonly conditionalPut?: boolean
  /** `path` for `<endpoint>/<bucket>/<key>`, `virtual` for `<bucket>.<endpoint host>/<key>`; `path` when omitted. */
  readonly addressing?: 'path' | 'virtual'
  /** The HTTP function; the global `fetch` when omitted. */
  readonly fetch?: typeof fetch
  /** The largest object sent in one `PUT`, from 1 byte to 5 GiB, S3's own limit and the value when omitted. Lower it for a provider with a smaller limit, or in a test. */
  readonly multipartBytes?: number
  /** The size of each part of a larger object, from 1 byte to 5 GiB; 1 GiB when omitted. A provider refuses a part under its own minimum, 5 MiB at AWS, unless it is the last. */
  readonly partBytes?: number
}

/** What a request carries beside its method, its key and its query. */
interface S3Sending {
  /** Headers to sign and send, by lower-case name. */
  readonly headers?: Readonly<Record<string, string>>
  /** The body, with its length and its SHA-256; none when omitted. */
  readonly body?: S3Body
}

/** A request's body. */
interface S3Body {
  /** The bytes: a text held, or a stream. */
  readonly bytes: string | Readable
  /** Their count, sent as `Content-Length`: without it a stream goes chunked, which S3 refuses. */
  readonly length: number
  /** Their SHA-256, signed and sent, so the provider refuses bytes that differ. */
  readonly sha256: string
}

const OPTION_NAMES: readonly string[] = /*#__PURE__*/ freeze([
  'endpoint',
  'region',
  'bucket',
  'prefix',
  'accessKeyId',
  'secretAccessKey',
  'conditionalPut',
  'addressing',
  'fetch',
  'multipartBytes',
  'partBytes',
])

// note: S3's limit for one PUT and for one part, the default size of a part, how often a part is tried, and how long the abort of a failed upload may take.
const MOST_PUT_BYTES = 5368709120
const PART_BYTES = 1073741824
const PART_ATTEMPTS = 3
const ABORT_MS = 30000

// note: The most bytes read of a listing or another answer the store reads, and of the body of a refusal, whose reason is never reported.
const ANSWER_BYTES = 16777216
const ERROR_BYTES = 65536

// note: A bucket a host name can carry, by S3's rule: 3 to 63 lower-case letters, digits, dots and hyphens, a letter or a digit at each end.
const DNS_BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/

/**
 * Tells whether a prefix is one a URL keeps as it was signed: segments joined by single slashes, a slash at the end allowed, with no
 * `.` or `..` segment and no slash at the start, which a URL's parser would resolve or fold after the signature was made.
 *
 * @param prefix - The option as given.
 * @returns `true` for a prefix the store takes, or none.
 */
function isPrefix(prefix: unknown): boolean {
  if (prefix === undefined) return true
  if (typeof prefix !== 'string') return false
  const segments = prefix.split('/')
  return segments.every((segment, index) => segment !== '.' && segment !== '..' && (segment !== '' || index === segments.length - 1))
}

/**
 * Checks the options of an S3 store, naming every problem and echoing no value.
 *
 * @param options - The options as given.
 */
function checkS3Options(options: S3BackupStoreOptions): void {
  const endpoint = parsedUrl(options.endpoint)
  const isSize = (value: number | undefined): boolean =>
    value === undefined || (isSafeInteger(value) && value >= 1 && value <= MOST_PUT_BYTES)
  const problems = [
    ...keys(options)
      .filter((name) => !OPTION_NAMES.includes(name))
      .map((name) => `"${name}" is not an option of s3BackupStore.`),
    ...(endpoint !== null &&
    (endpoint.protocol === 'https:' || isLoopbackHttp(endpoint)) &&
    endpoint.pathname === '/' &&
    endpoint.search === '' &&
    endpoint.username === '' &&
    endpoint.password === ''
      ? []
      : ['"endpoint" must be an https origin, or an http origin on a loopback host, with no path, query or credentials.']),
    ...(['region', 'bucket', 'accessKeyId', 'secretAccessKey'] as const)
      .filter((name) => typeof options[name] !== 'string' || options[name] === '')
      .map((name) => `"${name}" must be a text that is not empty.`),
    ...(options.addressing === undefined || options.addressing === 'path' || options.addressing === 'virtual'
      ? []
      : ['"addressing" must be path or virtual.']),
    // why: a bucket's label before an address of numbers is no host name, and every request to it would fail as an invalid URL
    ...(options.addressing === 'virtual' &&
    endpoint !== null &&
    parsedUrl(`${endpoint.protocol}//${options.bucket}.${endpoint.host}`) === null
      ? ['"addressing" virtual needs an endpoint and a bucket that make a host name together.']
      : []),
    // why: a host is sent in lower case and as punycode whatever was signed, so a bucket of any other letters fails every signature
    ...(options.addressing === 'virtual' && !DNS_BUCKET.test(options.bucket)
      ? ['"bucket" must be 3 to 63 lower-case letters, digits, dots and hyphens, a letter or a digit at each end, for virtual addressing.']
      : []),
    // why: a path-style bucket is the first segment of every request's path, which a slash, or a dot segment the URL takes away, would move off the path that was signed
    ...(typeof options.bucket === 'string' && (options.bucket.includes('/') || options.bucket === '.' || options.bucket === '..')
      ? ['"bucket" must hold no slash and be no "." or "..".']
      : []),
    ...(isPrefix(options.prefix)
      ? []
      : ['"prefix" must be a text of segments joined by single slashes, with no "." or ".." segment and no slash at the start.']),
    ...(isSize(options.multipartBytes) ? [] : ['"multipartBytes" must be an integer from 1 to 5,368,709,120.']),
    ...(isSize(options.partBytes) ? [] : ['"partBytes" must be an integer from 1 to 5,368,709,120.']),
  ]
  if (problems.length > 0)
    throw createTypeError(['Invalid s3BackupStore options:', ...problems.map((problem) => `  - ${problem}`)].join('\n'))
}

/**
 * Hashes a stream.
 *
 * @param stream - One part of an object, opened for its digest alone.
 * @returns The SHA-256 of its bytes, in lower-case hexadecimal.
 */
async function digestOf(stream: Readable): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of stream) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

/**
 * Builds a backup store on S3-compatible object storage of any provider: requests signed with AWS Signature Version 4, path-style or
 * virtual-hosted. An object up to `multipartBytes` is one `PUT` that carries its length and its SHA-256, so the provider refuses bytes
 * that differ; a larger one is uploaded in parts, each hashed before it is sent and tried up to three times, and aborted on any failure.
 * A `PUT` replaces a key that exists, so `put` lists the key first and refuses one that is there, which is enough with one writer; with
 * `conditionalPut` it also sends `If-None-Match: *`, which closes the gap a second writer would open where the provider honours it.
 * `abandon` aborts the multipart uploads under the prefix whose keys are backup keys, which a crash leaves and no listing of objects shows;
 * without a prefix that is every such upload of the bucket, so a bucket shared with anything else wants a prefix.
 *
 * @param options - The endpoint, the region, the bucket, the keys, and how requests are addressed.
 * @returns A store whose objects are the bucket's, under the prefix.
 * @throws {TypeError} `Invalid s3BackupStore options:` and one line per problem, never with a value.
 *
 * @example Backups at a provider whose credentials the environment cannot hold
 * ```typescript
 * import { defineForge, s3BackupStore } from '@hyperfrontend/forge/service'
 *
 * const backupStore = s3BackupStore({
 *   endpoint: 'https://s3.eu-central-1.amazonaws.com',
 *   region: 'eu-central-1',
 *   bucket: 'acme-forge-backups',
 *   addressing: 'virtual',
 *   accessKeyId: role.accessKeyId,
 *   secretAccessKey: role.secretAccessKey,
 * })
 * const service = defineForge({ settings, backupStore })
 * ```
 */
export function s3BackupStore(options: S3BackupStoreOptions): BackupStore {
  checkS3Options(options)
  const endpoint = parsedUrl(options.endpoint) as URL
  const virtual = options.addressing === 'virtual'
  // why: the host signed is the one the URL fetch is given will send
  const host = virtual ? (parsedUrl(`${endpoint.protocol}//${options.bucket}.${endpoint.host}`) as URL).host : endpoint.host
  const bucketPart = virtual ? '' : `/${encodeKey(options.bucket)}`
  const given = options.prefix ?? ''
  const base = given === '' || given.endsWith('/') ? given : `${given}/`
  const credentials: S3Credentials = { region: options.region, accessKeyId: options.accessKeyId, secretAccessKey: options.secretAccessKey }
  const call = options.fetch ?? fetch
  const multipartBytes = options.multipartBytes ?? MOST_PUT_BYTES
  const partBytes = options.partBytes ?? PART_BYTES
  const condition: Readonly<Record<string, string>> = options.conditionalPut === true ? { 'if-none-match': '*' } : {}
  const send = (
    method: string,
    key: string | null,
    query: Readonly<Record<string, string>>,
    sending: S3Sending,
    signal: AbortSignal
  ): Promise<Response> => {
    const urlPath = key === null ? `${bucketPart}/` : `${bucketPart}/${encodeKey(key)}`
    const { body } = sending
    const headers = signS3(
      { method, host, path: urlPath, query, headers: sending.headers ?? {}, payload: body === undefined ? EMPTY_SHA256 : body.sha256 },
      credentials,
      dateNow()
    )
    const text = queryText(query)
    const url = `${endpoint.protocol}//${host}${urlPath}${text === '' ? '' : `?${text}`}`
    if (body === undefined) return call(url, { method, signal, headers })
    if (!(body.bytes instanceof Readable)) return call(url, { method, signal, headers, body: body.bytes })
    const stream = body.bytes
    return call(url, {
      method,
      signal,
      // why: a stream sent without its length goes chunked, which S3 refuses; with it, fetch sends exactly that many bytes or fails
      headers: { ...headers, 'content-length': `${body.length}` },
      body: Readable.toWeb(stream) as unknown as BodyInit,
      // why: fetch refuses a request whose body is a stream unless it is told the request is sent before the answer is read
      duplex: 'half',
    } as RequestInit).finally(() => {
      // why: a request that failed before its body was read leaves the stream open, and an open file cannot be removed on Windows
      stream.destroy()
    })
  }
  const answered = async (response: Response, absent: boolean): Promise<string> => {
    if (response.ok) return readBounded(response, ANSWER_BYTES, 'refuse')
    // why: the reason a store gives for a refusal is never reported, so no more of it is read than lets the connection be reused
    await readBounded(response, ERROR_BYTES, 'cut')
    if (absent && response.status === 404) return ''
    throw createError(response.status === 412 ? 'backup-key-exists' : `backup-store-status-${response.status}`)
  }
  const listed = async (query: Readonly<Record<string, string>>, signal: AbortSignal): Promise<string> =>
    answered(await send('GET', null, query, {}, signal), false)
  const checked = (key: string): string => {
    if (!isBackupKey(key)) throw createError('backup-key-invalid')
    return `${base}${key}`
  }
  const sendPart = async (
    key: string,
    query: Readonly<Record<string, string>>,
    body: BackupBody,
    start: number,
    end: number,
    signal: AbortSignal
  ): Promise<string> => {
    const sha256 = await digestOf(body.open(start, end))
    let failure: unknown = createError('backup-aborted')
    for (let attempt = 0; attempt < PART_ATTEMPTS && !signal.aborted; attempt++) {
      try {
        const response = await send('PUT', key, query, { body: { bytes: body.open(start, end), length: end - start, sha256 } }, signal)
        await answered(response, false)
        return response.headers.get('etag') as string
      } catch (error) {
        failure = error
      }
    }
    throw failure
  }
  const sendParts = async (key: string, object: BackupBody, signal: AbortSignal): Promise<void> => {
    const uploadId = textOf(await answered(await send('POST', key, { uploads: '' }, {}, signal), false), 'UploadId')
    try {
      const parts: string[] = []
      for (let start = 0; start < object.size; start += partBytes) {
        const tag = await sendPart(
          key,
          { partNumber: `${parts.length + 1}`, uploadId },
          object,
          start,
          min(start + partBytes, object.size),
          signal
        )
        parts.push(`<Part><PartNumber>${parts.length + 1}</PartNumber><ETag>${tag.replace(/"/g, '&quot;')}</ETag></Part>`)
      }
      const bytes = `<CompleteMultipartUpload>${parts.join('')}</CompleteMultipartUpload>`
      const body = { bytes, length: Buffer.byteLength(bytes), sha256: createHash('sha256').update(bytes).digest('hex') }
      const done = await answered(await send('POST', key, { uploadId }, { headers: condition, body }, signal), false)
      // why: S3 answers 200 to a completion that then failed, and says so in the body alone
      if (done.includes('<Error>')) throw createError('backup-store-complete-failed')
    } catch (error) {
      // why: the parts of an upload that is never completed are kept, and billed, until it is aborted; the turn's own signal may be what failed it
      await send('DELETE', key, { uploadId }, {}, AbortSignal.timeout(ABORT_MS))
        .then((response) => readBounded(response, ERROR_BYTES, 'cut'))
        .catch(() => undefined)
      throw error
    }
  }
  return freeze<BackupStore>({
    put: async (key, object, signal) => {
      const full = checked(key)
      if (textOf(await listed({ 'list-type': '2', prefix: full, 'max-keys': '1' }, signal), 'Key') === full)
        throw createError('backup-key-exists')
      if (object.size > multipartBytes) return sendParts(full, object, signal)
      const body = { bytes: object.open(), length: object.size, sha256: object.sha256 }
      await answered(await send('PUT', full, {}, { headers: condition, body }, signal), false)
    },
    get: async (key, signal) => {
      const response = await send('GET', checked(key), {}, {}, signal)
      if (response.ok) return Readable.fromWeb(response.body as unknown as WebStream)
      await answered(response, true)
      return null
    },
    list: async (prefix, after, signal) => {
      const xml = await listed(
        {
          'list-type': '2',
          prefix: `${base}${prefix}`,
          'max-keys': '1000',
          ...(after === null ? {} : { 'start-after': `${base}${after}` }),
        },
        signal
      )
      const found = elementsOf(xml, 'Contents')
        .filter((entry) => textOf(entry, 'Key').startsWith(base))
        .map((entry) => ({
          key: textOf(entry, 'Key').slice(base.length),
          size: Number(textOf(entry, 'Size')),
          modifiedAt: dateParse(textOf(entry, 'LastModified')),
        }))
      const objects = found.filter((object) => isBackupKey(object.key)).map((object): BackupObject => freeze(object))
      if (textOf(xml, 'IsTruncated') !== 'true') return freeze({ objects, next: null })
      const last = found[found.length - 1]
      // why: a store that says it holds more and names no key past the one it was given would have its caller ask again forever
      if (last === undefined || (after !== null && last.key <= after)) throw createError('backup-store-listing-stuck')
      return freeze({ objects, next: last.key })
    },
    delete: async (key, signal) => {
      await answered(await send('DELETE', checked(key), {}, {}, signal), true)
    },
    abandon: async (signal) => {
      let markers: Readonly<Record<string, string>> = {}
      for (;;) {
        const xml = await listed({ uploads: '', prefix: base, ...markers }, signal)
        for (const upload of elementsOf(xml, 'Upload')) {
          const key = textOf(upload, 'Key')
          // why: a store may answer uploads the prefix does not hold, and in a bucket shared with others an upload is theirs unless its key is one of a backup
          if (!key.startsWith(base) || !isBackupKey(key.slice(base.length))) continue
          await answered(await send('DELETE', key, { uploadId: textOf(upload, 'UploadId') }, {}, signal), true)
        }
        if (textOf(xml, 'IsTruncated') !== 'true') return
        const next = { 'key-marker': textOf(xml, 'NextKeyMarker'), 'upload-id-marker': textOf(xml, 'NextUploadIdMarker') }
        // why: a store that says it holds more and names no place past the one it was given would have the turn ask again until its deadline
        if (
          next['key-marker'] === '' ||
          `${next['key-marker']}\n${next['upload-id-marker']}` === `${markers['key-marker']}\n${markers['upload-id-marker']}`
        )
          throw createError('backup-store-listing-stuck')
        markers = next
      }
    },
  })
}
