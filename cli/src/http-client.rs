use anyhow::{Result, bail};
use std::time::Duration;

pub struct Fetched {
    pub status: u16,
    pub body: Vec<u8>,
    pub retry_after: Option<String>,
}

impl Fetched {
    pub fn ok(&self) -> bool {
        (200..300).contains(&self.status)
    }

    pub fn text(&self) -> String {
        String::from_utf8_lossy(&self.body).into_owned()
    }

    pub fn json(&self) -> Result<serde_json::Value> {
        Ok(serde_json::from_slice(&self.body)?)
    }
}

pub enum Limit {
    EachWait(Duration),
    Total(Duration),
}

const ATTEMPTS: u32 = 4;
const FIRST_BACKOFF_MS: u64 = 1000;
const LONGEST_BACKOFF_MS: u64 = 60000;
pub const DOWNLOAD_LIMIT: Limit = Limit::EachWait(Duration::from_secs(30));
const LARGEST_BODY: u64 = 2 * 1024 * 1024 * 1024;

fn agent(limit: &Limit) -> ureq::Agent {
    let config = ureq::Agent::config_builder()
        .http_status_as_error(false)
        .user_agent(format!("imp/{}", crate::version::VERSION))
        .tls_config(
            ureq::tls::TlsConfig::builder()
                .provider(ureq::tls::TlsProvider::Rustls)
                .root_certs(ureq::tls::RootCerts::PlatformVerifier)
                .build(),
        );
    match limit {
        Limit::Total(total) => config.timeout_global(Some(*total)),
        Limit::EachWait(wait) => config
            .timeout_resolve(Some(*wait))
            .timeout_connect(Some(*wait))
            .timeout_per_read(Some(*wait))
            .timeout_per_write(Some(*wait)),
    }
    .build()
    .into()
}

fn read_response(mut response: ureq::http::Response<ureq::Body>) -> Result<Fetched, ureq::Error> {
    let retry_after = response
        .headers()
        .get("retry-after")
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);
    Ok(Fetched {
        status: response.status().as_u16(),
        body: response
            .body_mut()
            .with_config()
            .limit(LARGEST_BODY)
            .read_to_vec()?,
        retry_after,
    })
}

pub fn get_once(
    url: &str,
    headers: &[(&str, &str)],
    limit: &Limit,
) -> Result<Fetched, ureq::Error> {
    let mut request = agent(limit).get(url);
    for (name, value) in headers {
        request = request.header(*name, *value);
    }
    read_response(request.call()?)
}

pub fn post_json_once(url: &str, body: &serde_json::Value) -> Result<Fetched, ureq::Error> {
    read_response(
        agent(&DOWNLOAD_LIMIT)
            .post(url)
            .header("content-type", "application/json")
            .send(body.to_string())?,
    )
}

pub fn get(url: &str, headers: &[(&str, &str)]) -> Result<Fetched> {
    with_retry(url, || get_once(url, headers, &DOWNLOAD_LIMIT), sleep)
}

pub fn sleep(ms: u64) {
    std::thread::sleep(Duration::from_millis(ms));
}

fn is_dropped_connection(error: &ureq::Error) -> bool {
    use std::io::ErrorKind;
    match error {
        ureq::Error::Timeout(_) => true,
        ureq::Error::Io(cause) | ureq::Error::Decompress(_, cause) => {
            matches!(
                cause.kind(),
                ErrorKind::ConnectionReset
                    | ErrorKind::ConnectionAborted
                    | ErrorKind::BrokenPipe
                    | ErrorKind::UnexpectedEof
                    | ErrorKind::TimedOut
            ) || cause
                .get_ref()
                .and_then(|inner| inner.downcast_ref::<ureq::Error>())
                .is_some_and(is_dropped_connection)
        }
        _ => false,
    }
}

fn is_busy(status: u16) -> bool {
    status == 429 || status >= 500
}

pub fn retry_delay(retry_after: Option<&str>, attempt: u32, now_millis: u128) -> u64 {
    let header = retry_after.map(str::trim).unwrap_or("");
    let requested: Option<i128> =
        if !header.is_empty() && header.bytes().all(|byte| byte.is_ascii_digit()) {
            header.parse::<i128>().ok().map(|seconds| seconds * 1000)
        } else {
            crate::time::parse_http_date(header).map(|at| at as i128 - now_millis as i128)
        };
    let delay = requested.unwrap_or((FIRST_BACKOFF_MS * 2u64.pow(attempt)) as i128);
    delay.clamp(0, LONGEST_BACKOFF_MS as i128) as u64
}

pub fn with_retry(
    url: &str,
    send: impl Fn() -> Result<Fetched, ureq::Error>,
    sleep: impl Fn(u64),
) -> Result<Fetched> {
    let mut attempt = 1;
    loop {
        let (problem, retry_after) = match send() {
            Ok(answer) if !is_busy(answer.status) => return Ok(answer),
            Ok(answer) => (format!("responded {}", answer.status), answer.retry_after),
            Err(error) if is_dropped_connection(&error) => (format!("failed: {error}"), None),
            Err(error) => bail!("{url} failed: {error}"),
        };
        if attempt == ATTEMPTS {
            bail!("{url} {problem} - imp tried {ATTEMPTS} times");
        }
        sleep(retry_delay(
            retry_after.as_deref(),
            attempt - 1,
            crate::time::now_millis(),
        ));
        attempt += 1;
    }
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    use sha2::Digest;
    hex(&sha2::Sha256::digest(bytes))
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}
