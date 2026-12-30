import type { DataType } from './models'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { registeredClasses } from './shared/consts'

/**
 * Returns the data type of the target.
 * Uses native `typeof` operator, however, makes distinction between `null`, `array`, and `object`.
 * Also, when classes are registered via registerClassTypes or registerIterableClass, it returns the name of the registered class an object is an instance of.
 *
 * @param target - The target to get the data type of.
 * @returns The data type of the target.
 *
 * @example Determining data types
 * ```typescript
 * getType([1, 2]) // 'array'
 * getType({ a: 1 }) // 'object'
 * getType(null) // 'null'
 * ```
 */
export const getType = <T extends string = DataType>(target: unknown): T => {
  if (target === null) return 'null' as T
  const nativeDataType = typeof target
  if (nativeDataType === 'object') {
    if (isArray(target)) return 'array' as T
    for (const registeredClass of registeredClasses) {
      if (target instanceof registeredClass) return registeredClass.name as T
    }
  }
  return nativeDataType as T
}
