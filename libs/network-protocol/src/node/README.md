# node

The Node.js entries compose each protocol with `node:crypto` and the Node.js text codec, for worker threads and child processes.

Any transport that delivers a `Uint8Array` intact will do. A `worker_threads` port does. A child process forked with the default JSON serialization turns a frame into a plain object, so fork it with `serialization: 'advanced'`.
