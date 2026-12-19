import { defineComponent } from '../shared/define.js'
import { a } from '../../api/html.js'
import { navigate } from '../../router.js'
import { url } from '../../location.js'
import { impLogger } from '../../logger.js'
import { allowedOr } from '../shared/args.js'
import { leavesTheApp, onPlainClick, safeHref } from '../shared/links.js'
import {
  focusRing,
  fontFamily,
  hoverColor,
  sizeRules,
  SIZES,
  token,
  TONES,
  weightRules,
  WEIGHTS,
} from '../shared/css.js'

const styles = () => `
  a {
    ${fontFamily()}
    color: ${token('color-primary')};
    line-height: ${token('line-height-normal')};
    text-decoration: underline;
    text-underline-offset: 2px;
    border-radius: ${token('radius-item')};
    transition: color ${token('duration-fast')} ease-out;
  }

  @media (hover: hover) {
    a:hover { color: ${hoverColor('color-primary')} }
  }

  a:focus-visible {${focusRing()}}

  a.tone-secondary { color: ${token('color-secondary')} }

  ${sizeRules()}
  ${weightRules()}

  @media (prefers-reduced-motion: reduce) {
    a { transition: none }
  }
`

const PROPS = {
  href: '',
  external: true,
  tone: TONES,
  size: SIZES,
  weight: WEIGHTS,
  events: null,
}

const definition = {
  styles,
  props: PROPS,
  setup: (_self, props, children) => {
    const tone = allowedOr(props.tone, TONES, 'default')
    const size = allowedOr(props.size, SIZES, 'md')
    const weight = allowedOr(props.weight, WEIGHTS, 'normal')
    const { external } = props
    const given = typeof props.href === 'string' && props.href !== ''
    if (!given) {
      impLogger.warn(`link: needs an 'href' - without one it renders text that cannot be followed`)
    }
    const href = safeHref('link', props.href)
    const linkable = href !== null
    const linkProps = {
      class: [`tone-${tone}`, `size-${size}`, `weight-${weight}`],
      events: props.events,
    }
    if (linkable) linkProps.href = url(href)
    if (external) {
      linkProps.target = '_blank'
      linkProps.rel = 'noopener'
    }
    const anchor = a(linkProps, ...children)
    if (linkable && !external && !leavesTheApp(href)) onPlainClick(anchor, () => navigate(href))
    return anchor
  },
}

export const link = (...args) => defineComponent('link', () => definition)(...args)
