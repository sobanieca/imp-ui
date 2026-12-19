import { defineComponent } from '../shared/define.js'
import { el } from '../../api/html.js'
import { allowedOr } from '../shared/args.js'
import { ALIGNMENTS, alignRules, token, toneRules, TONES } from '../shared/css.js'

const LEVELS = [1, 2, 3, 4, 5, 6]

const styles = () => `
  h1, h2, h3, h4, h5, h6 {
    margin: 0;
    font-family: ${token('font-family-heading')};
    font-weight: ${token('font-weight-bold')};
    line-height: ${token('line-height-tight')};
    text-wrap: balance;
  }

  h1 { font-size: ${token('font-size-2xl')} }
  h2 { font-size: ${token('font-size-xl')} }
  h3 { font-size: ${token('font-size-lg')} }
  h4, h5, h6 { font-size: ${token('font-size-md')} }

  ${toneRules()}

  .tone-default {
    color: ${token('color-heading')};
  }

  ${alignRules()}
`

const PROPS = {
  level: LEVELS,
  tone: TONES,
  align: ALIGNMENTS,
}

const definition = {
  styles,
  props: PROPS,
  setup: (_self, props, children) => {
    const level = allowedOr(props.level, LEVELS, 1)
    const tone = allowedOr(props.tone, TONES, 'default')
    const align = allowedOr(props.align, ALIGNMENTS, 'start')
    return el(`h${level}`, { class: [`tone-${tone}`, `align-${align}`] }, ...children)
  },
}

export const heading = (...args) => defineComponent('heading', () => definition)(...args)
