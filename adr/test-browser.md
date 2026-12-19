# The test browser: the installed Chrome first, with software WebGL

## Context

`imp test` and `imp clip` drive Chrome. An app that draws with WebGL needs a GPU in that browser.
A cloud VM or a CI runner has no GPU. There, Chrome gives no WebGL by default, and
`getContext('webgl2')` returns `null`. The app then shows only its fallback page, so an e2e test or a
clip cannot reach the real app.

A test on a Debian cloud VM with no GPU showed this:

- Google Chrome 159 of the system gave no WebGL 2 with the flags of imp.
- Chrome for Testing 156 gave WebGL 2 through SwiftShader, the software GPU of Chrome, with no
  extra flag.
- With `--enable-unsafe-swiftshader`, both builds gave WebGL 2. `--use-angle=swiftshader` and
  `--ignore-gpu-blocklist` changed nothing.

A pinned Chrome for Testing build, downloaded first, would run the same Chrome on every machine. But
that build is an unzipped folder, and it lacks what the installer of Chrome sets up for the sandbox:

- On Linux, the sandbox needs unprivileged user namespaces. Ubuntu 23.10 and later, and with them
  the `ubuntu-latest` runners of GitHub Actions, allow them only to a program with an AppArmor
  profile. The installed Google Chrome brings one, the unzipped build has none, and it stops at
  start with "No usable sandbox". Every Ubuntu user would need a `sudo` step, and every CI job a
  `sysctl` step.
- On Windows, the sandboxed processes run as AppContainers, which read the browser folder only when
  `ALL APPLICATION PACKAGES` may. An installed Chrome has that right, an unzipped build does not,
  and then the network service fails with "Sandbox cannot access executable" and no page loads.

The pinned build also costs a download of about 150 MB per machine, a cache step in every CI, and
a browser that ages with known bugs until the next release of imp. The flag alone gives WebGL in the
installed Chrome, and a stable Chrome rarely changes the result of a test.

## Decision

- **imp resolves the browser in this order.** First `test.browser` in `imp.json`, then the
  `IMP_BROWSER` environment variable, then an installed Google Chrome, Chromium or Edge, found at
  its usual paths and on the `PATH`. Google Chrome comes first, because it brings its AppArmor
  profile on Ubuntu.
- **imp downloads a pinned Chrome for Testing build only where no browser is installed**, such as a
  Docker image. imp pins it by version, and by a sha256 hash per platform, in `cli/src/browser.rs`.
  It downloads the build once into the cache folder of imp at `~/.imp/browser/`, never inside a
  project, and extracts it with its own unzip. There is no build for Linux on arm64, and the Linux
  build needs glibc, which imp checks by its loader `/lib64/ld-linux-x86-64.so.2`. On such a machine
  imp asks for an installed Chromium.
- **imp always starts the browser with `--enable-unsafe-swiftshader`.** The flag permits SwiftShader
  only as a fallback. A machine with a GPU still draws on its GPU. So there is no `imp.json` key for
  it. The flag is in `Chrome::launch`, so `imp test` and `imp clip` get it both.
- **imp keeps the sandbox on.** It passes `--no-sandbox` only when it runs as root, where Chrome
  refuses to start otherwise. It keeps the last lines that Chrome writes to stderr, and shows them
  when Chrome exits or opens no DevTools port. When they name the sandbox and
  `/proc/sys/kernel/apparmor_restrict_unprivileged_userns` is `1`, which happens only with the
  downloaded build, it adds the fixes: install Google Chrome, or add the AppArmor profile from
  `docs/testing.md`. imp does not turn the sandbox off on its own, because
  `--enable-unsafe-swiftshader` adds to what a page can attack.
- **On Windows, imp lets the sandbox read the downloaded build.** It runs
  `icacls <folder> /grant *S-1-15-2-1:(OI)(CI)(RX)` each time it resolves that build, since a
  restored cache loses the rights of the files. Puppeteer's browser installer does the same.

## Consequences

- A machine with Chrome needs no download, no `sudo` and no CI step. The runners of GitHub Actions
  for Ubuntu, Windows and macOS have Google Chrome installed.
- The installed Chrome updates itself, so the tests never run in an old build with known bugs.
- Two machines can run the tests in different Chrome versions. A test that breaks in a new Chrome
  is fixed in the test or in the app, or pinned to a browser with `test.browser` or `IMP_BROWSER`.
- Chrome marks the flag "unsafe" because SwiftShader compiles shaders at runtime in the GPU process,
  which is a risk with an untrusted page. The test browser opens the app of the project from
  localhost, in a new profile that imp deletes after the run. imp accepts that risk.
- Software WebGL is slow. A 1080p video frame can block a buffer swap for over 500 ms, and
  `requestAnimationFrame` stops for that time. A test of what is drawn is reliable there. A test of
  timing, such as a frame rate, is not.
- An Ubuntu 23.10+ machine with no Chrome installed falls back to the download and needs Google
  Chrome or the AppArmor profile once.
- A CLI test (`test-webgl`) draws one pixel with WebGL 2 in the test browser, so a Chrome update
  that drops the fallback fails the tests.
