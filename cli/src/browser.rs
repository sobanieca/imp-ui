use crate::cache_dir::imp_cache_directory;
use crate::cdp::Cdp;
use crate::http_client::{get, sha256_hex};
use crate::logger;
use anyhow::{Result, anyhow, bail};
use serde_json::json;
use std::collections::VecDeque;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

pub const CHROME_VERSION: &str = "159.0.8154.112";

struct Build {
    platform: &'static str,
    sha256: &'static str,
    executable: &'static [&'static str],
}

const GLIBC_LOADER: &str = "/lib64/ld-linux-x86-64.so.2";

fn current_build() -> Option<Build> {
    Some(match (std::env::consts::OS, std::env::consts::ARCH) {
        ("linux", "x86_64") if Path::new(GLIBC_LOADER).is_file() => Build {
            platform: "linux64",
            sha256: "6b10f4a9d82f26bff4c2ad4884f3ff955245de7cd8c9ec0745eee485fdd2f4eb",
            executable: &["chrome-linux64", "chrome"],
        },
        ("macos", "aarch64") => Build {
            platform: "mac-arm64",
            sha256: "5e17989f49537c43cc79c976d395f59fdae24d3e5c819922fd7ead662d9ad743",
            executable: &[
                "chrome-mac-arm64",
                "Google Chrome for Testing.app",
                "Contents",
                "MacOS",
                "Google Chrome for Testing",
            ],
        },
        ("macos", "x86_64") => Build {
            platform: "mac-x64",
            sha256: "01d22a50096e9d46979845ec0b71ae54c2bc13334a474575ef7c7bd3f6c3a2dd",
            executable: &[
                "chrome-mac-x64",
                "Google Chrome for Testing.app",
                "Contents",
                "MacOS",
                "Google Chrome for Testing",
            ],
        },
        ("windows", "x86_64") => Build {
            platform: "win64",
            sha256: "15213afbf51b58d415731ad42d53fac7e2151b534c4325c2b14c5899e9ca9f31",
            executable: &["chrome-win64", "chrome.exe"],
        },
        _ => return None,
    })
}

fn system_browsers() -> (&'static [&'static str], &'static [&'static str]) {
    match std::env::consts::OS {
        "linux" | "android" => (
            &[
                "google-chrome",
                "google-chrome-stable",
                "chromium",
                "chromium-browser",
                "chrome",
            ],
            &[],
        ),
        "macos" => (
            &[],
            &[
                "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
                "/Applications/Chromium.app/Contents/MacOS/Chromium",
                "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            ],
        ),
        "windows" => (
            &[],
            &[
                "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
                "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
                "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
            ],
        ),
        _ => (&[], &[]),
    }
}

pub fn browser_cache_directory() -> Result<PathBuf> {
    Ok(imp_cache_directory()?
        .join("browser")
        .join(format!("chrome-{CHROME_VERSION}")))
}

fn find_system_browser() -> Option<PathBuf> {
    let (commands, paths) = system_browsers();
    for path in paths {
        if Path::new(path).is_file() {
            return Some(PathBuf::from(path));
        }
    }
    let path_value = std::env::var_os("PATH")?;
    for directory in std::env::split_paths(&path_value) {
        for command in commands {
            let candidate = directory.join(command);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

fn find_cached_browser() -> Option<PathBuf> {
    let build = current_build()?;
    let mut path = browser_cache_directory().ok()?;
    for part in build.executable {
        path.push(part);
    }
    path.is_file().then_some(path)
}

/// The sandboxed processes of Chrome on Windows run as AppContainers, which may only read the
/// browser folder when "ALL APPLICATION PACKAGES" (S-1-15-2-1) may. An installed Chrome has that
/// right, an unzipped one does not, and then its network service fails and no page loads. imp
/// grants it on each use, because a CI cache restores the files without their rights.
#[cfg(windows)]
fn grant_sandbox_access(directory: &Path) {
    let granted = Command::new("icacls")
        .arg(directory)
        .args(["/grant", "*S-1-15-2-1:(OI)(CI)(RX)", "/Q"])
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .output();
    match granted {
        Ok(output) if output.status.success() => {}
        Ok(output) => logger::warn(&format!(
            "could not let the Chrome sandbox read {} - {}",
            directory.display(),
            String::from_utf8_lossy(&output.stderr).trim()
        )),
        Err(error) => logger::warn(&format!(
            "could not run icacls for {} - {error}",
            directory.display()
        )),
    }
}

#[cfg(not(windows))]
fn grant_sandbox_access(_directory: &Path) {}

fn extract_zip(bytes: &[u8], directory: &Path) -> Result<()> {
    let mut archive = zip::ZipArchive::new(std::io::Cursor::new(bytes))?;
    let mut symlinks = Vec::new();
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index)?;
        if entry.is_dir() {
            continue;
        }
        let Some(name) = entry.enclosed_name() else {
            continue;
        };
        let path = directory.join(name);
        let mode = entry.unix_mode().unwrap_or(0o644);
        let mut data = Vec::new();
        std::io::Read::read_to_end(&mut entry, &mut data)?;
        if mode & 0o170000 == 0o120000 {
            symlinks.push((String::from_utf8_lossy(&data).into_owned(), path));
            continue;
        }
        std::fs::create_dir_all(path.parent().unwrap())?;
        std::fs::write(&path, &data)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let permissions = if mode & 0o777 == 0 {
                0o644
            } else {
                mode & 0o777
            };
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(permissions))?;
        }
    }
    #[cfg(unix)]
    for (target, path) in symlinks {
        std::fs::create_dir_all(path.parent().unwrap())?;
        let _ = std::fs::remove_file(&path);
        std::os::unix::fs::symlink(target, &path)?;
    }
    Ok(())
}

