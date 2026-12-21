import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { WebSocketServer, WebSocket } from 'ws'
import { startBroker } from './broker.mjs'
import { companion } from './companion.mjs'

test(
  'two private desktops reconnect, preserve frames and enforce distinct keys',
  { timeout: 20000 },
  async (t) => {
    const host = '127.0.0.1'
    const a = randomBytes(32).toString('hex')
    const b = randomBytes(32).toString('hex')
    const start = async (port) => {
      const s = startBroker({ host, a, b, port })
      await once(s, 'listening')
      return s
    }
    let broker = await start(0)
    const shutdown = () => {
      for (const s of broker.clients) {
        s.terminate()
      }
      return new Promise((resolve) => broker.close(resolve))
    }
    t.after(() => shutdown())
    const port = broker.address().port
    const origin = `ws://${host}:${port}`
    const invalid = new WebSocket(`${origin}/v1/personal-desktop/b/dial`, {
      headers: { Authorization: `Bearer ${a}` }
    })
    const [error] = await once(invalid, 'error')
    assert.match(error.message, /401/)
    async function desktop(id, key) {
      const runtime = new WebSocketServer({ host, port: 0 })
      await once(runtime, 'listening')
      runtime.on('connection', (ws) =>
        ws.on('message', (frame, binary) => {
          ws.send(Buffer.concat([Buffer.from(id), frame]), { binary })
        })
      )
      const c = companion({ origin, id, key, localPort: runtime.address().port, port: 0 })
      t.after(() => {
        c.stop()
        runtime.close()
      })
      await once(c.local, 'listening')
      return `ws://${host}:${c.local.address().port}`
    }
    const left = await desktop('a', a)
    const right = await desktop('b', b)
    async function request(addr, expected, i) {
      const ws = new WebSocket(addr)
      await once(ws, 'open')
      const binary = i % 2 === 0
      const frame = binary ? randomBytes(128) : `hello-${i}`
      ws.send(frame)
      const [result, type] = await once(ws, 'message')
      assert.equal(type, binary)
      assert.deepEqual(result, Buffer.concat([Buffer.from(expected), Buffer.from(frame)]))
      ws.close()
    }
    await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        i % 3 === 0 ? request(right, 'a', i) : request(left, 'b', i)
      )
    )
    await shutdown()
    broker = await start(port)
    await request(left, 'b', 13)
  }
)
