/* lint-disable workspace/lib-require-jsdoc-example */
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { S3BackupStoreOptions } from '../backup/s3'
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { after, afterEach } from 'node:test'
import { createDate, dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { entries, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { fromCharCode } from '@hyperfrontend/immutable-api-utils/built-in-copy/string'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'

/** One request the stand-in received, whatever it answered. */
export interface S3Seen {
  /** The HTTP method. */
  readonly method: string
  /** The host the request was addressed to: the virtual host when the stand-in's `fetch` carried it. */
  readonly host: string
  /** The object's key inside the bucket, decoded; the empty text for the bucket itself. */
  readonly key: string
  /** The query, decoded, by name. */
  readonly query: Readonly<Record<string, string>>
  /** The headers, by lower-case name. */
  readonly headers: Readonly<Record<string, string>>
  /** How many bytes the body held. */
  readonly bytes: number
}

/** What a spec makes the stand-in answer in place of its own answer: a status, a cut connection, or a completion that says 200 and failed. */
export type S3Fault = number | 'reset' | 'failed-completion' | null

/** An object the stand-in holds. */
export interface S3Stored {
  /** Its bytes. */
  readonly bytes: Buffer
  /** When it was written, in milliseconds since the epoch. */
  readonly modifiedAt: number
}

/** A multipart upload that is neither completed nor aborted. */
export interface S3Upload {
  /** The key the upload is for. */
  readonly key: string
  /** The parts received, by number. */
  readonly parts: Map<number, Buffer>
}

/** How a stand-in differs from the default. */
export interface S3StandInSetup {
  /** Whether `If-None-Match: *` is honoured with a 412; ignored when `false` or omitted, as some providers do. */
  readonly conditional?: boolean
  /** The most objects a listing answers, under what the request asks for. */
  readonly pageSize?: number
  /** The most uploads a listing of uploads answers. */
  readonly uploadPageSize?: number
}

/** An S3-compatible store on a loopback port that checks every signature and every body's digest. */
export interface S3StandIn {
  /** Its origin. */
  readonly endpoint: string
  /** The options of a store over it: path-style, its bucket and its keys. */
  readonly options: S3BackupStoreOptions
  /** The objects of the bucket, by key. */
  readonly objects: Map<string, S3Stored>
  /** The open multipart uploads, by id. */
  readonly uploads: Map<string, S3Upload>
  /** Every request received, in order. */
  readonly seen: S3Seen[]
  /** Decides what a request is answered with in place of the stand-in's own answer; a spec replaces it. */
  fault: (seen: S3Seen, index: number) => S3Fault
  /** The options of a store over it that names the bucket in the host: a `fetch` among them that carries such a request to the loopback port, its host kept beside it. */
  readonly virtual: S3BackupStoreOptions
  /** Stops the server. */
  close(): Promise<void>
}

const REGION = 'eu-test-1'
const BUCKET = 'forge-backups'
const ACCESS_KEY_ID = 'AKIDSTANDIN'
const SECRET_ACCESS_KEY = 'stand-in-secret-key'

const opened = createSet<Server>()

/**
 * Stops a stand-in's server, its open connections cut.
 *
 * @param server - A server a stand-in started.
 * @returns When it stopped listening.
 */
function closeServer(server: Server): Promise<void> {
  opened.delete(server)
  return createPromise<void>((resolve) => {
    server.closeAllConnections()
    server.close(() => resolve())
  })
}

/** Stops every stand-in a test left running. */
async function closeLeft(): Promise<void> {
  for (const server of [...opened]) await closeServer(server)
}

afterEach(closeLeft)
after(closeLeft)

/**
 * Encodes a text the way a signature canonicalises it, byte by byte.
 *
 * @param text - A decoded path segment, or a decoded query name or value.
 * @returns The text with every byte outside `A-Z a-z 0-9 - . _ ~` as a percent and two upper-case digits.
 */
function canonicalText(text: string): string {
  let out = ''
  for (const byte of Buffer.from(text, 'utf8')) {
    const character = fromCharCode(byte)
    out += /[A-Za-z0-9._~-]/.test(character) ? character : `%${byte.toString(16).toUpperCase().padStart(2, '0')}`
  }
  return out
}

/**
 * Computes the signature a request must carry, from the request as it arrived.
 *
 * @param incoming - The request.
 * @param host - The host it was addressed to.
 * @returns The signature in hexadecimal, or `null` for a request without the scheme's authorization.
 */
function expectedSignature(incoming: IncomingMessage, host: string): string | null {
  const authorization =
    /^AWS4-HMAC-SHA256 Credential=([^/]+)\/([0-9]{8})\/([^/]+)\/s3\/aws4_request, SignedHeaders=([a-z0-9;-]+), Signature=[0-9a-f]{64}$/.exec(
      incoming.headers.authorization ?? ''
    )
  if (authorization === null || authorization[1] !== ACCESS_KEY_ID) return null
  const [, , day, region, signedHeaders] = authorization as unknown as readonly string[]
  const [requestTarget, rawQuery = ''] = (incoming.url as string).split('?')
  const pairs =
    rawQuery === '' ? [] : rawQuery.split('&').map((pair) => pair.split('=').map((part) => canonicalText(decodeURIComponent(part))))
  const canonicalRequest = [
    incoming.method,
    (requestTarget as string)
      .split('/')
      .map((segment) => canonicalText(decodeURIComponent(segment)))
      .join('/'),
    pairs
      .map(([name, value]) => `${name}=${value ?? ''}`)
      .sort()
      .join('&'),
    ...signedHeaders.split(';').map((name) => `${name}:${name === 'host' ? host : String(incoming.headers[name]).trim()}`),
    '',
    signedHeaders,
    incoming.headers['x-amz-content-sha256'],
  ].join('\n')
  const stamp = String(incoming.headers['x-amz-date'])
  if (!stamp.startsWith(day)) return null
  let key: Buffer = Buffer.from(`AWS4${SECRET_ACCESS_KEY}`)
  for (const part of [day, region, 's3', 'aws4_request']) key = createHmac('sha256', key).update(part).digest()
  return createHmac('sha256', key)
    .update(`AWS4-HMAC-SHA256\n${stamp}\n${day}/${region}/s3/aws4_request\n${createHash('sha256').update(canonicalRequest).digest('hex')}`)
    .digest('hex')
}

/**
 * Escapes a text for an XML answer.
 *
 * @param text - A key or an id.
 * @returns The text with the five characters XML reserves as entities.
 */
function xml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

/**
 * Starts an S3 stand-in on a loopback port: one bucket, objects and multipart uploads held in memory, every request's signature computed
 * again from the request as it arrived, by code written apart from the store's signer, and every body's SHA-256 checked against the one
 * announced. A body sent chunked is refused, as S3 refuses it. A stand-in a test leaves running is stopped after the test.
 *
 * @param setup - Whether the conditional header is honoured, and the page sizes.
 * @returns The stand-in.
 */
export async function s3StandIn(setup: S3StandInSetup = {}): Promise<S3StandIn> {
  const objects = createMap<string, S3Stored>()
  const uploads = createMap<string, S3Upload>()
  const seen: S3Seen[] = []
  const refuse = (response: ServerResponse, status: number, code: string): void =>
    void response
      .writeHead(status, { 'content-type': 'application/xml' })
      .end(`<?xml version="1.0" encoding="UTF-8"?>\n<Error><Code>${code}</Code></Error>`)
  const answer = (response: ServerResponse, name: string, inner: string): void =>
    void response
      .writeHead(200, { 'content-type': 'application/xml' })
      .end(`<?xml version="1.0" encoding="UTF-8"?>\n<${name} xmlns="http://s3.amazonaws.com/doc/2006-03-01/">${inner}</${name}>`)
  const exists = (request: S3Seen): boolean =>
    setup.conditional === true && request.headers['if-none-match'] === '*' && objects.has(request.key)
  const listObjects = (request: S3Seen, response: ServerResponse): void => {
    const prefix = request.query['prefix'] ?? ''
    const after = request.query['start-after'] ?? ''
    const matching = [...objects.keys()].sort().filter((key) => key.startsWith(prefix) && key > after)
    const page = matching.slice(0, min(Number(request.query['max-keys'] ?? '1000'), setup.pageSize ?? 1000))
    answer(
      response,
      'ListBucketResult',
      `<Name>${BUCKET}</Name><Prefix>${xml(prefix)}</Prefix><KeyCount>${page.length}</KeyCount><IsTruncated>${page.length < matching.length}</IsTruncated>${page
        .map((key) => {
          const stored = objects.get(key) as S3Stored
          return `<Contents><Key>${xml(key)}</Key><LastModified>${createDate(stored.modifiedAt).toISOString()}</LastModified><ETag>&quot;etag&quot;</ETag><Size>${stored.bytes.length}</Size><StorageClass>STANDARD</StorageClass></Contents>`
        })
        .join('')}`
    )
  }
  const listUploads = (request: S3Seen, response: ServerResponse): void => {
    const keyMarker = request.query['key-marker'] ?? ''
    const idMarker = request.query['upload-id-marker'] ?? ''
    const matching = [...uploads.entries()]
      .filter(([, upload]) => upload.key.startsWith(request.query['prefix'] ?? ''))
      .sort(([leftId, left], [rightId, right]) => (left.key === right.key ? (leftId < rightId ? -1 : 1) : left.key < right.key ? -1 : 1))
      .filter(([id, upload]) => upload.key > keyMarker || (upload.key === keyMarker && id > idMarker))
    const page = matching.slice(0, setup.uploadPageSize ?? 1000)
    const last = page[page.length - 1]
    answer(
      response,
      'ListMultipartUploadsResult',
      `<Bucket>${BUCKET}</Bucket><KeyMarker>${xml(keyMarker)}</KeyMarker><UploadIdMarker>${xml(idMarker)}</UploadIdMarker>${
        page.length < matching.length && last !== undefined
          ? `<NextKeyMarker>${xml(last[1].key)}</NextKeyMarker><NextUploadIdMarker>${last[0]}</NextUploadIdMarker>`
          : '<NextKeyMarker/><NextUploadIdMarker/>'
      }<IsTruncated>${page.length < matching.length}</IsTruncated>${page
        .map(
          ([id, upload]) => `<Upload><Key>${xml(upload.key)}</Key><UploadId>${id}</UploadId><StorageClass>STANDARD</StorageClass></Upload>`
        )
        .join('')}`
    )
  }
  const complete = (request: S3Seen, body: Buffer, response: ServerResponse): void => {
    const upload = uploads.get(request.query['uploadId'] as string)
    if (upload === undefined) return refuse(response, 404, 'NoSuchUpload')
    const named = [
      ...body.toString('utf8').matchAll(/<Part><PartNumber>([0-9]+)<\/PartNumber><ETag>&quot;([0-9a-f]{32})&quot;<\/ETag><\/Part>/g),
    ]
    const parts = named.map(([, number]) => upload.parts.get(Number(number)))
    const sound =
      named.length === upload.parts.size &&
      named.every(([, , tag], index) => parts[index] !== undefined && createHash('md5').update(parts[index]).digest('hex') === tag)
    if (!sound) return refuse(response, 400, 'InvalidPart')
    if (exists(request)) return refuse(response, 412, 'PreconditionFailed')
    objects.set(upload.key, { bytes: Buffer.concat(parts as Buffer[]), modifiedAt: dateNow() })
    uploads.delete(request.query['uploadId'] as string)
    answer(
      response,
      'CompleteMultipartUploadResult',
      `<Bucket>${BUCKET}</Bucket><Key>${xml(upload.key)}</Key><ETag>&quot;etag-${parts.length}&quot;</ETag>`
    )
  }
  const route = (request: S3Seen, body: Buffer, response: ServerResponse): void => {
    const { method, key, query } = request
    const uploadId = query['uploadId']
    if (method === 'GET' && key === '' && 'list-type' in query) return listObjects(request, response)
    if (method === 'GET' && key === '' && 'uploads' in query) return listUploads(request, response)
    if (key === '') return refuse(response, 400, 'InvalidRequest')
    if (method === 'POST' && 'uploads' in query) {
      const id = randomBytes(8).toString('hex')
      uploads.set(id, { key, parts: createMap<number, Buffer>() })
      return answer(response, 'InitiateMultipartUploadResult', `<Bucket>${BUCKET}</Bucket><Key>${xml(key)}</Key><UploadId>${id}</UploadId>`)
    }
    if (method === 'POST' && uploadId !== undefined) return complete(request, body, response)
    if (method === 'PUT' && uploadId !== undefined) {
      const upload = uploads.get(uploadId)
      if (upload === undefined || upload.key !== key) return refuse(response, 404, 'NoSuchUpload')
      upload.parts.set(Number(query['partNumber']), body)
      return void response.writeHead(200, { etag: `"${createHash('md5').update(body).digest('hex')}"` }).end()
    }
    if (method === 'DELETE' && uploadId !== undefined) {
      return uploads.delete(uploadId) ? void response.writeHead(204).end() : refuse(response, 404, 'NoSuchUpload')
    }
    if (method === 'PUT') {
      if (exists(request)) return refuse(response, 412, 'PreconditionFailed')
      objects.set(key, { bytes: body, modifiedAt: dateNow() })
      return void response.writeHead(200, { etag: `"${createHash('md5').update(body).digest('hex')}"` }).end()
    }
    const stored = objects.get(key)
    if (method === 'GET')
      return stored === undefined
        ? refuse(response, 404, 'NoSuchKey')
        : void response.writeHead(200, { 'content-length': stored.bytes.length }).end(stored.bytes)
    if (method === 'DELETE') return void (objects.delete(key), response.writeHead(204).end())
    refuse(response, 405, 'MethodNotAllowed')
  }
  const stand: Pick<S3StandIn, 'fault'> = { fault: () => null }
  const serve = async (incoming: IncomingMessage, response: ServerResponse): Promise<void> => {
    const chunks: Buffer[] = []
    for await (const chunk of incoming) chunks.push(chunk as Buffer)
    const body = Buffer.concat(chunks)
    const host = String(incoming.headers['x-stand-in-host'] ?? incoming.headers.host)
    const target = createURL(incoming.url as string, 'http://127.0.0.1')
    const urlPath = decodeURIComponent(target.pathname)
    const virtual = host.startsWith(`${BUCKET}.`)
    const request: S3Seen = {
      method: incoming.method as string,
      host,
      key: virtual ? urlPath.slice(1) : urlPath.slice(BUCKET.length + 2),
      query: fromEntries([...target.searchParams.entries()]),
      headers: fromEntries(entries(incoming.headers).map(([name, value]) => [name, String(value)])),
      bytes: body.length,
    }
    seen.push(request)
    if (!virtual && urlPath !== `/${BUCKET}` && !urlPath.startsWith(`/${BUCKET}/`)) return refuse(response, 404, 'NoSuchBucket')
    if (incoming.headers['transfer-encoding'] !== undefined) return refuse(response, 501, 'NotImplemented')
    const signature = expectedSignature(incoming, host)
    if (signature === null || !String(incoming.headers.authorization).endsWith(`Signature=${signature}`))
      return refuse(response, 403, 'SignatureDoesNotMatch')
    if (createHash('sha256').update(body).digest('hex') !== incoming.headers['x-amz-content-sha256'])
      return refuse(response, 400, 'XAmzContentSHA256Mismatch')
    const fault = stand.fault(request, seen.length - 1)
    if (fault === 'reset') return void incoming.socket.destroy()
    if (fault === 'failed-completion') {
      return void response
        .writeHead(200, { 'content-type': 'application/xml' })
        .end('<?xml version="1.0" encoding="UTF-8"?>\n<Error><Code>InternalError</Code></Error>')
    }
    if (fault !== null) return refuse(response, fault, 'Injected')
    route(request, body, response)
  }
  const server: Server = createServer((incoming, response) => void serve(incoming, response))
  opened.add(server)
  await createPromise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const { port } = server.address() as AddressInfo
  const options: S3BackupStoreOptions = {
    endpoint: `http://127.0.0.1:${port}`,
    region: REGION,
    bucket: BUCKET,
    accessKeyId: ACCESS_KEY_ID,
    secretAccessKey: SECRET_ACCESS_KEY,
  }
  // why: a bucket's label before an address of numbers is no host name, and one before localhost is; the loopback port answers for it
  const carry = ((input: string, init: RequestInit) =>
    fetch(input.replace(`//${BUCKET}.localhost:${port}`, `//127.0.0.1:${port}`), {
      ...init,
      headers: { ...(init.headers as Record<string, string>), 'x-stand-in-host': createURL(input).host },
    })) as typeof fetch
  return {
    endpoint: options.endpoint,
    options,
    virtual: { ...options, endpoint: `http://localhost:${port}`, addressing: 'virtual', fetch: carry },
    objects,
    uploads,
    seen,
    get fault() {
      return stand.fault
    },
    set fault(next) {
      stand.fault = next
    },
    close: () => closeServer(server),
  }
}
