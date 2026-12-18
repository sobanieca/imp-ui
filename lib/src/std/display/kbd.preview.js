import { kbd } from 'imp/std/display'
import { stack } from 'imp/std/layout'
import { groups } from '../preview-groups.js'

export const name = 'Kbd'
export const group = groups.display

export const single = { scenario: 'One combination', component: kbd({ keys: 'Mod+Z' }) }

export const several = {
  scenario: 'Alternatives and named keys',
  component: stack(
    { gap: 2 },
    kbd({ keys: 'Shift+Mod+Z Mod+Y' }),
    kbd({ keys: 'Space K' }),
    kbd({ keys: 'ArrowLeft ArrowRight' }),
    kbd({ keys: 'Escape' }),
  ),
}
