import { defineComponent } from '../shared/define.js'
import { div, el } from '../../api/html.js'
import { defaultMessages } from '../../api/i18n.js'
import { allowedOr, bindValue, stopOnRemove } from '../shared/args.js'
import { createFieldBinding } from './field.js'
import { FORM_MESSAGES } from './form-state.js'
import { controlStyles } from './control-css.js'
import { impLogger } from '../../logger.js'
import { createState } from '../../state.js'
import { button } from '../general/button.js'
import { copyButton } from '../general/copy-button.js'
import { icon } from '../general/icon.js'
import { luEye, luEyeOff, luMinus, luPlus } from '../../icons/lucide-icons.js'
import { translatedLabel } from '../shared/translated-label.js'
import { groupSeamRules, token } from '../shared/css.js'
import {
  BINDING_PROPS,
  CONTROL_ID,
  createShell,
  SHELL_PROPS,
  shellStyles,
  VALIDATION_PROPS,
} from './shell.js'

const NAME = 'textField'

const TYPES = ['text', 'email', 'tel', 'url', 'secret', 'search', 'number', 'time']

const STEP_DOWN_KEY = 'imp.form.stepDown'

const STEP_UP_KEY = 'imp.form.stepUp'

const REVEAL_KEY = 'imp.form.reveal'

const asDisplayValue = (value) => (value === undefined || value === null ? '' : String(value))

const numberFrom = (raw) => {
  if (raw.trim() === '') return undefined
  const parsed = Number(raw)
  return Number.isNaN(parsed) ? raw : parsed
}

const numberCheck = (value) =>
  typeof value === 'string' && value.trim() !== '' ? { key: 'imp.form.number' } : null

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

const timeCheck = (min, max) => (value) => {
  if (value === undefined || value === null || value === '') return null
  if (!TIME.test(value)) return { key: 'imp.form.pattern' }
  if (min !== undefined && value < min) return { key: 'imp.form.min', params: { min } }
  if (max !== undefined && value > max) return { key: 'imp.form.max', params: { max } }
  return null
}

const multilineOf = (props) => {
  if (props.rows === undefined) return false
  if (props.type !== undefined && props.type !== 'text') {
    impLogger.warn(
      `${NAME}: 'rows' makes a multi-line field, which has no 'type' - ignoring type '${props.type}'`,
    )
  }
  return true
}

const stepOf = (props, numeric) => {
  if (props.step === undefined) return {}
  if (numeric) return { step: props.step }
  impLogger.warn(`${NAME}: 'step' applies to type 'number' only - ignoring it`)
  return {}
}

const stepperOf = (props, numeric) => {
  if (!props.stepper) return false
  if (numeric) return true
  impLogger.warn(`${NAME}: 'stepper' applies to type 'number' only - ignoring it`)
  return false
}

const revealOf = (props, secret) => {
  if (props.reveal === undefined) return secret
  if (secret) return Boolean(props.reveal)
  impLogger.warn(`${NAME}: 'reveal' applies to type 'secret' only - ignoring it`)
  return false
}

const joinedStyles = () => `
  .joined {
    display: flex;
    align-items: stretch;
  }

  .joined > input,
  .joined > textarea {
    flex: 1 1 auto;
    min-inline-size: 0;
  }

  .joined > input[type='number'] {
    appearance: textfield;
  }

  .joined input::-webkit-inner-spin-button,
  .joined input::-webkit-outer-spin-button {
    appearance: none;
    margin: 0;
  }

  ${groupSeamRules('.joined:not(.multiline)')}

  .joined.multiline {
    align-items: flex-start;
    gap: ${token('space-2')};
  }
`

const PROPS = {
  ...BINDING_PROPS,
  ...SHELL_PROPS,
  ...VALIDATION_PROPS,
  type: TYPES,
  rows: 0,
  step: 0,
  placeholder: '',
  readonly: true,
  autocomplete: '',
  stepper: true,
  copy: true,
  reveal: true,
}

