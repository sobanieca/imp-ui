import { component, mount } from 'imp'
import { span } from 'imp/html'
import { openSocket } from 'imp/socket'
import { afterEach, beforeEach, expect, spy, test } from 'imp/test'

let sockets = []
const containers = []

class FakeSocket extends EventTarget {
  constructor(url) {
    super()
    this.url = url
    this.sent = []
    this.closedWith = null
    sockets.push(this)
  }
  send(data) {
    this.sent.push(data)
  }
  close(code) {
    this.closedWith = code ?? 'no code'
  }
  open() {
    this.dispatchEvent(new Event('open'))
  }
  receive(data) {
    this.dispatchEvent(new MessageEvent('message', { data }))
  }
  drop(code, reason = '') {
    this.dispatchEvent(new CloseEvent('close', { code, reason }))
  }
}

const RealSocket = globalThis.WebSocket

beforeEach(() => {
  sockets = []
  globalThis.WebSocket = FakeSocket
})

afterEach(() => {
  for (const container of containers.splice(0)) container.remove()
  globalThis.WebSocket = RealSocket
})

const probe = component('socket-probe', { setup: (self, run) => run(self) })

const page = () => {
  const container = document.createElement('div')
  document.body.append(container)
  containers.push(container)
  return container
}

const owned = (options) => {
  let live
  const host = probe((self) => {
    live = openSocket(self, '/api/live', options)
    return span({ title: live.status })
  })
  mount(page(), host)
  return { live, host }
}

const LONGEST_FIRST_WAIT = 500

const shown = (host) => host.shadowRoot.querySelector('span').title

test('a socket sends and receives JSON, and binds its status', () => {
  const heard = []
  const { live, host } = owned({ onMessage: (message) => heard.push(message) })
  expect(sockets[0].url).toEqual('/api/live')
  expect(live.send({ early: true })).toEqual(false)
  expect(shown(host)).toEqual('connecting')
  sockets[0].open()
  expect(shown(host)).toEqual('open')
  expect(live.send({ hello: 1 })).toEqual(true)
  sockets[0].receive('{"news":[1,2]}')
  sockets[0].receive('not json')
  expect(sockets[0].sent).toEqual(['{"hello":1}'])
  expect(heard).toEqual([{ news: [1, 2] }])
})

test(
  'a lost connection comes back, later after each failure',
  async ({ clock }) => {
    spy(Math, 'random', () => 0)
    const seen = []
    const { live } = owned({
      onOpen: () => seen.push('open'),
      onClose: (end) => seen.push(end),
    })
    sockets[0].open()
    sockets[0].drop(1012, 'restart')
    expect(live.status.get()).toEqual('connecting')
    expect(seen).toEqual(['open', { code: 1012, reason: 'restart', reconnects: true }])
    const comesBackAfter = async (wait) => {
      const count = sockets.length
      await clock.tick(wait - 1)
      expect(sockets.length).toEqual(count)
      await clock.tick(1)
      expect(sockets.length).toEqual(count + 1)
    }
    await comesBackAfter(LONGEST_FIRST_WAIT / 2)
    spy(Math, 'random', () => 1)
    for (const wait of [1000, 2000, 4000, 8000, 16_000, 30_000, 30_000]) {
      sockets.at(-1).drop(1006)
      await comesBackAfter(wait)
    }
    sockets.at(-1).open()
    expect(live.status.get()).toEqual('open')
    await clock.tick(10_000)
    sockets.at(-1).drop(1006)
    await comesBackAfter(LONGEST_FIRST_WAIT)
  },
  { fakeTimers: true },
)

test(
  'a server that ends the connection on purpose is not asked again',
  async ({ clock }) => {
    for (const code of [1000, 1005, 1008, 4001]) {
      const ends = []
      const { live } = owned({ onClose: (end) => ends.push(end) })
      const count = sockets.length
      sockets.at(-1).open()
      sockets.at(-1).drop(code)
      await clock.tick(60_000)
      expect(ends).toEqual([{ code, reason: '', reconnects: false }])
      expect(sockets.length).toEqual(count)
      expect(live.status.get()).toEqual('closed')
      expect(live.send(1)).toEqual(false)
    }
  },
  { fakeTimers: true },
)

test(
  'the heartbeat asks after silence, and leaves a dead connection at once',
  async ({ clock }) => {
    const heard = []
    const ends = []
    const { live } = owned({
      heartbeat: 5000,
      onMessage: (message) => heard.push(message),
      onClose: (end) => ends.push(end),
    })
    sockets[0].open()
    await clock.tick(4000)
    sockets[0].receive('1')
    await clock.tick(4000)
    expect(sockets[0].sent).toEqual([])
    await clock.tick(1000)
    expect(sockets[0].sent).toEqual(['ping'])
    sockets[0].receive('pong')
    expect(heard).toEqual([1])
    await clock.tick(10_000)
    expect(ends.map(({ code, reconnects }) => [code, reconnects])).toEqual([[1006, true]])
    expect(sockets[0].closedWith).toEqual('no code')
    sockets[0].drop(1006)
    expect(ends.length).toEqual(1)
    await clock.tick(LONGEST_FIRST_WAIT)
    sockets[1].open()
    expect(live.status.get()).toEqual('open')
  },
  { fakeTimers: true },
)

test(
  'a server that never answers is tried again, and the network coming back ends the wait',
  async ({ clock }) => {
    owned({})
    await clock.tick(10_000)
    expect(sockets[0].closedWith).toEqual('no code')
    globalThis.dispatchEvent(new Event('online'))
    expect(sockets.length).toEqual(2)
    await clock.tick(1000)
    expect(sockets.length).toEqual(2)
  },
  { fakeTimers: true },
)

test(
  'the socket ends with its component, and with close()',
  async ({ clock }) => {
    const ends = []
    const { host } = owned({ onClose: (end) => ends.push(end) })
    sockets[0].open()
    host.remove()
    await clock.tick(60_000)
    expect(sockets[0].closedWith).toEqual(1000)
    const { live } = owned({ onClose: (end) => ends.push(end) })
    sockets[1].drop(1006)
    live.close()
    globalThis.dispatchEvent(new Event('online'))
    await clock.tick(60_000)
    expect(sockets.length).toEqual(2)
    expect(ends.length).toEqual(1)
  },
  { fakeTimers: true },
)

test('a wrong call says what to pass', () => {
  const problems = []
  mount(
    page(),
    probe((self) => {
      for (const [url, options] of [
        ['', {}],
        ['/api/live', { retries: 3 }],
        ['/api/live', { onOpen: true }],
        ['/api/live', { heartbeat: 0 }],
      ]) {
        try {
          openSocket(self, url, options)
        } catch (error) {
          problems.push(error.message.split(' - ')[1])
        }
      }
    }),
  )
  expect(problems).toEqual([
    "url must be a string like '/api/live'",
    'options takes only { onOpen, onMessage, onClose, heartbeat }',
    'onOpen must be a function',
    'heartbeat must be a positive number of milliseconds',
  ])
})
