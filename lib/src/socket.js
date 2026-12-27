import { endWithMount } from './component.js'
import { impLogger } from './logger.js'
import { isPlainObject } from './render.js'
import { createState, readableState } from './state.js'

const CALL = 'openSocket(self, url, options)'

const OPTIONS = ['onOpen', 'onMessage', 'onClose', 'heartbeat']

const FIRST_WAIT = 500

const LONGEST_WAIT = 30_000

const CONNECT_TIMEOUT = 10_000

const STABLE_AFTER = 10_000

const PING = 'ping'

const PONG = 'pong'

const NORMAL = 1000

const NO_CODE = 1005

const LOST = 1006

const REFUSED = 1008

const FIRST_APP_CODE = 4000

const isFinal = (code) =>
  code === NORMAL || code === NO_CODE || code === REFUSED || code >= FIRST_APP_CODE

const waitBefore = (attempt) => {
  const longest = Math.min(FIRST_WAIT * 2 ** (attempt - 1), LONGEST_WAIT)
  return longest / 2 + Math.random() * (longest / 2)
}

const readOptions = (url, options) => {
  if (typeof url !== 'string' || url === '') {
    throw new Error(`imp: ${CALL} - url must be a string like '/api/live'`)
  }
  if (!isPlainObject(options) || !Object.keys(options).every((key) => OPTIONS.includes(key))) {
    throw new Error(`imp: ${CALL} - options takes only { ${OPTIONS.join(', ')} }`)
  }
  const { heartbeat, ...handlers } = options
  for (const [name, handler] of Object.entries(handlers)) {
    if (handler !== undefined && typeof handler !== 'function') {
      throw new Error(`imp: ${CALL} - ${name} must be a function`)
    }
  }
  if (heartbeat !== undefined && !(Number.isFinite(heartbeat) && heartbeat > 0)) {
    throw new Error(`imp: ${CALL} - heartbeat must be a positive number of milliseconds`)
  }
  return options
}

export function openSocket(self, url, options = {}) {
  const { onOpen, onMessage, onClose, heartbeat } = readOptions(url, options)
  const status = createState('imp.socket', 'connecting')
  let socket = null
  let timer = null
  let attempt = 0
  let openedAt = null
  let pinged = false

  const isOpen = () => status.get() === 'open'

  const after = (ms, run) => {
    clearTimeout(timer)
    timer = setTimeout(run, ms)
  }

  // Lets go of the connection at once. The browser can take a minute to report that a dead one closed.
  const release = (code) => {
    const released = socket
    socket = null
    clearTimeout(timer)
    released?.close(code)
  }

  const end = () => {
    status.set('closed')
    globalThis.removeEventListener('online', hurry)
    globalThis.document.removeEventListener('visibilitychange', hurry)
  }

  const lose = (code, reason) => {
    release()
    if (openedAt !== null && Date.now() - openedAt >= STABLE_AFTER) attempt = 0
    openedAt = null
    const reconnects = !isFinal(code)
    if (reconnects) {
      attempt++
      status.set('connecting')
      after(waitBefore(attempt), connect)
    } else end()
    impLogger.debug(`socket ${url} closed with ${code}${reconnects ? ' - connecting again' : ''}`)
    onClose?.({ code, reason, reconnects })
  }

  const ping = () => {
    pinged = true
    socket.send(PING)
    after(heartbeat, () => {
      impLogger.warn(`socket ${url} got no answer to '${PING}' - the server must send '${PONG}'`)
      lose(LOST, 'no answer to the heartbeat')
    })
  }

  const listen = () => {
    pinged = false
    if (heartbeat) after(heartbeat, ping)
  }

  const hear = (data) => {
    listen()
    if (data === PONG) return
    let message
    try {
      message = JSON.parse(data)
    } catch {
      impLogger.error(`socket ${url} got a message that is not JSON text`)
      return
    }
    onMessage?.(message)
  }

  function connect() {
    const opening = new WebSocket(url)
    socket = opening
    const on = (type, run) =>
      opening.addEventListener(type, (event) => {
        if (socket === opening) run(event)
      })
    on('open', () => {
      clearTimeout(timer)
      openedAt = Date.now()
      listen()
      status.set('open')
      onOpen?.()
    })
    on('message', ({ data }) => hear(data))
    on('close', ({ code, reason }) => lose(code, reason))
    after(CONNECT_TIMEOUT, () => lose(LOST, 'the server did not answer'))
  }

  // The network is back, or the person is: do not wait for the timer.
  function hurry() {
    if (globalThis.document.visibilityState === 'hidden') return
    if (socket === null) {
      clearTimeout(timer)
      connect()
    } else if (isOpen() && heartbeat && !pinged) ping()
  }

  function close() {
    if (status.get() === 'closed') return
    release(NORMAL)
    end()
  }

  endWithMount(self, CALL, close)
  globalThis.addEventListener('online', hurry)
  globalThis.document.addEventListener('visibilitychange', hurry)
  connect()

  return {
    status: readableState(status.name, () => status),
    send: (message) => {
      if (!isOpen()) return false
      socket.send(JSON.stringify(message))
      return true
    },
    close,
  }
}