fn download_browser(build: Build) -> Result<PathBuf> {
    let url = format!(
        "https://storage.googleapis.com/chrome-for-testing-public/{CHROME_VERSION}/{}/chrome-{}.zip",
        build.platform, build.platform
    );
    let directory = browser_cache_directory()?;
    let parent = directory.parent().unwrap();
    std::fs::create_dir_all(parent)?;
    // Parallel `imp test` workers are separate processes that can all find the
    // cache empty at once. One downloads under the lock; the rest wait for it
    // and then find the finished browser.
    let lock = std::fs::File::create(parent.join(format!("chrome-{CHROME_VERSION}.lock")))?;
    lock.lock()?;
    if let Some(executable) = find_cached_browser() {
        return Ok(executable);
    }
    logger::info(&format!(
        "downloading Chrome {CHROME_VERSION} for browser tests (one-time, cached in {})...",
        parent.display()
    ));
    let response = get(&url, &[], None)?;
    if !response.ok() {
        bail!("browser download failed: {} {url}", response.status);
    }
    let digest = sha256_hex(&response.body);
    if digest != build.sha256 {
        bail!(
            "browser download checksum mismatch for {url}\n  expected {}\n  received {digest}",
            build.sha256
        );
    }
    // Unpack beside the cache and rename it into place when complete, so
    // find_cached_browser never sees an executable that is still being written.
    let staging = parent.join(format!("chrome-{CHROME_VERSION}.partial"));
    let _ = std::fs::remove_dir_all(&staging);
    extract_zip(&response.body, &staging)?;
    let _ = std::fs::remove_dir_all(&directory);
    std::fs::rename(&staging, &directory)?;
    let executable = find_cached_browser()
        .ok_or_else(|| anyhow!("browser download completed but no executable was found"))?;
    logger::info(&format!("browser ready: {}", executable.display()));
    Ok(executable)
}

pub fn resolve_browser(configured: Option<&str>) -> Result<PathBuf> {
    if let Some(path) = configured {
        if !Path::new(path).is_file() {
            bail!("configured test browser not found: {path}");
        }
        return Ok(PathBuf::from(path));
    }
    if let Some(path) = std::env::var_os("IMP_BROWSER").filter(|value| !value.is_empty()) {
        let path = PathBuf::from(path);
        if !path.is_file() {
            bail!("IMP_BROWSER points to a missing file: {}", path.display());
        }
        return Ok(path);
    }
    if let Some(found) = find_system_browser() {
        return Ok(found);
    }
    let build = current_build().ok_or_else(|| {
        anyhow!(
            "no Chrome or Chromium on this machine, and no Chrome build to download for {}-{} - install one, or set \"test\": {{ \"browser\": \"<path>\" }} in imp.json",
            std::env::consts::OS,
            std::env::consts::ARCH
        )
    })?;
    let executable = match find_cached_browser() {
        Some(found) => found,
        None => download_browser(build)?,
    };
    grant_sandbox_access(&browser_cache_directory()?);
    Ok(executable)
}

const WINDOW_WIDTH: u32 = 800;
const WINDOW_HEIGHT: u32 = 600;

pub struct Chrome {
    child: Child,
    profile: PathBuf,
    endpoint: Arc<(Mutex<Option<String>>, Condvar)>,
    /// The last lines Chrome wrote to stderr, to explain why it stopped.
    stderr_tail: Arc<Mutex<VecDeque<String>>>,
}

