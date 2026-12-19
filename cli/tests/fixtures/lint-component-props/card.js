import { component } from 'imp'
import { div } from 'imp/html'

const SIZES = ['sm', 'md', 'lg']

const LINK = { href: '', label: '' }

export const card = component('demo-card', {
  props: {
    title: '',
    size: SIZES,
    open: true,
    onOpen: () => {},
    items: [{ id: null, label: '' }],
    link: LINK,
  },
  setup: () => div(),
})

export const badge = component('demo-badge', {
  props: { tone: ['info', {}] },
  setup: () => div(),
})
