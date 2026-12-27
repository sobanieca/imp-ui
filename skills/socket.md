# socket - a WebSocket that a component owns, and that connects again

`openSocket(self, url, options)` comes from `imp/socket`. Call it in `setup`. The socket ends with
the component. Never write your own `new WebSocket`, reconnect timer or heartbeat.

```js
import { component } from 'imp'
import { div, p } from 'imp/html'
import { openSocket } from 'imp/socket'

const room = component('myapp-room', {
  setup: (self, { id }) => {
    const last = p()
    const live = openSocket(self, `/api/rooms/${id}/live`, {
      heartbeat: 20_000,
      onOpen: () => live.send({ join: id }),
      onMessage: (message) => {
        last.textContent = message.text
      },
    })
    return div({ class: live.status }, last)
  },
})
```

| Option      | Meaning                                                                                                     |
| ----------- | ----------------------------------------------------------------------------------------------------------- |
| `onOpen`    | runs after each connect, also after a reconnect. Sign in or ask for the current state here.                 |
| `onMessage` | gets each message, parsed from JSON                                                                         |
| `onClose`   | gets `{ code, reason, reconnects }` when the connection ends. Not after your own `close()` or an unmount.   |
| `heartbeat` | milliseconds of silence before imp sends the text `ping`. The server must send back `pong`. Off by default. |

| Handle          | Meaning                                                                                      |
| --------------- | -------------------------------------------------------------------------------------------- |
| `send(message)` | sends the message as JSON. Returns `false`, and sends nothing, while the socket is not open. |
| `status`        | a read-only state: `'connecting'`, `'open'` or `'closed'`                                    |
| `close()`       | ends the socket for good                                                                     |

Use a socket only when the server must speak first, and often. For data that can be some seconds
old, poll with `interval`, see [components](components.md).

## Rules an agent gets wrong

- **`onOpen` runs again after each reconnect.** Sign in and ask for the current state there. The
  server has no memory of the old connection.
- **`send` does not queue.** It returns `false` while the socket is not open. Do not send again
  later. Ask for the current state in `onOpen`.
- **`message` is any JSON value.** Do not call `JSON.stringify` or `JSON.parse` yourself.
- **The close code decides.** After `1000`, `1005` (no code), `1008` and `4000` to `4999`, imp stops
  and `status` is `'closed'`. After any other code imp connects again, with a wait that grows from
  half a second to 30 seconds. To refuse a person, accept the socket and close it with `4001`. A
  refused handshake looks like a server that is down, so imp would try it again.
- **With `heartbeat`, the server must answer the text `ping` with the text `pong`.** Both are plain
  text and not JSON. Without that answer imp drops the connection.
- **A browser cannot send a header with a WebSocket.** Use the session cookie, and compare the
  `Origin` header with your own origin on the server. Or send a token as the first message. Never put
  a token in the address.

## Cloudflare Durable Objects

```js
import { DurableObject } from 'cloudflare:workers'

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  fetch() {
    const [client, server] = Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(server)
    return new Response(null, { status: 101, webSocket: client })
  }

  webSocketMessage(socket, text) {
    const message = JSON.parse(text)
    for (const other of this.ctx.getWebSockets()) other.send(JSON.stringify(message))
  }

  webSocketClose(socket, code) {
    if (code === 1005 || code === 1006) socket.close()
    else socket.close(code)
  }
}
```

`setWebSocketAutoResponse` answers the heartbeat, and the object continues to hibernate. An object
that woke up has lost its memory. Keep the data of one connection with
`socket.serializeAttachment(value)`, and the rest in storage. Always call `socket.close()` in
`webSocketClose`.

## Without a backend

```js
// mocks/rooms.mock.js
const people = new Set()

export const mocks = [
  {
    route: 'GET /api/rooms/:id/live',
    socket: {
      open(socket, request) {
        people.add(socket)
        socket.send(JSON.stringify({ text: `room ${request.params.id}` }))
      },
      message(socket, text) {
        if (text === 'ping') return socket.send('pong')
        for (const other of people) other.send(text)
      },
      close(socket, code, reason) {
        people.delete(socket)
      },
    },
  },
]
```

See [mocks](mocks.md). In a unit test, replace `globalThis.WebSocket` with a fake class and use
`{ fakeTimers: true }`. See [testing](testing.md).