const STDERR_TAIL_LINES: usize = 8;

/// Ubuntu 23.10+ lets a program create a user namespace, which the Chrome sandbox needs, only
/// when an AppArmor profile allows it. An installed Google Chrome brings one, the Chrome for
/// Testing build that imp downloads has none.
fn user_namespaces_restricted() -> bool {
    std::fs::read_to_string("/proc/sys/kernel/apparmor_restrict_unprivileged_userns")
        .is_ok_and(|value| value.trim() == "1")
}

const SANDBOX_HINT: &str = "This Linux lets only programs with an AppArmor profile create the user namespaces of the Chrome sandbox (Ubuntu 23.10 and later), and the Chrome that imp downloaded has none. Install Google Chrome, which brings its profile, or give the browser of imp a profile, see https://imp-ui.com/docs/testing#the-browser-on-ubuntu";

fn running_as_root() -> bool {
    #[cfg(unix)]
    {
        std::fs::metadata("/proc/self")
            .map(|meta| std::os::unix::fs::MetadataExt::uid(&meta) == 0)
            .unwrap_or(false)
    }
    #[cfg(not(unix))]
    {
        false
    }
}

impl Chrome {
    pub fn launch(executable: &Path, url: &str) -> Result<Chrome> {
        static LAUNCHES: AtomicUsize = AtomicUsize::new(0);
        let profile = std::env::temp_dir().join(format!(
            "imp-chrome-{}-{}-{}",
            std::process::id(),
            crate::time::now_millis(),
            LAUNCHES.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&profile)?;
        let mut command = Command::new(executable);
        command.args([
            "--headless=new",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-background-networking",
            "--disable-background-timer-throttling",
            "--disable-backgrounding-occluded-windows",
            "--disable-renderer-backgrounding",
            "--disable-component-update",
            "--disable-default-apps",
            "--disable-extensions",
            "--disable-sync",
            "--disable-dev-shm-usage",
            "--disable-features=Translate,MediaRouter,OptimizationHints,AutofillServerCommunication,CertificateTransparencyComponentUpdater",
            "--disable-client-side-phishing-detection",
            "--disable-domain-reliability",
            "--disable-breakpad",
            "--no-pings",
            "--no-service-autorun",
            "--metrics-recording-only",
            "--password-store=basic",
            "--use-mock-keychain",
            "--mute-audio",
            "--hide-scrollbars",
            "--enable-unsafe-swiftshader",
            "--remote-debugging-port=0",
            "--remote-allow-origins=*",
        ]);
        command.arg(format!("--window-size={WINDOW_WIDTH},{WINDOW_HEIGHT}"));
        if running_as_root() {
            command.arg("--no-sandbox");
        }
        command.arg(format!("--user-data-dir={}", profile.display()));
        command.arg(url);
        command
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());
        let mut child = command.spawn().map_err(|error| {
            anyhow!(
                "could not start the browser {} - {error}",
                executable.display()
            )
        })?;
        let endpoint = Arc::new((Mutex::new(None), Condvar::new()));
        let stderr_tail = Arc::new(Mutex::new(VecDeque::new()));
        let stderr = child.stderr.take().unwrap();
        let shared = endpoint.clone();
        let tail = stderr_tail.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                if let Some(index) = line.find("ws://") {
                    let (lock, ready) = &*shared;
                    *lock.lock().unwrap() = Some(line[index..].trim().to_string());
                    ready.notify_all();
                } else if !line.trim().is_empty() {
                    let mut tail = tail.lock().unwrap();
                    if tail.len() == STDERR_TAIL_LINES {
                        tail.pop_front();
                    }
                    tail.push_back(line);
                }
            }
        });
        Ok(Chrome {
            child,
            profile,
            endpoint,
            stderr_tail,
        })
    }

    pub fn endpoint(&self, timeout: Duration) -> Option<String> {
        let (lock, ready) = &*self.endpoint;
        let guard = lock.lock().unwrap();
        let (guard, _) = ready
            .wait_timeout_while(guard, timeout, |value| value.is_none())
            .unwrap();
        guard.clone()
    }

    pub fn shared_endpoint(&self) -> Arc<(Mutex<Option<String>>, Condvar)> {
        self.endpoint.clone()
    }

    pub fn exited(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(Some(_)))
    }

    /// `what` went wrong, with what Chrome said last and, when the sandbox could not start, how
    /// to let it.
    pub fn failure_report(&self, what: &str) -> String {
        let tail = self.stderr_tail.lock().unwrap();
        let mut report = what.to_string();
        if !tail.is_empty() {
            report.push_str(" - the browser said:");
            for line in tail.iter() {
                report.push_str("\n  ");
                report.push_str(line);
            }
        }
        let sandbox = tail
            .iter()
            .any(|line| line.to_lowercase().contains("sandbox"));
        if sandbox && !running_as_root() && user_namespaces_restricted() {
            report.push('\n');
            report.push_str(SANDBOX_HINT);
        }
        report
    }
}

