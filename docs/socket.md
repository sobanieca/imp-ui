# imp-ui - WebSocket

`openSocket` from `imp/socket` keeps a WebSocket open for as long as a component is on the page. It
connects again after a lost connection, it finds a dead connection, and it speaks JSON.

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

Use it when the server must speak first, and often: a game, a chat, a shared editor. For data that
can be some seconds old, [an interval that polls](components.md#work-that-repeats) is simpler.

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

The address is a path of your own origin, such as `/api/live`, or a full `wss://` address. The
socket ends with its component, with the code `1000`.

## Connecting again

imp waits about half a second after the first failure. It doubles the wait after each failure, up to
30 seconds. Each wait has a random part, so all the pages do not come back in the same moment after
a restart of the server. A connection that stayed open for 10 seconds sets the wait back to the
start. imp also connects at once when the network comes back, or when the person returns to the tab.
A server that does not answer within 10 seconds counts as a failure.

The close code of the server decides whether imp connects again:

| Close code                             | Then                                          |
| -------------------------------------- | --------------------------------------------- |
| `1000`, or no code (`1005`)            | the server finished. The status is `'closed'` |
| `1008`, and `4000` to `4999`           | the server refused. The status is `'closed'`  |
| Any other code, such as `1006`, `1012` | imp connects again                            |

So close with a code of `4000` or more to say "do not come back", for example `4001` for a session
that ended. Read the code in `onClose`.

A browser does not tell the page why a handshake failed. A `401` and a server that is down look the
same, so imp tries both again. To refuse a person, accept the socket first, and then close it with
`4001`.

**imp does not keep messages for later.** `send` returns `false` while the socket is not open. A
queue would send old moves after a reconnect. Messages that the server sent in between are lost as
well. So ask for the current state in `onOpen`, and do not count on a message that you missed.

## The heartbeat

A phone that changes from Wi-Fi to mobile data can leave a connection that looks open and is dead.
The browser can take minutes to report it. Set `heartbeat`, and imp sends the text `ping` after that
many milliseconds of silence. When nothing comes back in the same time again, imp leaves the
connection and opens a new one. The server must answer the text `ping` with the text `pong`. Both
are plain text and not JSON.

## Signing in

A browser cannot add a header to a WebSocket. A session cookie works, because the browser sends it
with the handshake. The server must then compare the `Origin` header of the handshake with its own
origin. Any website can open a WebSocket to your server, and the browser sends the cookie along.
With a token and no cookie, send the token as the first message in `onOpen`. Never put it in the
address, because servers log addresses.

## Cloudflare Durable Objects

The client works with a Durable Object, also with one that hibernates. The object answers the
heartbeat without waking up:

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

- **An object that woke up has lost its memory.** Keep what belongs to one connection with
  `socket.serializeAttachment(value)`, and the rest in the storage of the object.
- **Answer the close.** Call `socket.close()` in `webSocketClose`, as above. `1005` and `1006` are
  codes that a server cannot send.
- **A crash or a new version of the object can drop the connection.** imp connects again, and
  `onOpen` runs again.

Check `Origin` in the Worker, before the request reaches the object:

```js
if (request.headers.get('origin') !== new URL(request.url).origin) {
  return new Response('wrong origin', { status: 403 })
}
```

## Without a backend

A mock file can answer a socket. The handlers have the shape of the handlers of a Durable Object.
See [socket mocks](cli.md#socket-mocks).
