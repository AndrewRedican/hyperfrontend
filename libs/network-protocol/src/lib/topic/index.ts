/**
 * A store of named topics, each with a generated UUID v4 id, for building topic-based delivery.
 *
 * @module @hyperfrontend/network-protocol/topic
 */
export type { Topic, TopicStore } from './model'
export { createTopicStore } from './creators/create-topic-store'
