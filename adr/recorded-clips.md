# Recorded clips - `imp clip`, `*.clip.js` files, and a clock of the page

## Context

An app often needs a video of itself for people to watch: a demo in a pull request, the gameplay
clip of a landing page, a demo in a README, a clip in a store listing. The video must be smooth,
small, cropped to a part of the screen, and the same each time that somebody records it again after
a change of the look.

The recording of a spec, see `test-video-recording.md`, does not fit. It takes frames in real time,
as Chrome paints them. A headless page under capture paints at an uneven rate and drops frames, so
the video is jerky. It records the whole viewport of the whole spec.

Projects that needed such a video wrote a script of their own. The script launched a browser with
puppeteer, replaced the timers of the page with a clock that moves one frame at a time, took a
screenshot per frame, and called ffmpeg to encode an MP4 under a size budget. Each project kept a
copy of the clock, the server and the encode loop.

## Decision

A file that ends in `.clip.js` plans a clip, and the command `imp clip` records it. imp serves the
app, opens a page, and runs the file with the e2e runner. Each test gets `record` beside `page`,
`browser` and `baseUrl`.

- **A clip has a command of its own.** A clip writes files of the app, such as `public/gameplay.mp4`.
  A test run must not write them again, and a random scene would change them at every run. So
  `imp test` never runs a clip file, and it fails when a clip file is named. A file kind is the
  boundary, because a test option or a call in the body is not visible before the file runs. The
  lint and the dead-code check treat a clip file as a development file, the same as a test file.
- **The command chooses the output, not the file.** `--video <dir>` selects the folder, and
  `--video-format gif | mp4` selects the format, the same flags as `imp test`. Without a flag, imp
  uses `clip.dir` and `clip.format` of `imp.json`, then `.imp/clips/` and `mp4`. A flag wins over
  the config. So one clip file gives a GIF for a pull request and an MP4 for a page, with no change
  to the file.
- **imp names the video after the file.** `gameplay.clip.js` gives `gameplay.mp4`. When the file
  has more than one test, imp adds the slug of the test name, as in `demo-opens-the-menu.mp4`. The
  count of tests in the file decides it, so the name does not depend on `--filter`. `clip.still(seconds)`
  writes one frame as `<name>.jpg` beside the video. It takes a time, so a scene can choose the
  frame at a moment that it finds while it records.
- **imp saves the clip when the test passes.** The runner keeps a list of finishers per test. It
  runs them after the body of the test, before `afterEach`, and only when the body passed. An error
  of a finisher fails the test. So a failed scene does not replace a good video. `record()` runs
  once per test, because one test gives one file name.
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
- **The browser encodes the MP4.** The frames go to the same WebCodecs encode and the same Rust
  muxer as an MP4 recording of a spec. With `maxBytes`, imp writes the file only when it fits. For
  an MP4, the runner encodes the frames again at a lower bitrate until the file fits. The H.264
  encoder of Chrome has no constant-quality mode through WebCodecs, so the bitrate is the only
  control. Below 0.04 bits per pixel per frame that encoder sits at its coarsest quantizer on most
  frames, and a clip that fits looks blocky and blurred, so the runner writes it with a warning that
  names the `maxBytes` or `bitrate` that keeps it sharp. A GIF has no bitrate, so a GIF over
  `maxBytes` fails the test. The GIF encoder of the imp
  process encodes a GIF.
- **At the end of the test, the page gets its real clock again.** The clip stops in the cleanup of
  the test. Due timers and frame callbacks move to the real timers, and paused animations play
  again. The time of the page does not move backward.
- **`imp clip` takes `--env <name>`.** A clip often needs a build variant of the app, such as the
  game without a seasonal scene. `--env` selects an environment of `imp.json` for the served app,
  the same as `imp start --env`. `imp test` takes the same flag for a spec.
- **A clip test has a timeout of 10 minutes.** A frame costs one screenshot, so a clip of 15
  seconds at 30 fps takes 450 screenshots, longer than the 30 seconds of a spec. Each request of the
  runner page counts as activity. The capture and the encode each send one per second of clip, so
  the idle limit of the runner does not stop a long capture or a long encode.
- **Several clip files run in parallel.** Like `imp test --e2e`, `imp clip` starts one subprocess
  per file, and `--jobs <n>` caps the number. One clip file runs in the imp process, with its full
  output.

## Consequences

- A project records its videos with one file and one command, and needs no puppeteer, no static
  server and no ffmpeg of its own. The binary grows by a few hundred lines of JavaScript and Rust.
- A clip is smooth and has exact timing. A scene that the app plans in the same way gives the same
  frames. A random scene still gives a different clip at each run.
- A clip file cannot write two videos from one test, and cannot choose a file name of its own. A
  second video needs a second test.
- The clock covers the time sources of the main page only. A worker, a `requestIdleCallback`, a
  media element and a network request keep real time. A frame does not wait for a network request.
- The MP4 path depends on WebCodecs H.264 in the browser under test, as for a spec recording.
- The frames stay in the runner page as PNG blobs until the test ends. A clip of a few minutes at a
  high resolution needs a lot of memory. A clip is short, so imp sets no limit.
