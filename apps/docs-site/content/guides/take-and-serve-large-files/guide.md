# How to take and serve large files

You will accept uploads of any size you allow, hand files back, and produce long reports, without ever holding a whole file in memory. Each body is streamed: it passes through your service piece by piece, at the speed the slower side can manage.

The example is a small file store on [`@hyperfrontend/server`](/docs/libraries/server). For small JSON bodies you do not need any of this; [build a JSON API](/docs/guides/build-a-json-api) shows the simpler way.

## 1. Stream an upload to disk

[`request.body.stream`](/docs/libraries/server#api-RequestBody) takes the most bytes you will accept and gives you the body as a stream. Write it to a temporary name, and rename it once it is complete:

```ts
// upload.ts
import { createHash, randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { jsonResponse, route } from '@hyperfrontend/server'

const MOST_BYTES = 2 * 1024 ** 3
const HALF_AN_HOUR = 30 * 60_000

export const upload = (directory: string) =>
  route(
    'POST',
    '/files',
    async (request, { signal }) => {
      const id = randomUUID()
      const partial = join(directory, `${id}.part`)
      const hash = createHash('sha256')
      let bytes = 0

      async function* measure(chunks: AsyncIterable<Buffer>) {
        for await (const chunk of chunks) {
          hash.update(chunk)
          bytes += chunk.length
          yield chunk
        }
      }

      try {
        const body = request.body.stream(MOST_BYTES)
        const file = createWriteStream(partial, { flags: 'wx' })
        await pipeline(body, measure, file, { signal })
        await rename(partial, join(directory, id))
      } catch (error) {
        await rm(partial, { force: true })
        throw error
      }

      const stored = { id, bytes, sha256: hash.digest('hex') }
      return jsonResponse(201, stored, { Location: `/files/${id}` })
    },
    { requestTimeoutMs: HALF_AN_HOUR }
  )
```

- **The size limit is enforced for you.** A body that passes it is cut off and answered with 413. An upload that declares too large a size is refused at once.
- **Use [`pipeline`](https://nodejs.org/api/stream.html#streampipelinesource-transforms-destination-options), not `pipe`.** It passes on a failure of either side, so the `catch` can remove what was written so far.
- **The rename means a file is whole or not there.** Nobody can download half an upload.
- **The id is yours, not the client's.** A file name chosen by a client can point outside your directory.
- **[`requestTimeoutMs`](/docs/libraries/server#api-RouteOptions-prop-requestTimeoutMs) gives this route more time.** A request has 60 seconds to arrive unless you raise it, which is too short for a large file on a slow line. Only this route gets the longer time.

The checksum in the answer lets the client confirm that what you stored is what it sent.

## 2. Stream a file back

Return an open file as the response's body. The service reads it as fast as the client takes it, and closes it if the client leaves:

```ts
// download.ts
import { open } from 'node:fs/promises'
import { join } from 'node:path'
import { httpError, route } from '@hyperfrontend/server'

const FILE_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

export const download = (directory: string) =>
  route('GET', '/files/:id', async (request) => {
    const { id } = request.params
    if (!FILE_ID.test(id)) throw httpError(404, 'file-unknown')
    const file = await open(join(directory, id)).catch(() => null)
    if (file === null) throw httpError(404, 'file-unknown')

    const { size } = await file.stat()
    return {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${id}"`,
        'Content-Length': String(size),
      },
      body: file.createReadStream(),
    }
  })
```

Declaring `Content-Length` gives the client a progress bar, and a way to notice a download that was cut short. `attachment` makes a browser save the file instead of showing it, which is the safe choice for files you did not write yourself.

## 3. Stream something you produce as you go

A body can be any readable stream, so a long export does not have to exist before it is sent. Write a generator that yields one piece at a time, and wrap it with [`Readable.from`](https://nodejs.org/api/stream.html#streamreadablefromiterable-options):

```ts
// report.ts
import { Readable } from 'node:stream'
import { route } from '@hyperfrontend/server'

async function* rows() {
  yield 'day,orders\n'
  for (let day = 1; day <= 100_000; day++) {
    yield `${day},${day * 3}\n`
  }
}

export const report = route('GET', '/report.csv', () => ({
  status: 200,
  headers: { 'Content-Type': 'text/csv; charset=utf-8' },
  body: Readable.from(rows()),
}))
```

In yours, read the rows from the database page by page inside the generator. It only runs on when the client is ready for more.

If the generator fails before its first piece, the client gets an error status. After that the status is already sent, so the connection is cut and the client sees an incomplete download.

## 4. Put the routes into a service

```ts
// service.ts
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { defineService, health, router, startService } from '@hyperfrontend/server'
import { asPort, asText, defineEnvironment, optional } from '@hyperfrontend/server/environment'
import { download } from './download.js'
import { report } from './report.js'
import { upload } from './upload.js'

export const service = defineService({
  environment: defineEnvironment({
    http: { PORT: optional(asPort(), 8080) },
    data: { FILES_DIR: optional(asText(), 'files') },
  }),
  async start(values, context) {
    const directory = resolve(values.data.FILES_DIR)
    await mkdir(directory, { recursive: true })

    const table = router({
      upload: upload(directory),
      download: download(directory),
      report,
    })
    return startService({ port: values.http.PORT, steps: [health(), table] }, { report: context.report })
  },
})
```

```ts
// main.ts
import { runService } from '@hyperfrontend/server'
import { service } from './service.js'

void runService(service)
```

Anyone who can reach this service can upload to it. Before you put it online, [put the routes behind an identity check](/docs/guides/put-routes-behind-an-identity-check).

## 5. Let large bodies through the proxy

A proxy has limits of its own, and often a lower one. With nginx, raise the size, pass the upload on as it arrives instead of collecting it first, and speak HTTP/1.1 to the service:

```nginx
location / {
  proxy_pass http://127.0.0.1:8080;
  proxy_http_version 1.1;
  proxy_request_buffering off;
  client_max_body_size 2g;
}
```

## Check it worked

Compile the files, run `node main.js`, and send a file of 500 MB there and back:

```bash
head -c 500M /dev/urandom > big.bin
sha256sum big.bin

curl -s -X POST -T big.bin localhost:8080/files | tee stored.json
id=$(sed 's/.*"id":"\([^"]*\).*/\1/' stored.json)
curl -s localhost:8080/files/$id | sha256sum
```

The three checksums are the same:

```text
dfa0c76de9482cb18cfc579813d99de57e2d613c8e66880aa375f41c88cee50d  big.bin
{"id":"663c2acb-7656-4adc-a421-95fbf8f0384d","bytes":524288000,"sha256":"dfa0c76de9482cb18cfc579813d99de57e2d613c8e66880aa375f41c88cee50d"}
dfa0c76de9482cb18cfc579813d99de57e2d613c8e66880aa375f41c88cee50d  -
```

Then break an upload off after a second, and announce one that is too large:

```bash
curl -s --max-time 1 --limit-rate 10M -X POST -T big.bin localhost:8080/files
sleep 1
ls files

curl -s -w ' %{http_code}\n' -X POST -H 'content-length: 3000000000' \
  --data-binary @stored.json localhost:8080/files
```

Only the first file is in the directory, with nothing left of the broken one, and the large one is refused:

```text
663c2acb-7656-4adc-a421-95fbf8f0384d
Payload Too Large 413
```

The log names each of them:

```text
request method=POST route=upload status=201 outcome=sent ms=1307
request method=GET route=download status=200 outcome=sent ms=923
request method=POST route=upload status=0 outcome=client-closed ms=1004
request method=POST route=upload status=413 outcome=sent ms=1 failure=body-too-large
```
