// context: a render worker module that posts a give-up nobody asked for before it serves, as a module with other business on the port might
import { parentPort } from 'node:worker_threads'

parentPort?.postMessage(null)
void import('./readme-worker')
