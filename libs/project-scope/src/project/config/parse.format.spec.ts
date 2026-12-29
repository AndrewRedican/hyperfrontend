import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { parseConfig } from './parse'

describe('parseConfig format', () => {
  const tempDir = useTempDir({ prefix: 'parse-format-test-' })

  /**
   * Write a config file into the temporary directory.
   *
   * @param name - File name
   * @param content - File content
   * @returns The file's path
   */
  function write(name: string, content: string): string {
    const filePath = join(tempDir.path, name)
    writeFileSync(filePath, content)
    return filePath
  }

  it('returns a JavaScript config of a JSON type as its source text', () => {
    const source = 'module.exports = { presets: [] }\n'
    const result = parseConfig(write('babel.config.js', source))

    expect(result).toEqual({ type: 'babel', path: expect.any(String), format: 'js', raw: source })
  })

  it('parses a JSON config of a code type into data', () => {
    const result = parseConfig(write('.eslintrc.json', '{ "root": true }'))

    expect(result).toEqual(expect.objectContaining({ type: 'eslint', format: 'json', data: { root: true } }))
  })

  it('parses a YAML config of a code type into data', () => {
    const result = parseConfig(write('.eslintrc.yml', 'root: true\n'))

    expect(result).toEqual(expect.objectContaining({ type: 'eslint', format: 'yaml', data: { root: true } }))
  })

  it('parses a name without an extension in the format of its type', () => {
    const result = parseConfig(write('.babelrc', '{ "presets": [] }'))

    expect(result).toEqual(expect.objectContaining({ type: 'babel', format: 'json', data: { presets: [] } }))
  })

  it('parses a dotenv variant whose suffix is not an extension', () => {
    const result = parseConfig(write('.env.local', 'API_URL=http://localhost\n'))

    expect(result).toEqual(expect.objectContaining({ type: 'env', format: 'dotenv', data: { API_URL: 'http://localhost' } }))
  })
})
