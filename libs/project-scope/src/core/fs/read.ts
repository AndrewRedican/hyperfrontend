import { readFileSync, existsSync } from 'node:fs'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { defineProperties } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createScopedLogger } from '../logger'
import { isSafePath } from './guard'

const fsLogger = /*#__PURE__*/ createScopedLogger('project-scope:fs')

/**
 * Error codes for file system operations.
 */
export type FileSystemErrorCode = 'FS_NOT_FOUND' | 'FS_READ_ERROR' | 'FS_WRITE_ERROR' | 'FS_PARSE_ERROR' | 'FS_NOT_A_DIRECTORY'

/**
 * File system error with code and context.
 */
export interface FileSystemErrorContext {
  /** Absolute or relative path where the error occurred */
  path: string
  /** The filesystem operation that failed */
  operation: 'read' | 'write' | 'stat' | 'readdir'
  /** Original error that caused the failure */
  cause?: unknown
}

/**
 * Create a file system error with code and context.
 *
 * @param message - The error message describing what went wrong
 * @param code - The category code for this type of filesystem failure
 * @param context - Additional context including path, operation, and cause
 * @returns A configured Error object with code and context properties
 *
 * @example Creating a file system error
 * ```typescript
 * throw createFileSystemError(
 *   'Cannot read file',
 *   'FS_READ_ERROR',
 *   { path: './missing.txt', operation: 'read' }
 * )
 * ```
 */
export function createFileSystemError(message: string, code: FileSystemErrorCode, context: FileSystemErrorContext): Error {
  const error = createError(message)
  defineProperties(error, {
    code: { value: code, enumerable: true },
    context: { value: context, enumerable: true },
  })
  return error
}

/**
 * Error object with optional code property.
 */
interface ErrorWithCode {
  /** Error code (e.g., 'ENOENT') */
  code?: string
}

/**
 * Report whether a thrown value describes a filesystem failure.
 *
 * Both the structured errors this module raises and the raw errors Node throws
 * carry a string `code`, so the presence of one separates "the filesystem said
 * no" from a programmer error such as a `TypeError` or a `ReferenceError`. Code
 * that treats an unreadable directory as empty can use this to keep swallowing
 * the first kind while letting the second reach the caller.
 *
 * @param error - The value caught from a filesystem operation.
 * @returns True when the value is an Error carrying a string `code`.
 *
 * @example Swallowing only filesystem failures
 * ```typescript
 * try {
 *   entries = readDirectory(path)
 * } catch (error) {
 *   if (!isFileSystemError(error)) throw error
 *   entries = []
 * }
 * ```
 */
export function isFileSystemError(error: unknown): boolean {
  return error instanceof Error && typeof (error as Error & ErrorWithCode).code === 'string'
}

/**
 * Read file contents as string.
 *
 * @param filePath - Path to file
 * @param encoding - File encoding (default: utf-8)
 * @returns File contents as string
 * @throws {Error} If file doesn't exist or can't be read
 *
 * @example Reading file contents
 * ```typescript
 * import { readFileContent } from '@hyperfrontend/project-scope'
 *
 * const content = readFileContent('./package.json')
 * console.log(content) // JSON string
 * ```
 */
export function readFileContent(filePath: string, encoding: BufferEncoding = 'utf-8'): string {
  if (!isSafePath(filePath)) {
    throw createFileSystemError(`Unsafe file path: ${filePath}`, 'FS_READ_ERROR', { path: filePath, operation: 'read' })
  }
  if (!existsSync(filePath)) {
    fsLogger.debug('File not found', { path: filePath })
    throw createFileSystemError(`File not found: ${filePath}`, 'FS_NOT_FOUND', { path: filePath, operation: 'read' })
  }

  try {
    return readFileSync(filePath, { encoding })
  } catch (error) {
    fsLogger.warn('Failed to read file', { path: filePath })
    throw createFileSystemError(`Failed to read file: ${filePath}`, 'FS_READ_ERROR', { path: filePath, operation: 'read', cause: error })
  }
}

/**
 * Read file contents as Buffer.
 *
 * @param filePath - Path to file
 * @returns File contents as Buffer
 * @throws {Error} If file doesn't exist or can't be read
 *
 * @example Reading file as buffer
 * ```typescript
 * const buffer = readFileBuffer('./image.png')
 * console.log(buffer.length) // File size in bytes
 * ```
 */
