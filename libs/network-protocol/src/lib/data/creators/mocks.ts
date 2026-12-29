import type { Schema } from '@hyperfrontend/json-utils'
import type { JSONString, SerializedData } from '../model'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'

/** Process id of the mock data envelope */
export const pid = '5815e1c3-4083-4d3c-8795-96c4c2965f2d'

/** Message id of the mock data envelope */
export const id = '8b115bcd-d59b-4834-9290-b9a3a46df988'

/** Sequence number of the mock data envelope */
export const sequence = 1

/** Message the mock data envelope carries */
export const message = {
  content: 'test message',
}

/** JSON schema the mock message conforms to */
export const schema: Schema = {
  type: 'object',
  properties: {
    content: { type: 'string' },
  },
}

/** Hash recorded for the mock schema, in the 64-character hex form the validators accept */
export const schemaHash = 'c3e185f09eb2087519e0266b0538551ff121901e1c9ebbe26d8ec4c0ea1bcd4b'

/** A complete serialized data envelope built from the mock values above */
export const data: SerializedData<typeof message> = {
  pid,
  id,
  sequence,
  message: stringify(message) as JSONString<typeof message>,
  schema,
  schemaHash,
}
