# The pinned test browser, with software WebGL

## Context

`imp test` and `imp clip` drive Chrome. An app that draws with WebGL needs a GPU in that browser.
A cloud VM or a CI runner has no GPU. There, the stable Chrome of the system gives no WebGL at all,
and `getContext('webgl2')` returns `null`. The app then shows only its fallback page, so an e2e
test or a clip cannot reach the real app.

A test on a Debian cloud VM with no GPU showed this:

- Google Chrome 159 of the system gave no WebGL 2 with the flags of imp.
- Chrome for Testing 156, the build that imp pinned then, gave WebGL 2 through SwiftShader, the
  software GPU of Chrome, with no extra flag.
- With `--enable-unsafe-swiftshader`, both builds gave WebGL 2. `--use-angle=swiftshader` and
  `--ignore-gpu-blocklist` changed nothing.

imp used an installed Chrome before the pinned build. So the result of a test depended on the
Chrome version of each machine.

On Linux, the Chrome sandbox needs unprivileged user namespaces. Ubuntu 23.10 and later, and with
them the `ubuntu-latest` runners of GitHub Actions, allow them only to a program with an AppArmor
profile. The installed Google Chrome brings one. A Chrome for Testing build in `~/.imp/browser/`
has none, so it stops at start with "No usable sandbox". The first CI run of the pinned build
failed every Linux browser test this way, with only "the browser exited" to show for it.

## Decision

- **imp resolves the browser in this order.** First `test.browser` in `imp.json`, then the
  `IMP_BROWSER` environment variable, then the pinned Chrome for Testing build. imp pins that build
  by version, and by a sha256 hash per platform, in `cli/src/browser.rs`. It downloads the build
  once into the cache folder of imp at `~/.imp/browser/`, never inside a project, and extracts it
  with its own unzip.
- **An installed Chrome or Chromium is used only where no pinned build runs.** Chrome for Testing
  has no build for Linux on arm64. Its Linux build needs glibc. On such a machine, imp finds an
  installed Chrome or Chromium on the system. imp checks for glibc by its loader
  `/lib64/ld-linux-x86-64.so.2`, which is the interpreter of the pinned binary.
- **imp always starts the browser with `--enable-unsafe-swiftshader`.** The flag permits SwiftShader
  only as a fallback. A machine with a GPU still draws on its GPU. So there is no `imp.json` key for
  it. The flag is in `Chrome::launch`, so `imp test` and `imp clip` get it both.
- **imp keeps the sandbox on, and explains a browser that cannot start it.** imp passes
  `--no-sandbox` only when it runs as root, where Chrome refuses to start otherwise. It keeps the
  last lines that Chrome writes to stderr. When Chrome exits or opens no DevTools port, the error
  shows them. When they name the sandbox and
  `/proc/sys/kernel/apparmor_restrict_unprivileged_userns` is `1`, it adds the two fixes: an
  AppArmor profile for the pinned build on a desktop (`docs/testing.md`), or
  `sysctl kernel.apparmor_restrict_unprivileged_userns=0` on a CI runner. imp does not turn the
  sandbox off on its own, because the pinned build ages and gets known bugs while it is pinned,
  and `--enable-unsafe-swiftshader` adds to what a page can attack.
- **On Windows, imp lets the sandbox read the pinned build.** The sandboxed processes of Chrome run
  as AppContainers, which read the browser folder only when `ALL APPLICATION PACKAGES` may. An
  installed Chrome has that right, an unzipped build does not, and then the network service fails
  with "Sandbox cannot access executable" and no page loads. imp runs
  `icacls <folder> /grant *S-1-15-2-1:(OI)(CI)(RX)` each time it resolves the pinned build, since a
  CI cache restores the files without their rights. Puppeteer's browser installer does the same.
- **A sealed CI needs no network for the browser.** `IMP_CACHE_DIR` moves the cache folder, so a CI
  can restore a cached folder that already holds the browser. `test.browser` and `IMP_BROWSER` point
  at a browser that the image of the CI already has. imp adds no download mirror, because a mirror
  is one more address to trust.

## Consequences

- Every machine runs the tests in the same Chrome version, and a Chrome update on the machine does
  not change a test result.
- A machine that had Chrome installed now downloads the pinned build on its first test run. That is
  about 150 MB per platform. A GitHub Actions job downloads it on every run unless the job caches
  `IMP_CACHE_DIR`.
- Chrome marks the flag "unsafe" because SwiftShader compiles shaders at runtime in the GPU process,
  which is a risk with an untrusted page. The test browser opens the app of the project from
  localhost, in a new profile that imp deletes after the run. imp accepts that risk.
- Software WebGL is slow. A 1080p video frame can block a buffer swap for over 500 ms, and
  `requestAnimationFrame` stops for that time. A test of what is drawn is reliable there. A test of
  timing, such as a frame rate, is not.
- On Ubuntu 23.10 and later, a person adds the AppArmor profile once, and a CI job runs the
  `sysctl` step before the tests. The examples of the docs and the CI of imp have that step.
- A CLI test (`test-webgl`) draws one pixel with WebGL 2 in the test browser, so a Chrome update
  that drops the fallback fails the tests.