export function readFileBuffer(filePath: string): Buffer {
  if (!isSafePath(filePath)) {
    throw createFileSystemError(`Unsafe file path: ${filePath}`, 'FS_READ_ERROR', { path: filePath, operation: 'read' })
  }
  if (!existsSync(filePath)) {
    throw createFileSystemError(`File not found: ${filePath}`, 'FS_NOT_FOUND', { path: filePath, operation: 'read' })
  }

  try {
    return readFileSync(filePath)
  } catch (error) {
    throw createFileSystemError(`Failed to read file: ${filePath}`, 'FS_READ_ERROR', { path: filePath, operation: 'read', cause: error })
  }
}

/**
 * Read file if exists, return null otherwise.
 *
 * @param filePath - Path to file
 * @param encoding - File encoding (default: utf-8)
 * @returns File contents or null if file doesn't exist
 *
 * @example Reading file if it exists
 * ```typescript
 * const content = readFileIfExists('./optional-config.json')
 * if (content) {
 *   // File existed, use content
 * }
 * ```
 */
export function readFileIfExists(filePath: string, encoding: BufferEncoding = 'utf-8'): string | null {
  if (!isSafePath(filePath) || !existsSync(filePath)) {
    return null
  }
  try {
    return readFileSync(filePath, { encoding })
  } catch {
    return null
  }
}

/**
 * Options for reading a JSON file.
 */
export interface ReadJsonFileOptions<T> {
  /** Default value to return if the file is not found */
  default?: T
}

/**
 * Read and parse JSON file.
 *
 * @param filePath - Path to JSON file
 * @param options - Parse options
 * @param options.default - Default value if file not found (if not provided, throws on missing file)
 * @returns Parsed JSON object
 * @throws {Error} If file doesn't exist (when no default provided) or contains invalid JSON
 *
 * @example Reading JSON file
 * ```typescript
 * import { readJsonFile } from '@hyperfrontend/project-scope'
 *
 * // Read with type inference
 * interface Config { port: number }
 * const config = readJsonFile<Config>('./config.json')
 *
 * // Read with default fallback
 * const settings = readJsonFile('./settings.json', { default: {} })
 * ```
 */
export function readJsonFile<T>(filePath: string, options?: ReadJsonFileOptions<T>): T {
  if (!isSafePath(filePath)) {
    throw createFileSystemError(`Unsafe file path: ${filePath}`, 'FS_READ_ERROR', { path: filePath, operation: 'read' })
  }
  if (!existsSync(filePath)) {
    if (options && 'default' in options) {
      fsLogger.debug('JSON file not found, using default', { path: filePath })
      return options.default as T
    }
    fsLogger.debug('JSON file not found', { path: filePath })
    throw createFileSystemError(`File not found: ${filePath}`, 'FS_NOT_FOUND', { path: filePath, operation: 'read' })
  }

  try {
    const content = readFileSync(filePath, { encoding: 'utf-8' })
    return parse(content) as T
  } catch (error) {
    if ((error as ErrorWithCode)?.code === 'ENOENT') {
      fsLogger.debug('JSON file not found (ENOENT)', { path: filePath })
      throw createFileSystemError(`File not found: ${filePath}`, 'FS_NOT_FOUND', { path: filePath, operation: 'read', cause: error })
    }
    fsLogger.warn('Failed to parse JSON file', { path: filePath })
    throw createFileSystemError(`Failed to parse JSON file: ${filePath}`, 'FS_PARSE_ERROR', {
      path: filePath,
      operation: 'read',
      cause: error,
    })
  }
}

/**
 * Read and parse JSON file if exists, return null otherwise.
 *
 * @param filePath - Path to JSON file
 * @returns Parsed JSON object or null if file doesn't exist or is invalid
 *
 * @example Reading JSON file if it exists
 * ```typescript
 * interface UserSettings { theme: string }
 * const settings = readJsonFileIfExists<UserSettings>('./user-settings.json')
 * const theme = settings?.theme ?? 'default'
 * ```
 */
export function readJsonFileIfExists<T>(filePath: string): T | null {
  if (!isSafePath(filePath) || !existsSync(filePath)) {
    return null
  }
  try {
    const content = readFileSync(filePath, { encoding: 'utf-8' })
    return parse(content) as T
  } catch {
    return null
  }
}
