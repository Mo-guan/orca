import { timingSafeEqual } from 'node:crypto'
import { WebSocket, WebSocketServer } from 'ws'
import { limits, link, watch } from './link.mjs'

export function startBroker({ port = 8090, host = '0.0.0.0', a, b }) {
  const enabled = Boolean(a || b)
  if (enabled && (a === b || ![a, b].every((k) => /^[a-f0-9]{64}$/.test(k ?? '')))) {
    throw new Error('Configure two distinct 32-byte hex keys')
  }
  const keys = { a, b }
  const pending = {
    a: { listen: new Set(), dial: new Set() },
    b: { listen: new Set(), dial: new Set() }
  }
  const server = new WebSocketServer({
    ...limits,
    host,
    port,
    verifyClient({ req }) {
      const match = /^\/v1\/personal-desktop\/(a|b)\/(listen|dial)$/.exec(req.url)
      if (!enabled || !match || req.headers.origin || server.clients.size >= 128) {
        return false
      }
      const expected = Buffer.from(`Bearer ${keys[match[1]]}`)
      const given = Buffer.from(req.headers.authorization ?? '')
      return expected.length === given.length && timingSafeEqual(expected, given)
    }
  })
  server.on('connection', (ws, req) => {
    watch(ws)
    const [, , , id, role] = req.url.split('/')
    const destination = role === 'listen' ? id : id === 'a' ? 'b' : 'a'
    const queues = pending[destination]
    const other = role === 'listen' ? 'dial' : 'listen'
    const peer = [...queues[other]].find((socket) => socket.readyState === WebSocket.OPEN)
    if (!peer) {
      const queue = queues[role]
      if (queue.size >= 16) {
        return ws.terminate()
      }
      queue.add(ws)
      const timeout = role === 'dial' ? setTimeout(() => ws.terminate(), 10000) : undefined
      ws.once('close', () => {
        clearTimeout(timeout)
        queue.delete(ws)
      })
      ws.once('matched', () => {
        clearTimeout(timeout)
        queue.delete(ws)
      })
      ws.on('message', premature)
      return
    }
    peer.emit('matched')
    peer.off('message', premature)
    link(ws, peer)
    // The listening companion acknowledges only after its local runtime is connected.
    const listener = role === 'listen' ? ws : peer
    listener.send('connect')
  })
  return server
}

function premature() {
  this.terminate()
}

if (import.meta.main) {
  startBroker({ a: process.env.DESKTOP_A_KEY, b: process.env.DESKTOP_B_KEY })
}
