import { component } from 'imp'
import { div } from 'imp/html'
import { initState } from 'imp/state'
import { beforeEach, expect, spy, test } from 'imp/test'

const warnings = () => spy(console, 'warn', () => {})

const warned = (warn, text) => warn.calls.some(([first]) => String(first).includes(text))

const SIZES = ['sm', 'md', 'lg']

const card = component('ps-card', {
  props: {
    title: '',
    count: 0,
    open: true,
    onOpen: () => {},
    size: SIZES,
    tags: [''],
    rows: [],
    footer: { note: '', link: { href: '', label: '' } },
    items: [{ id: null, label: '' }],
    content: null,
  },
  setup: () => div(),
})

const stateHost = component('ps-state-host', { setup: (self, init) => init(self) })

beforeEach(() => {
  document.body.replaceChildren()
})

test('a component with props warns about a prop its shape does not list', () => {
  const warn = warnings()
  card({ titel: 'Hello' })
  expect(
    warned(
      warn,
      "ps-card: unknown prop 'titel' - supported props are 'title', 'count', 'open', 'onOpen'",
    ),
  ).toBeTruthy()
})

test('a value of the wrong kind warns with the expected kind', () => {
  const warn = warnings()
  card({ title: 3, count: '3', open: 'yes', onOpen: 'save', rows: 'none' })
  expect(warned(warn, "ps-card: 'title' must be a string - got 3")).toBeTruthy()
  expect(warned(warn, "ps-card: 'count' must be a number - got '3'")).toBeTruthy()
  expect(warned(warn, "ps-card: 'open' must be true or false - got 'yes'")).toBeTruthy()
  expect(warned(warn, "ps-card: 'onOpen' must be a function - got 'save'")).toBeTruthy()
  expect(warned(warn, "ps-card: 'rows' must be an array - got 'none'")).toBeTruthy()
})

test('a value outside a list of allowed values warns with the list', () => {
  const warn = warnings()
  card({ size: 'xl' })
  expect(warned(warn, "ps-card: 'size' must be one of 'sm', 'md', 'lg' - got 'xl'")).toBeTruthy()
})

test('nested objects and array items are checked key by key', () => {
  const warn = warnings()
  card({
    footer: { note: 'Hi', link: { href: '/', lable: 'Home' } },
    items: [
      { id: 1, label: 'One' },
      { id: 2, title: 'Two' },
    ],
    tags: ['a', 2],
  })
  expect(warned(warn, "ps-card: unknown 'footer.link' key 'lable'")).toBeTruthy()
  expect(warned(warn, "ps-card: unknown 'items[1]' key 'title'")).toBeTruthy()
  expect(warned(warn, "ps-card: 'tags[1]' must be a string - got 2")).toBeTruthy()
})

test('valid props, a missing prop, null, a state and any value of a null shape pass', () => {
  const warn = warnings()
  document.body.append(
    stateHost((self) =>
      card({
        title: initState(self, 'ps.title', 'Live'),
        count: 2,
        open: null,
        size: 'md',
        content: div('Anything'),
        footer: div('Content in place of data'),
      }),
    ),
  )
  expect(warn.calls.length).toEqual(0)
})

test('a component without props checks nothing', () => {
  const warn = warnings()
  const plain = component('ps-plain', { setup: () => div() })
  plain({ anything: true })
  expect(warn.calls.length).toEqual(0)
})

test('a shape value outside the vocabulary warns when the component is defined', () => {
  const warn = warnings()
  component('ps-bad-shape', { props: { size: ['sm', {}] }, setup: () => div() })
  component('ps-bad-list', { props: ['title'], setup: () => div() })
  expect(warned(warn, "component 'ps-bad-shape': a list of allowed values holds")).toBeTruthy()
  expect(warned(warn, "component 'ps-bad-list': props must be an object")).toBeTruthy()
})
