/**
 * The preload of a builder worker started from TypeScript source: registers the SWC loader on the
 * main thread of the worker's process and on none of its worker threads.
 *
 * @module @hyperfrontend/builder/bundle/source-loader
 */
'use strict'

// why: a worker thread starts with its process's preloads, the minifier runs on worker threads that it stops without waiting for them, and on Windows a thread that ends with SWC's native module loaded can take the process down with an access violation; the minifier's own file is plain JavaScript and needs no loader
if (require('node:worker_threads').isMainThread) require('@swc-node/register')
