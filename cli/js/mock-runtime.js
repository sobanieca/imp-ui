export const mockRuntime = ({ modules, files, reply, report, sendText, closeSocket }) => {
  const EMPTY_BODY_STATUSES = new Set([204, 205, 304])

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  const messageOf = (error) => String(error?.message || error)

  const ROUTE = /^([A-Z]+)\s+(\/\S*)$/

  const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

  const routeMatcher = (route) => {
    const found = typeof route === 'string' ? route.trim().match(ROUTE) : null
    if (!found) return null
    const [, method, path] = found
    const names = []
    const pattern = path
      .split('/')
      .map((segment) => {
        if (!segment.startsWith(':')) return escaped(segment)
        names.push(segment.slice(1))
        return '([^/]+)'
      })
      .join('/')
    const expression = new RegExp(`^${pattern}/?$`)
    return (description) => {
      if (description.method !== method) return null
      const values = description.path.match(expression)
      if (!values) return null
      try {
        return Object.fromEntries(
          names.map((name, index) => [name, decodeURIComponent(values[index + 1])]),
        )
      } catch {
        return null
      }
    }
  }

  const SOCKET_HANDLERS = ['open', 'message', 'close']

  const isSocketOf = (entry) =>
    entry.handler === undefined
    && entry.match === undefined
    && typeof entry.socket === 'object'
    && entry.socket !== null
    && Object.entries(entry.socket).every(
      ([name, run]) => SOCKET_HANDLERS.includes(name) && typeof run === 'function',
    )

  const collectEntries = () => {
    const problems = []
    const entries = modules.flatMap((module, fileIndex) => {
      const file = files[fileIndex]
      const declared = module.mocks ?? module.default
      if (!Array.isArray(declared)) {
        problems.push(`${file} must export 'mocks' - an array of { match, handler }`)
        return []
      }
      return declared.flatMap((entry, index) => {
        const source = `${file} #${index + 1}`
        const route = typeof entry?.match === 'function' ? null : routeMatcher(entry?.route)
        if (entry?.socket !== undefined) {
          if (!route || !entry.route.trim().startsWith('GET ') || !isSocketOf(entry)) {
            problems.push(
              `${source} must be { route: 'GET /api/live/:id', socket: { open, message, close } }, with functions`,
            )
            return []
          }
          return [{ route, socket: entry.socket, source }]
        }
        if (
          (typeof entry?.match !== 'function' && !route)
          || typeof entry?.handler !== 'function'
        ) {
          problems.push(
            `${source} must be { match, handler }, { route: 'GET /api/users/:id', handler } or { route, socket }, with functions`,
          )
          return []
        }
        return [
          { route, match: entry.match, handler: entry.handler, delay: entry.delay ?? 0, source },
        ]
      })
    })
    return { entries, problems }
  }

  const isBytes = (body) => body instanceof ArrayBuffer || ArrayBuffer.isView(body)

  const bytesOf = (body) =>
    body instanceof ArrayBuffer
      ? [...new Uint8Array(body)]
      : [...new Uint8Array(body.buffer, body.byteOffset, body.byteLength)]

  const bodyOf = (body, status, headers) => {
    const hasType = headers.some(([name]) => name === 'content-type')
    if (body === undefined || body === null || EMPTY_BODY_STATUSES.has(status)) return null
    if (typeof body === 'string') {
      if (!hasType) headers.push(['content-type', 'text/plain;charset=utf-8'])
      return { text: body }
    }
    if (isBytes(body)) return { bytes: bytesOf(body) }
    if (!hasType) headers.push(['content-type', 'application/json'])
    return { text: JSON.stringify(body) }
  }

  const answerOf = (source, result) => {
    const descriptor = result || {}
    const status = descriptor.status ?? 200
    const headers = Object.entries(descriptor.headers || {}).map(([name, value]) => [
      name.toLowerCase(),
      String(value),
    ])
    const body = bodyOf(descriptor.body, status, headers)
    headers.sort(([one], [other]) => (one < other ? -1 : one > other ? 1 : 0))
    return { verdict: { source, status, statusText: descriptor.statusText || '', headers }, body }
  }

  const answerFrom = async (entry, description) => {
    try {
      if (entry.delay) await sleep(entry.delay)
      return answerOf(entry.source, await entry.handler(description))
    } catch (error) {
      return { verdict: { source: entry.source, error: messageOf(error) }, body: null }
    }
  }

  const { entries, problems } = collectEntries()

  const answer = async (id, text) => {
    const description = JSON.parse(text)
    for (const entry of entries) {
      if (entry.socket) continue
      if (entry.route) {
        const params = entry.route(description)
        if (params) {
          reply(id, JSON.stringify(await answerFrom(entry, { ...description, params })))
          return
        }
        continue
      }
      let matched = false
      try {
        matched = await entry.match(description)
      } catch (error) {
        report(`${entry.source} match() threw: ${messageOf(error)}`)
      }
      if (matched) {
        reply(id, JSON.stringify(await answerFrom(entry, description)))
        return
      }
    }
    reply(id, JSON.stringify({ verdict: null, body: null }))
  }

  const INTERNAL_ERROR = 1011
  const RESERVED_CODES = [1004, 1005, 1006, 1015]
  const LONGEST_REASON = 123
  const sockets = new Map()

  const isSendable = (code) =>
    Number.isInteger(code) && code >= 1000 && code < 5000 && !RESERVED_CODES.includes(code)

  const closeWith = (id, code, reason) => {
    if (sockets.has(id)) closeSocket(id, code, reason)
  }

  // An error in a handler ends the socket, so the page sees it as a lost connection.
  const run = async (id, name, ...args) => {
    const { entry, socket } = sockets.get(id)
    try {
      await entry.socket[name]?.(socket, ...args)
    } catch (error) {
      report(`${entry.source} ${name}() threw: ${messageOf(error)}`)
      closeWith(id, INTERNAL_ERROR, 'the mock failed')
    }
  }

  const openSocket = (id, text) => {
    const description = JSON.parse(text)
    for (const entry of entries) {
      const params = entry.socket && entry.route(description)
      if (!params) continue
      const socket = {
        send(data) {
          if (typeof data !== 'string') {
            throw new TypeError('socket.send() takes a string - use JSON.stringify for an object')
          }
          sendText(id, data)
        },
        close(code = 1000, reason = '') {
          if (!isSendable(code) || encodeURI(reason).length > LONGEST_REASON) {
            throw new RangeError(
              `socket.close() cannot send ${code} - use 1000, or 4000 to 4999, with a short reason`,
            )
          }
          closeWith(id, code, reason)
        },
      }
      sockets.set(id, { entry, socket })
      run(id, 'open', { ...description, params })
      return entry.source
    }
    return null
  }

  const socketText = (id, text) => {
    if (sockets.has(id)) run(id, 'message', text)
  }

  const socketClosed = (id, code, reason) => {
    if (!sockets.has(id)) return
    run(id, 'close', code, reason)
    sockets.delete(id)
  }

  return {
    sources: entries.map((entry) => entry.source),
    problems,
    answer,
    openSocket,
    socketText,
    socketClosed,
  }
}
