import { expect, test } from 'imp/test'

const MODAL = '#modal imp-dialog >>> .panel'
const WINDOW = '#window imp-dialog >>> .panel'

const settled = (page, selector) =>
  page.$eval(
    selector,
    async (node) => void (await Promise.all(node.getAnimations().map(({ finished }) => finished))),
  )

const boxOf = (page, selector) =>
  page.$eval(selector, (node) => {
    const { left, right, top } = node.getBoundingClientRect()
    return { left, right, top }
  })

const backAt = (page, selector, box) =>
  page.$eval(
    selector,
    (node, { left, top }) =>
      new Promise((resolve, reject) => {
        const deadline = performance.now() + 2000
        const check = () => {
          const rect = node.getBoundingClientRect()
          if (
            Math.round(rect.left) === Math.round(left)
            && Math.round(rect.top) === Math.round(top)
          ) {
            resolve()
          } else if (performance.now() > deadline) {
            reject(new Error(`the window stayed at ${rect.left},${rect.top}, not ${left},${top}`))
          } else {
            requestAnimationFrame(check)
          }
        }
        check()
      }),
    box,
  )

const scrollTop = (page) => page.evaluate(() => document.scrollingElement.scrollTop)

const EXIT_FLOOR_MS = 100

const PROBE_KEY = 'impCloseProbe'

const watchClose = (page, selector) =>
  page.$eval(
    selector,
    (node, key) => {
      const probe = { pressedAt: 0, delay: 0 }
      globalThis[key] = probe
      document.addEventListener(
        'keydown',
        (event) => {
          if (event.key === 'Escape') probe.pressedAt = performance.now()
        },
        { capture: true, once: true },
      )
      const observer = new MutationObserver(() => {
        if (node.open) return
        observer.disconnect()
        probe.delay = performance.now() - probe.pressedAt
      })
      observer.observe(node, { attributes: true, attributeFilter: ['open'] })
    },
    PROBE_KEY,
  )

const closeDelay = async (page) => {
  const handle = await page.waitForFunction((key) => globalThis[key].delay, {}, PROBE_KEY)
  return await handle.jsonValue()
}

test('a modal dialog takes the top layer, holds the page still and gives it back', async ({
  page,
}) => {
  await page.evaluate(() => document.scrollingElement.scrollTo(0, 0))
  await page.click('#dialogs #open-modal')
  await settled(page, MODAL)

  expect(await page.$eval(MODAL, (node) => node.matches(':modal'))).toEqual(true)
  expect(await page.$eval(MODAL, (node) => getComputedStyle(node).opacity)).toEqual('1')
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toEqual(
    'hidden',
  )

  await watchClose(page, MODAL)
  await page.keyboard.press('Escape')
  expect((await closeDelay(page)) >= EXIT_FLOOR_MS).toBeTruthy()
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toEqual(
    'visible',
  )
})

