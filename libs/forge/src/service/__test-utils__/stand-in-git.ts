// context: a stand-in for Git that a spec starts as [process.execPath, this file, mode], so a failure Git itself never shows on demand can be had on every platform without a shell
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, writeFileSync, writeSync } from 'node:fs'
import { createServer } from 'node:net'

const [mode = '', ...rest] = process.argv.slice(2)

if (mode.startsWith('log:')) {
  // how: every call is written to the log, then run by the real Git with the same input, output and exit code
  appendFileSync(mode.slice('log:'.length), `${rest.join(' ')}\n`)
  process.exitCode = spawnSync('git', rest, { stdio: 'inherit' }).status ?? 1
} else if (mode.startsWith('fail:')) {
  // how: one subcommand, read after a leading `--git-dir <directory>`, exits 1 with nothing run; every other call is the real Git's
  const named = rest[0] === '--git-dir' ? rest[2] : rest[0]
  process.exitCode = named === mode.slice('fail:'.length) ? 1 : (spawnSync('git', rest, { stdio: 'inherit' }).status ?? 1)
} else if (mode.startsWith('version:')) {
  writeSync(1, `${mode.slice('version:'.length)}\n`)
} else if (mode === 'silent' || mode.startsWith('silent:')) {
  // how: a spec that cannot reach this process reads its id from the file named after the mode, and waits by it until the process is gone
  if (mode !== 'silent') writeFileSync(mode.slice('silent:'.length), `${process.pid}`)
  // why: a listener holds the process open without a timer, so it answers nothing until it is ended
  createServer().listen(0, '127.0.0.1')
} else if (mode.startsWith('parent:')) {
  // how: a process of its own on the same output writes its id to the file named after the mode and answers nothing, as a helper Git starts and waits for; this one waits beside it
  spawn(process.execPath, [process.argv[1] as string, `silent:${mode.slice('parent:'.length)}`], { stdio: 'inherit' })
  createServer().listen(0, '127.0.0.1')
} else if (mode.startsWith('exit:')) {
  writeSync(1, `out ${rest.join(' ')}\n`)
  writeSync(2, 'stand-in error\n')
  process.exitCode = Number(mode.slice('exit:'.length))
} else if (mode.startsWith('flood:')) {
  writeSync(1, Buffer.alloc(Number(mode.slice('flood:'.length)), 0x61))
} else if (mode === 'stdin') {
  const chunks: Buffer[] = []
  process.stdin.on('data', (chunk: Buffer) => chunks.push(chunk))
  process.stdin.on('end', () => writeSync(1, Buffer.concat(chunks)))
}
