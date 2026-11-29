export function installRecordClock({ key: name }) {
  const key = Symbol.for(name)
  if (globalThis[key]) return
  const real = {
    now: performance.now.bind(performance),
    Date: globalThis.Date,
    requestAnimationFrame: globalThis.requestAnimationFrame.bind(globalThis),
    cancelAnimationFrame: globalThis.cancelAnimationFrame.bind(globalThis),
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
  }
  const maxTimersPerStep = 10_000
  let manual = false
  let now = 0
  let dateOrigin = 0
  let offset = 0
  let ids = 1_000_000_000
  let frames = new Map()
  const timers = new Map()
  const animations = new Map()
  const handover = new Map()

  const nextTimer = () => {
    let next = null
    for (const timer of timers.values()) {
      if (timer.at > now) continue
      if (!next || timer.at < next.at || (timer.at === next.at && timer.id < next.id)) next = timer
    }
    return next
  }

  const runTimers = () => {
    let count = 0
    let timer
    while ((timer = nextTimer())) {
      if (++count > maxTimersPerStep) {
        throw new Error(
          `the clip clock fired more than ${maxTimersPerStep} timers in one frame - an interval of 0ms repeats without end`,
        )
      }
      if (timer.every === null) timers.delete(timer.id)
      else timer.at += Math.max(1, timer.every)
      try {
        timer.callback(...timer.args)
      } catch (error) {
        reportError(error)
      }
    }
  }

  const stepAnimations = (ms) => {
    for (const animation of document.getAnimations()) {
      const known = animations.has(animation)
      if (!known && animation.playState !== 'running') continue
      if (animation.playState === 'finished' || animation.playState === 'idle') continue
      const elapsed = known ? animations.get(animation) + ms : Number(animation.currentTime) || 0
      animations.set(animation, elapsed)
      const end = animation.effect?.getComputedTiming().endTime ?? Infinity
      if (elapsed >= end) {
        animations.delete(animation)
        animation.finish()
      } else {
        animation.pause()
        animation.currentTime = elapsed
      }
    }
  }

  const schedule = (callback, delay, args, every) => {
    const id = ids++
    const wait = Math.max(0, Number(delay) || 0)
    timers.set(id, { id, callback, args, at: now + wait, every })
    return id
  }

  class ClockDate extends real.Date {
    constructor(...args) {
      super(...(args.length === 0 ? [ClockDate.now()] : args))
    }
    static now() {
      return manual ? Math.round(dateOrigin + now) : real.Date.now() + Math.round(offset)
    }
  }

  globalThis[key] = {
    get time() {
      return now
    },
    stop() {
      if (!manual) return
      offset = Math.max(0, now - real.now())
      manual = false
      for (const timer of timers.values()) {
        const wait = Math.max(0, timer.at - now)
        handover.set(
          timer.id,
          timer.every === null
            ? real.setTimeout(timer.callback, wait, ...timer.args)
            : real.setInterval(timer.callback, timer.every, ...timer.args),
        )
      }
      timers.clear()
      for (const [id, callback] of frames) handover.set(id, real.requestAnimationFrame(callback))
      frames = new Map()
      for (const animation of animations.keys()) {
        if (animation.playState === 'paused') animation.play()
      }
      animations.clear()
    },
    step(ms) {
      now += ms
      runTimers()
      const due = frames
      frames = new Map()
      for (const callback of due.values()) {
        try {
          callback(now)
        } catch (error) {
          reportError(error)
        }
      }
      stepAnimations(ms)
    },
  }

  now = real.now()
  dateOrigin = real.Date.now() - now
  manual = true
  performance.now = () => (manual ? now : real.now() + offset)
  globalThis.Date = ClockDate
  globalThis.requestAnimationFrame = (callback) => {
    if (!manual) return real.requestAnimationFrame(callback)
    const id = ids++
    frames.set(id, callback)
    return id
  }
  globalThis.cancelAnimationFrame = (id) => {
    frames.delete(id)
    real.cancelAnimationFrame(handover.get(id) ?? id)
    handover.delete(id)
  }
  globalThis.setTimeout = (callback, delay = 0, ...args) => {
    if (!manual || typeof callback !== 'function') return real.setTimeout(callback, delay, ...args)
    return schedule(callback, delay, args, null)
  }
  globalThis.clearTimeout = (id) => {
    timers.delete(id)
    real.clearTimeout(handover.get(id) ?? id)
    handover.delete(id)
  }
  globalThis.setInterval = (callback, delay = 0, ...args) => {
    if (!manual || typeof callback !== 'function') return real.setInterval(callback, delay, ...args)
    return schedule(callback, delay, args, Math.max(0, Number(delay) || 0))
  }
  globalThis.clearInterval = (id) => {
    timers.delete(id)
    real.clearInterval(handover.get(id) ?? id)
    handover.delete(id)
  }
}