test('a non-modal dialog leaves the page scrollable and can be dragged around', async ({
  page,
}) => {
  await page.click('#dialogs #open-window')
  await settled(page, WINDOW)

  expect(await page.$eval(WINDOW, (node) => node.matches(':popover-open'))).toEqual(true)
  expect(await page.$eval(WINDOW, (node) => node.matches(':modal'))).toEqual(false)
  const opener = await (await page.$('#dialogs #open-window')).boundingBox()
  const opened = await page.$eval(WINDOW, (node) => {
    const { top, bottom } = node.getBoundingClientRect()
    return { top, bottom }
  })
  const gapBelow = opened.top - (opener.y + opener.height)
  const gapAbove = opener.y - opened.bottom
  const adjacent = (gap) => gap >= 0 && gap < 24
  expect(adjacent(gapBelow) || adjacent(gapAbove)).toEqual(true)

  const before = await boxOf(page, WINDOW)
  const origin = await scrollTop(page)
  await page.evaluate((top) => document.scrollingElement.scrollTo(0, top), origin + 120)
  expect(await scrollTop(page)).toEqual(origin + 120)
  await page.evaluate((top) => document.scrollingElement.scrollTo(0, top), origin)
  await page.waitForFunction((top) => document.scrollingElement.scrollTop === top, {}, origin)
  await backAt(page, WINDOW, before)

  const bar = await page.$('#window imp-dialog >>> .bar')
  const barBox = await bar.boundingBox()
  await page.mouse.move(barBox.x + barBox.width / 2, barBox.y + barBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(barBox.x + barBox.width / 2 + 40, barBox.y + barBox.height / 2 + 30)
  await page.mouse.up()

  const after = await boxOf(page, WINDOW)
  expect(Math.round(after.left - before.left)).toEqual(40)
  expect(Math.round(after.top - before.top)).toEqual(30)
})

test('selecting text across a modal dialog does not dismiss it', async ({ page }) => {
  await page.click('#dialogs #open-modal')
  await settled(page, MODAL)

  const body = await (await page.$('#modal imp-dialog >>> .body')).boundingBox()
  const bar = await (await page.$('#modal imp-dialog >>> .bar')).boundingBox()
  await page.mouse.move(body.x + 20, body.y + body.height / 2)
  await page.mouse.down()
  await page.mouse.move(bar.x + 20, bar.y + bar.height / 2, { steps: 10 })
  await page.mouse.up()
  await settled(page, MODAL)

  expect(await page.$eval(MODAL, (node) => node.open)).toEqual(true)

  await page.keyboard.press('Escape')
  await page.waitForFunction(() => {
    const frame = document.querySelector('dialog-showcase')?.shadowRoot
    return (
      frame?.querySelector('#modal imp-dialog').shadowRoot.querySelector('.panel').open === false
    )
  })
})

test('a second window opens alongside the first, and both stay above the page', async ({
  page,
}) => {
  await page.click('#dialogs #open-modal')
  await settled(page, MODAL)
  expect(await page.$eval(WINDOW, (node) => node.matches(':popover-open'))).toEqual(true)
  expect(await page.$eval(MODAL, (node) => node.matches(':modal'))).toEqual(true)
})

const END_DRAWER = '#end imp-drawer >>> .panel'
const PANEL_DRAWER = '#panel imp-drawer >>> .panel'
const MIRRORED_DRAWER = '#mirrored imp-drawer >>> .panel'

const offsetOf = (page, selector) =>
  page.$eval(selector, (node) => getComputedStyle(node).getPropertyValue('--overlay-offset'))

const viewportWidth = (page) => page.evaluate(() => document.documentElement.clientWidth)

const dismissed = async (page) => {
  await page.keyboard.press('Escape')
  await settled(page, MODAL)
  await page.waitForFunction(() => {
    const frame = document.querySelector('dialog-showcase')?.shadowRoot
    return (
      frame?.querySelector('#modal imp-dialog').shadowRoot.querySelector('.panel').open === false
    )
  })
}

test('a drawer from the end slides in from the right under ltr and sits on that edge', async ({
  page,
}) => {
  await dismissed(page)
  expect(await offsetOf(page, END_DRAWER)).toEqual('100% 0')
  await page.click('#drawers #open-end')
  await settled(page, END_DRAWER)
  expect(await page.$eval(END_DRAWER, (node) => node.matches(':modal'))).toEqual(true)
  const box = await page.$eval(END_DRAWER, (node) => {
    const { left, right, top, height } = node.getBoundingClientRect()
    return { left, right, top, height }
  })
  expect(Math.round(box.right)).toEqual(await viewportWidth(page))
  expect(box.left > 0).toBeTruthy()
  expect(Math.round(box.top)).toEqual(0)
  expect(Math.round(box.height)).toEqual(await page.evaluate(() => innerHeight))
  await page.keyboard.press('Escape')
  await settled(page, END_DRAWER)
  await page.waitForFunction(() => {
    const frame = document.querySelector('drawer-showcase')?.shadowRoot
    return frame?.querySelector('#end imp-drawer').shadowRoot.querySelector('.panel').open === false
  })
})

test('a drawer on a phone is as tall as its content', async ({ page }) => {
  await page.setViewport({ width: 420, height: 720 })
  await page.click('#drawers #open-end')
  await settled(page, END_DRAWER)
  const fit = await page.$eval(END_DRAWER, (node) => {
    const { top, height } = node.getBoundingClientRect()
    const content = [...node.children].reduce((sum, child) => sum + child.offsetHeight, 0)
    return { top, height, inner: node.clientHeight, content }
  })
  expect(Math.round(fit.top)).toEqual(0)
  expect(fit.height < 720).toBeTruthy()
  expect(Math.abs(fit.inner - fit.content) <= 1).toBeTruthy()
  await page.keyboard.press('Escape')
  await settled(page, END_DRAWER)
  await page.waitForFunction(() => {
    const frame = document.querySelector('drawer-showcase')?.shadowRoot
    return frame?.querySelector('#end imp-drawer').shadowRoot.querySelector('.panel').open === false
  })
  await page.setViewport({ width: 800, height: 600 })
})

test('a drawer is mirrored to the left under rtl, and a non-modal one leaves the page live', async ({
  page,
}) => {
  expect(await offsetOf(page, PANEL_DRAWER)).toEqual('100% 0')
  expect(await offsetOf(page, MIRRORED_DRAWER)).toEqual('-100% 0')

  await page.click('#drawers #open-panel')
  await settled(page, PANEL_DRAWER)
  expect(await page.$eval(PANEL_DRAWER, (node) => node.matches(':popover-open'))).toEqual(true)
  expect(Math.round((await boxOf(page, PANEL_DRAWER)).right)).toEqual(await viewportWidth(page))
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toEqual(
    'visible',
  )
  await page.click('#panel imp-drawer >>> .close')
  await settled(page, PANEL_DRAWER)

  await page.click('#drawers #open-mirrored')
  await settled(page, MIRRORED_DRAWER)
  expect(Math.round((await boxOf(page, MIRRORED_DRAWER)).left)).toEqual(0)
  await page.keyboard.press('Escape')
  await settled(page, MIRRORED_DRAWER)
})

const GUARDED = '#guarded imp-dialog >>> .panel'

const refusalCount = (page) => page.$eval('#guarded-refusals', (node) => Number(node.textContent))

test('a dialog whose beforeClose refuses stays open through repeated escapes', async ({ page }) => {
  await page.click('#dialogs #open-guarded')
  await settled(page, GUARDED)

  for (let press = 1; press <= 3; press += 1) {
    await page.keyboard.press('Escape')
    await page.waitForFunction(
      (count) =>
        Number(
          document.querySelector('dialog-showcase').shadowRoot.querySelector('#guarded-refusals')
            .textContent,
        ) === count,
      {},
      press,
    )
  }
  await page.mouse.click(4, 4)
  await page.click('#guarded imp-dialog >>> .close')
  await settled(page, GUARDED)

  expect(await refusalCount(page)).toEqual(5)
  expect(await page.$eval(GUARDED, (node) => node.open)).toEqual(true)
  expect(await page.$eval(GUARDED, (node) => node.matches(':modal'))).toEqual(true)

  await page.click('#guarded imp-dialog >>> #guarded-done')
  await settled(page, GUARDED)
  expect(await page.$eval(GUARDED, (node) => node.open)).toEqual(false)
})
