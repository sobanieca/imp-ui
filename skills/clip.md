# clip - record a planned video of the app from a *.clip.js file

```
imp clip [...paths]          record every *.clip.js file, in parallel (one file: full output)
imp clip --video <dir>       write the videos into <dir> (default: clip.dir of imp.json, then .imp/clips)
imp clip --video-format gif  gif or mp4 (default: clip.format of imp.json, then mp4)
imp clip --env <name>        serve the app with an environment of imp.json
imp clip --list              print the clip files as JSON
```

Also `--jobs <n>`, `--filter <text>`, `--mock` and `--no-mock`, as for `imp test`. A clip is a smooth
video for people: a demo in a pull request, a landing page clip. To debug a failing spec, use
`imp test --video` instead, see [testing](testing.md). A clip runs in the browser of `imp test`, with
WebGL 2 also on a machine with no GPU.

```js
import { test } from 'imp/test'

test('gameplay', async ({ page, record }) => {
  const clip = await record({
    fps: 30,
    viewport: { width: 360, height: 640, deviceScaleFactor: 1.6, isMobile: true },
    clip: { x: 0, y: 0, width: 360, height: 480 },
    maxBytes: 195_000,
  })
  await page.click('#start')
  await clip.until(() => game.time > 7)
  clip.still(clip.seconds + 0.6)
  await clip.play(2.5)
})
```

`imp clip gameplay.clip.js --video public` writes `public/gameplay.mp4` and `public/gameplay.jpg`.

| `record` option | Default          | Meaning                                                   |
| --------------- | ---------------- | --------------------------------------------------------- |
| `fps`           | `30`             | frames per second, and the step of the clock              |
| `viewport`      | the current page | as for `page.setViewport()`                               |
| `clip`          | the whole page   | `{ x, y, width, height }` in CSS px                       |
| `bitrate`       | from the size    | MP4 target bits per second                                |
| `maxBytes`      | no limit         | MP4: encode again at a lower bitrate; GIF: the test fails |

| Clip member                   | Meaning                                                     |
| ----------------------------- | ----------------------------------------------------------- |
| `await clip.play(seconds)`    | record frames for that many seconds                         |
| `await clip.until(fn)`        | record until `fn()` in the page is truthy (`{ limit: 30 }`) |
| `await clip.skip(seconds)`    | move the clock, record nothing                              |
| `clip.still(seconds)`         | also write that frame as `<name>.jpg` (default: now)        |
| `clip.frames`, `clip.seconds` | what is recorded so far                                     |

## Rules an agent gets wrong

- **The clip file does not name the output.** imp writes `<dir>/<name>.<format>` when the test
  passes. `<name>` is the file name without `.clip.js`. When the file has more than one test, it is
  `<name>-<test name>`. A failed test writes nothing.
- **A small `maxBytes` blurs an MP4.** Below 0.04 bits per pixel per frame (about 530 kbps for 576 x
  768 at 30 fps) the video turns blocky; imp writes it and prints `warning: ... too low for`. Size
  `maxBytes` from that floor, or cut seconds, the `clip`, the `deviceScaleFactor` or the `fps`.
- **`record()` runs once per test.** Put each clip in a test of its own.
- The default timeout of a clip test is 10 minutes, not 30 s. `test(name, fn, { timeout })` changes it.
- **A wait that polls on time hangs.** To wait without frames, loop `page.evaluate(test)` and
  `clip.skip(1 / fps)`.
- **`imp test` never runs a clip file.** Naming one in `imp test` is an error.
- **A wait on time never ends while a clip records.** Do not call `page.waitForFunction()` on a
  condition that needs time. Call `clip.until()`. A click or an `evaluate` acts at once.
- The clock controls `setTimeout`, `setInterval`, `requestAnimationFrame`, `performance.now()`,
  `Date` and every CSS or Web Animations animation. It starts before the first script of the app.
  imp gives the page its real clock again at the end of the test.
- The video size is `clip` times `deviceScaleFactor`, rounded down to even numbers.
- For a pull request, record a GIF (`--video-format gif`). GitHub plays a GIF inline in markdown.
  GitHub plays an MP4 only when it is dragged into a comment box.
- `imp.json`: `"clip": { "dir": "public", "format": "mp4" }`. A flag wins over the config.
