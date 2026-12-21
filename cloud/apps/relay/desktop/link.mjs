import { WebSocket } from 'ws'

export const limits = { maxPayload: 16 * 1024 * 1024, perMessageDeflate: false }

export function watch(socket) {
  let pong = true
  const timer = setInterval(() => {
    if (socket.readyState !== WebSocket.OPEN) {
      return
    }
    if (!pong) {
      return socket.terminate()
    }
    pong = false
    socket.ping()
  }, 15000)
  socket.on('pong', () => {
    pong = true
  })
  socket.on('error', () => socket.terminate())
  socket.once('close', () => clearInterval(timer))
  return socket
}

export function link(left, right) {
  function forward(source, target) {
    source.once('close', () => target.terminate())
    source.on('message', (data, binary) => {
      if (target.readyState !== WebSocket.OPEN || target.bufferedAmount > limits.maxPayload) {
        source.terminate()
        return
      }
      target.send(data, { binary }, (error) => {
        if (error) {
          target.terminate()
        }
      })
    })
  }
  forward(left, right)
  forward(right, left)
}
