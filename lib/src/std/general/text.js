import { defineComponent } from '../shared/define.js'
import { p, span } from '../../api/html.js'
import { allowedOr } from '../shared/args.js'
import {
  ALIGNMENTS,
  alignRules,
  fontFamily,
  sizeRules,
  SIZES,
  token,
  toneRules,
  TONES,
  weightRules,
  WEIGHTS,
} from '../shared/css.js'

const styles = () => `
  p, span {
    margin: 0;
    ${fontFamily()}
    line-height: ${token('line-height-normal')};
  }

  ${toneRules()}
  ${sizeRules()}
  ${weightRules()}
  ${alignRules()}
`

const PROPS = {
  tone: TONES,
  size: SIZES,
  weight: WEIGHTS,
  align: ALIGNMENTS,
  inline: true,
}

const definition = {
  styles,
  props: PROPS,
  setup: (_self, props, children) => {
    const tone = allowedOr(props.tone, TONES, 'default')
    const size = allowedOr(props.size, SIZES, 'md')
    const weight = allowedOr(props.weight, WEIGHTS, 'normal')
    const align = allowedOr(props.align, ALIGNMENTS, 'start')
    const paragraphOrSpan = props.inline ? span : p
    return paragraphOrSpan(
      { class: [`tone-${tone}`, `size-${size}`, `weight-${weight}`, `align-${align}`] },
      ...children,
    )
  },
}

export const text = (...args) => defineComponent('text', () => definition)(...args)
