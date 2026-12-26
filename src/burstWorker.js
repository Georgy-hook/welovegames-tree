import { expandBurst } from '../shared/bursts.mjs'

// No socket or private state crosses the thread boundary.
self.onmessage = ({ data }) => self.postMessage(expandBurst(data))
self.postMessage('ready')