impl Drop for Chrome {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        for _ in 0..20 {
            if std::fs::remove_dir_all(&self.profile).is_ok() || !self.profile.exists() {
                break;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
    }
}

pub trait RunnerPage {
    fn failure(&mut self) -> Option<String>;
    /// `what` went wrong, with what the browser said last.
    fn explain(&self, what: &str) -> String;
}

const BROWSER_EXITED: &str = "the browser exited before the tests finished";
const PAGE_CRASHED: &str = "the page crashed before the tests finished";
const DEVTOOLS_TIMEOUT: Duration = Duration::from_secs(30);

impl RunnerPage for Chrome {
    fn failure(&mut self) -> Option<String> {
        self.exited().then(|| self.failure_report(BROWSER_EXITED))
    }

    fn explain(&self, what: &str) -> String {
        self.failure_report(what)
    }
}

pub struct UnitBrowser {
    chrome: Mutex<Chrome>,
    cdp: Cdp,
}

pub struct IsolatedPage<'a> {
    browser: &'a UnitBrowser,
    context: String,
    target: String,
}

fn text_field(value: &serde_json::Value, key: &str) -> Result<String> {
    value
        .get(key)
        .and_then(serde_json::Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| anyhow!("the browser answered without {key}"))
}

impl UnitBrowser {
    pub fn launch(executable: &Path) -> Result<UnitBrowser> {
        let chrome = Chrome::launch(executable, "about:blank")?;
        let endpoint = chrome.endpoint(DEVTOOLS_TIMEOUT).ok_or_else(|| {
            anyhow!(chrome.failure_report("the browser did not open its DevTools port"))
        })?;
        Ok(UnitBrowser {
            cdp: Cdp::connect(&endpoint)?,
            chrome: Mutex::new(chrome),
        })
    }

    pub fn alive(&self) -> bool {
        !self.chrome.lock().unwrap().exited()
    }

    pub fn open(&self, url: &str) -> Result<IsolatedPage<'_>> {
        let created = self
            .cdp
            .call(None, "Target.createBrowserContext", json!({}))?;
        let mut page = IsolatedPage {
            browser: self,
            context: text_field(&created, "browserContextId")?,
            target: String::new(),
        };
        let created = self.cdp.call(
            None,
            "Target.createTarget",
            json!({
                "url": "about:blank",
                "browserContextId": page.context,
                "newWindow": true,
                "width": WINDOW_WIDTH,
                "height": WINDOW_HEIGHT,
            }),
        )?;
        page.target = text_field(&created, "targetId")?;
        let attached = self.cdp.call(
            None,
            "Target.attachToTarget",
            json!({ "targetId": page.target, "flatten": true }),
        )?;
        let session = text_field(&attached, "sessionId")?;
        self.cdp.call(
            Some(&session),
            "Emulation.setFocusEmulationEnabled",
            json!({ "enabled": true }),
        )?;
        self.cdp.call(
            Some(&session),
            "Emulation.setEmulatedMedia",
            json!({ "features": [{ "name": "prefers-reduced-motion", "value": "no-preference" }] }),
        )?;
        self.cdp.call(
            Some(&session),
            "Runtime.evaluate",
            json!({ "expression": format!("location.replace({})", json!(url)) }),
        )?;
        Ok(page)
    }
}

impl RunnerPage for IsolatedPage<'_> {
    fn failure(&mut self) -> Option<String> {
        if !self.browser.alive() {
            let chrome = self.browser.chrome.lock().unwrap();
            return Some(chrome.failure_report(BROWSER_EXITED));
        }
        self.browser
            .cdp
            .crashed(&self.target)
            .then(|| PAGE_CRASHED.to_string())
    }

    fn explain(&self, what: &str) -> String {
        self.browser.chrome.lock().unwrap().failure_report(what)
    }
}

impl Drop for IsolatedPage<'_> {
    fn drop(&mut self) {
        let _ = self.browser.cdp.call(
            None,
            "Target.disposeBrowserContext",
            json!({ "browserContextId": self.context }),
        );
    }
}
