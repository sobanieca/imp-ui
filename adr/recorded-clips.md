# Recorded clips - `*.clip.js` files, `record()`, and a clock of the page

## Context

An app often needs a video of itself for people to watch: the gameplay clip of a landing page, a
demo in a README, a clip in a store listing. The clip must be smooth, small, cropped to a part of
the screen, and the same each time that somebody records it again after a change of the look.

The recording of a spec, see `test-video-recording.md`, does not fit. It takes frames in real time,
as Chrome paints them. A headless page under capture paints at an uneven rate and drops frames, so
the clip is jerky. It records the whole viewport of the whole spec, and it writes into a folder of
review clips, not to a path of the app.

Projects that needed such a clip wrote a script of their own. The script launched a browser with
puppeteer, replaced the timers of the page with a clock that moves one frame at a time, took a
screenshot per frame, and called ffmpeg to encode an MP4 under a size budget. Each project kept a
copy of the clock, the server and the encode loop.

## Decision

A file that ends in `.clip.js` records a clip. It is an e2e file. imp serves the app, opens a page,
and runs the file with the e2e runner. Each test gets `record` beside `page`, `browser` and
`baseUrl`.

- **A clip file runs only on request.** `imp test --clips` runs every clip file, and
  `imp test <file>` runs one. A bare `imp test`, `--unit` and `--e2e` never run one. A clip writes
  files of the app, such as `public/gameplay.mp4`. A test run must not write them again, and a
  random scene would change them at every run. A file kind is the boundary, because a test option
  or a call in the body is not visible before the file runs. The lint and the dead-code check treat
  a clip file as a test file.
- **`record(options)` installs a clock of the page, then loads the page again.** The runner gives
  `installRecordClock` to `page.evaluateOnNewDocument`, so the clock is in place before the first
  script of the app. A clock that starts after the load leaves the timers of the load on real time,
  and those timers then fire at random frames of the clip. The runner removes the script when the
  clip stops.
- **The clock replaces the time sources of the page.** It replaces `setTimeout`, `setInterval`,
  `requestAnimationFrame`, `performance.now()` and `Date`. A step of the clock runs the timers that
  are due, in order, then the animation frame callbacks, with the new time. It also moves every
  running animation of `document.getAnimations()`. It pauses the animation and sets its
  `currentTime`, or it calls `finish()` at the end, so `transitionend` and `animationend` still
  fire. So CSS transitions, CSS animations and `element.animate()` follow the clock too.
- **A frame is one step and one screenshot.** The clip steps the clock by `1000 / fps` ms, waits
  for the microtasks of the page, and takes a PNG screenshot of the `clip` rectangle. A slow
  screenshot does not change the time in the page. `play(seconds)`, `until(fn)` and `skip(seconds)`
  are the three ways to move the clock. A wait of puppeteer on time never ends during a clip,
  because time does not pass between frames.
- **The browser encodes the MP4.** `save('x.mp4')` gives the frames to the same WebCodecs encode
  and the same Rust muxer as an MP4 recording of a spec. `maxBytes` encodes the frames again at a
  lower bitrate until the file fits. The H.264 encoder of Chrome has no constant-quality mode
  through WebCodecs, so the bitrate is the only control. `save('x.gif')` uses the GIF encoder of
  the imp process. `still(path, seconds)` writes one frame as PNG or JPEG.
- **At the end of the test, the page gets its real clock again.** The clip stops in the cleanup of
  the test. Due timers and frame callbacks move to the real timers, and paused animations play
  again. The time of the page does not move backward.
- **`imp test` takes `--env <name>`.** A clip often needs a build variant of the app, such as the
  game without a seasonal scene. `--env` selects an environment of `imp.json` for the served app of
  a spec or a clip, the same as `imp start --env`.

## Consequences

- A project records its clips with one file and one command, and needs no puppeteer, no static
  server and no ffmpeg of its own. The binary grows by a few hundred lines of JavaScript and Rust.
- A clip is smooth and has exact timing. A scene that the app plans in the same way gives the same
  frames. A random scene still gives a different clip at each run.
- The clock covers the time sources of the main page only. A worker, a `requestIdleCallback`, a
  media element and a network request keep real time. A frame does not wait for a network request.
- The MP4 path depends on WebCodecs H.264 in the browser under test, as for a spec recording.
- The frames stay in the runner page as PNG blobs until `save()`. A clip of a few minutes at a high
  resolution needs a lot of memory. A clip is short, so imp sets no limit.