const definition = {
  styles: () => `${shellStyles()}\n${controlStyles()}\n${joinedStyles()}`,
  props: PROPS,
  setup: (self, props, children) => {
    if (children.length > 0) {
      impLogger.warn(`${NAME}: takes no content - pass 'label' and 'help' instead of children`)
    }
    const multiline = multilineOf(props)
    const type = multiline ? null : allowedOr(props.type, TYPES, 'text')
    const secret = type === 'secret'
    const revealable = revealOf(props, secret)
    const numeric = type === 'number'
    const clock = type === 'time'
    const custom = typeof props.validate === 'function' ? props.validate : null
    if ((numeric || clock) && props.validate !== undefined && custom === null) {
      impLogger.warn(
        `${NAME}: 'validate' must be a function returning a message or null - ignoring it`,
      )
    }
    const checkTime = clock ? timeCheck(props.min, props.max) : null
    const validate = numeric
      ? (value, context) => numberCheck(value) ?? custom?.(value, context) ?? null
      : clock
        ? (value, context) => checkTime(value) ?? custom?.(value, context) ?? null
        : props.validate
    const bound = clock
      ? { ...props, min: undefined, max: undefined, validate }
      : { ...props, validate, secret }
    const binding = createFieldBinding(NAME, bound, { self })
    const control = el(multiline ? 'textarea' : 'input', {
      id: CONTROL_ID,
      ...(multiline ? { rows: props.rows } : { type: secret ? 'password' : type }),
      ...(secret ? { 'data-imp-secret': '' } : {}),
      ...(props.placeholder === undefined ? {} : { placeholder: props.placeholder }),
      ...(props.autocomplete === undefined ? {} : { autocomplete: props.autocomplete }),
      ...(props.readonly ? { readonly: true } : {}),
      ...stepOf(props, numeric),
      ...(clock && props.min !== undefined ? { min: props.min } : {}),
      ...(clock && props.max !== undefined ? { max: props.max } : {}),
      events: {
        input: () => binding.commit(numeric ? numberFrom(control.value) : control.value),
        blur: () => {
          binding.leave()
          binding.check()
        },
      },
    })
    bindValue(self, props.disabled, (value) => {
      control.disabled = Boolean(value)
    })
    stopOnRemove(
      self,
      binding.watch((value) => {
        const next = asDisplayValue(value)
        if (control.value !== next) control.value = next
      }),
    )
    const nudge = (direction) => {
      if (direction > 0) control.stepUp()
      else control.stepDown()
      binding.touch()
      binding.commit(numberFrom(control.value))
      binding.check()
    }
    const stepButton = (direction, key, glyph) =>
      button(
        {
          square: true,
          label: translatedLabel(self, key),
          disabled: props.readonly ? true : props.disabled,
          events: { click: () => nudge(direction) },
        },
        icon(glyph),
      )
    const revealed = createState('imp.textField.revealed', false)
    const revealButton = () => {
      revealed.watch(self, (shown) => {
        control.type = shown ? 'text' : 'password'
      })
      return button(
        {
          square: true,
          label: translatedLabel(self, REVEAL_KEY),
          pressed: revealed,
          disabled: props.disabled,
        },
        revealed.view((shown) => icon(shown ? luEyeOff : luEye)),
      )
    }
    const stepper = stepperOf(props, numeric)
    const addons = [
      ...(stepper ? [stepButton(-1, STEP_DOWN_KEY, luMinus)] : []),
      control,
      ...(stepper ? [stepButton(1, STEP_UP_KEY, luPlus)] : []),
      ...(revealable ? [revealButton()] : []),
      ...(props.copy ? [copyButton({ value: () => control.value })] : []),
    ]
    const presented =
      addons.length > 1 ? div({ class: { joined: true, multiline } }, ...addons) : null
    const shell = createShell(self, props, control, { presented })
    shell.attach(binding)
    return shell.root
  },
}

export const textField = (...args) =>
  defineComponent(
    NAME,
    () => definition,
    () => defaultMessages(FORM_MESSAGES),
  )(...args)
