import type { Topic } from '../model'

/** Display name of the mock topic */
export const name = 'name'

/** UUID of the mock topic, used to address mock routed packets */
export const topicId = '2b7d96b2-e420-4dd7-b59e-25ba3724af9f'

/** The mock topic, built from its name and id */
export const topic: Topic = { name, id: topicId }
