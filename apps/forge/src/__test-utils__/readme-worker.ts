// context: the module the specs start their README render worker on, as src/main.ts is the built service's: the linter's parser and nothing else
import { isReadmeWorker, serveReadmeWorker } from '@hyperfrontend/forge/service'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { parseMarkdown } from '@hyperfrontend/linter/helpers'

/** This module, as the `readmeWorker` option names it. */
export const README_WORKER = createURL(import.meta.url)

if (isReadmeWorker()) serveReadmeWorker(parseMarkdown)
