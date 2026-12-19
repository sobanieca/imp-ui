import { component } from 'imp'
import { div } from 'imp/html'
import { button } from 'imp/std'
import * as shellParts from 'imp/std/shell'
import { shell } from 'imp/std/shell'
import { badge, card } from './card.js'
import * as ui from './card.js'

export const page = component('demo-page', {
  setup: () => {
    const props = { colour: 'red' }
    return shell(
      { tenant: div('Acme'), navbar: { label: 'Main', items: [] }, effect: 'spin' },
      button({ lable: 'Save', variant: 'primry', disabled: 'no' }),
      button(props),
      shellParts.userCard({ name: 'Ada', avatar: null }),
      card({
        titel: 'Hi',
        size: 'xl',
        open: 1,
        items: [{ id: 1, lable: 'One' }],
        link: { href: '/', text: 'Home' },
      }),
      ui.card({ onOpen: 'save', title: `Hello` }),
      badge({ tone: 'info' }),
    )
  },
})
