import { WebSocket, WebSocketServer } from 'ws'
import { limits, link, watch } from './link.mjs'

const loopback = '127.0.0.1'

export function companion({ origin, id, key, localPort = 6768, port = 16768 }) {
  const url = new URL(origin)
  if (
    url.origin !== origin ||
    !(url.protocol === 'wss:' || (url.protocol === 'ws:' && url.hostname === loopback))
  ) {
    throw new Error('Expected wss://host')
  }
  if (!['a', 'b'].includes(id) || !/^[a-f0-9]{64}$/.test(key ?? '')) {
    throw new Error('Invalid desktop ID or key')
  }
  if (
    ![localPort, port].every((n) => Number.isInteger(n) && n >= 0 && n < 65536) ||
    localPort === port
  ) {
    throw new Error('Invalid local ports')
  }
  const sockets = new Set()
  const timers = new Set()
  let stopped = false
  function dial(role) {
    const socket = watch(
      new WebSocket(`${origin}/v1/personal-desktop/${id}/${role}`, {
        ...limits,
        handshakeTimeout: 10000,
        headers: { Authorization: `Bearer ${key}` }
      })
    )
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
    return socket
  }
  function listen(delay = 500) {
    if (stopped) {
      return
    }
    const ws = dial('listen')
    function retry() {
      if (stopped) {
        return
      }
      const timer = setTimeout(
        () => {
          timers.delete(timer)
          listen(Math.min(delay * 2, 15000))
        },
        delay + Math.random() * 500
      )
      timers.add(timer)
    }
    ws.once('close', retry)
    ws.once('message', (data, binary) => {
      if (binary || data.toString() !== 'connect') {
        return ws.terminate()
      }
      ws.off('close', retry)
      listen()
      const runtime = watch(
        new WebSocket(`ws://${loopback}:${localPort}`, {
          ...limits,
          handshakeTimeout: 5000
        })
      )
      link(ws, runtime)
      runtime.once('open', () => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send('ready')
        }
      })
    })
  }
  const local = new WebSocketServer({
    ...limits,
    host: loopback,
    port,
    verifyClient: ({ req }) =>
      !req.headers.origin &&
      req.url === '/' &&
      req.headers.host === `${loopback}:${local.address().port}` &&
      local.clients.size < 48
  })
  local.once('listening', () => {
    for (let i = 0; i < 4; i++) {
      listen()
    }
  })
  local.on('connection', (client) => {
    watch(client)
    client.pause()
    const ws = dial('dial')
    const timeout = setTimeout(() => ws.terminate(), 18000)
    const cancel = () => ws.terminate()
    const fail = () => {
      clearTimeout(timeout)
      client.terminate()
    }
    client.once('close', cancel)
    ws.once('close', fail)
    ws.once('message', (data, binary) => {
      if (binary || data.toString() !== 'ready') {
        return ws.terminate()
      }
      clearTimeout(timeout)
      client.off('close', cancel)
      ws.off('close', fail)
      link(ws, client)
      client.resume()
    })
  })
  return {
    local,
    stop() {
      stopped = true
      for (const timer of timers) {
        clearTimeout(timer)
      }
      for (const ws of sockets) {
        ws.terminate()
      }
      for (const ws of local.clients) {
        ws.terminate()
      }
      local.close()
    }
  }
}

if (import.meta.main) {
  const run = companion({
    origin: process.env.DESKTOP_ORIGIN,
    id: process.env.DESKTOP_ID,
    key: process.env.DESKTOP_KEY,
    localPort: Number(process.env.ORCA_LOCAL_PORT ?? 6768)
  })
  run.local.once('listening', () => console.log('Orca remote endpoint ws://127.0.0.1:16768'))
}
