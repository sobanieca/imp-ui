# `openSocket`: a WebSocket that a component owns, and that connects again

## Context

An app with live data needs more than `new WebSocket(url)`. The browser never connects again. It can
take minutes to report a connection that died with the network of a phone. A socket that a component
forgets to close lives longer than the component. Each app would write the same timers again, and the
faults show only on a bad network.

The first backend in view is a Cloudflare Durable Object. It can hibernate while its sockets stay
open, and it then loses its memory. It can answer one fixed text with another fixed text without
waking up (`setWebSocketAutoResponse`). It bills incoming messages at 20 to 1, and it does not bill
outgoing ones (December 2026).

## Decision

**`openSocket(self, url, { onOpen, onMessage, onClose, heartbeat })` from `imp/socket` returns
`{ send, status, close }`.**

- **A component owns the socket.** It takes `self`, like `interval`, and it ends with the mount.
  There is no named client with an `init` and a `use` half, as in `http-client.md`. A socket serves
  one screen, and that screen passes the handle or its state down.
- **Messages are JSON text.** There are no binary messages and no subprotocols.
- **The close code decides whether imp connects again.** `1000`, `1005`, `1008` and `4000` to `4999`
  are the decision of the server, so imp stops. Every other code is an accident, such as `1006` for a
  lost network, `1011` for a crash and `1012` for a restart. The app needs no option for this,
  because the server can say what it means.
- **The wait doubles from 500 ms to 30 s, and half of it is random.** So the pages do not come back
  in one moment after a deploy. It starts again after a connection that lasted 10 seconds, so a
  server that accepts and fails at once is not asked in a tight loop. The events `online` and
  `visibilitychange` end the wait. These numbers are not options until an app needs that.
- **`send` drops a message while the socket is not open, and returns `false`.** A queue would send
  old moves after a reconnect. The app asks for the current state in `onOpen`.
- **The heartbeat is the text `ping`, and the answer is the text `pong`.** A browser cannot send a
  protocol ping. The fixed texts are what a Durable Object can answer without waking up. It is off by
  default, because a server that does not know it would lose every connection. imp sends it only
  after silence, so a busy socket carries none.
- **imp lets go of a dead connection at once.** `close()` on a dead connection waits for an answer
  that never comes, so imp does not wait for the `close` event of the browser.

## Consequences

- The same client runs against a mock of the dev server, see `dev-server-mocks.md`, and against a
  Durable Object. We checked it on `wrangler dev` with the hibernation API: the heartbeat, a close
  with `1012`, a crash of the object, and a close without a code.
- A server without the `pong` answer cannot use `heartbeat`.
- A browser hides why a handshake failed. So a server that refuses with `401` is asked again, with
  the longest wait in the end. It must accept the socket and close it with a `4xxx` code.
- Two components that need the same socket share it through a common ancestor.
