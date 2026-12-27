mod support;

use imp::http_client::{Fetched, Limit, get_once, with_retry};
use std::cell::RefCell;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};
use support::check;

const BODY: &[u8] = b"0123456789";
const SHORT_WAIT: Duration = Duration::from_millis(300);
const LONG_WAIT: Duration = Duration::from_secs(10);

struct Server {
    url: String,
    requests: Arc<AtomicUsize>,
}

fn serve(answer: fn(usize, TcpStream)) -> Server {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/package", listener.local_addr().unwrap());
    let requests = Arc::new(AtomicUsize::new(0));
    let counter = requests.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let request = counter.fetch_add(1, Ordering::SeqCst) + 1;
            std::thread::spawn(move || answer(request, stream));
        }
    });
    Server { url, requests }
}

fn read_request(stream: &mut TcpStream) {
    let mut head = Vec::new();
    let mut byte = [0];
    while !head.ends_with(b"\r\n\r\n") && stream.read(&mut byte).unwrap_or(0) == 1 {
        head.push(byte[0]);
    }
}

fn write_head(stream: &mut TcpStream, status: &str, headers: &str, length: usize) {
    let head = format!("HTTP/1.1 {status}\r\n{headers}content-length: {length}\r\n\r\n");
    let _ = stream.write_all(head.as_bytes());
}

fn answer_with(mut stream: TcpStream, status: &str, headers: &str) {
    read_request(&mut stream);
    write_head(&mut stream, status, headers, BODY.len());
    let _ = stream.write_all(BODY);
}

fn hang(stream: TcpStream) {
    std::thread::sleep(Duration::from_secs(5));
    drop(stream);
}

fn download(server: &Server, wait: Duration) -> (anyhow::Result<Fetched>, Vec<u64>) {
    let waits = RefCell::new(Vec::new());
    let result = with_retry(
        &server.url,
        || get_once(&server.url, &[], &Limit::EachWait(wait)),
        |ms| waits.borrow_mut().push(ms),
    );
    (result, waits.into_inner())
}

fn check_success(server: &Server, wait: Duration, requests: usize, expected_waits: &[u64]) {
    let (result, waits) = download(server, wait);
    let fetched = result.unwrap();
    check(
        fetched.status == 200 && fetched.body == BODY,
        format!("unexpected answer: {} {:?}", fetched.status, fetched.text()),
    );
    let sent = server.requests.load(Ordering::SeqCst);
    check(sent == requests, format!("{sent} requests, not {requests}"));
    check(
        waits == expected_waits,
        format!("unexpected waits: {waits:?}"),
    );
}

fn check_failure(server: &Server, wait: Duration, cause: &str) {
    let (result, waits) = download(server, wait);
    let error = result.err().map(|error| error.to_string());
    let sent = server.requests.load(Ordering::SeqCst);
    check(sent == 4, format!("{sent} requests, not 4"));
    check(
        waits == [1000, 2000, 4000],
        format!("unexpected waits: {waits:?}"),
    );
    check(
        error.as_ref().is_some_and(|error| {
            error.starts_with(&server.url)
                && error.contains(cause)
                && error.ends_with("imp tried 4 times")
        }),
        format!("unexpected error: {error:?}"),
    );
}

#[test]
fn a_download_recovers_from_a_connection_that_drops_before_the_answer() {
    let server = serve(|request, mut stream| {
        if request == 1 {
            read_request(&mut stream);
        } else {
            answer_with(stream, "200 OK", "");
        }
    });
    check_success(&server, LONG_WAIT, 2, &[1000]);
}

#[test]
fn a_download_recovers_from_a_connection_that_drops_in_the_body() {
    let server = serve(|request, mut stream| {
        if request == 1 {
            read_request(&mut stream);
            write_head(&mut stream, "200 OK", "", BODY.len());
            let _ = stream.write_all(&BODY[..4]);
        } else {
            answer_with(stream, "200 OK", "");
        }
    });
    check_success(&server, LONG_WAIT, 2, &[1000]);
}

#[test]
fn a_download_recovers_from_a_compressed_body_that_drops_or_hangs() {
    let server = serve(|request, mut stream| {
        if request > 2 {
            return answer_with(stream, "200 OK", "");
        }
        read_request(&mut stream);
        write_head(&mut stream, "200 OK", "content-encoding: gzip\r\n", 100);
        let _ = stream.write_all(&[0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 3]);
        if request == 2 {
            hang(stream);
        }
    });
    check_success(&server, Duration::from_secs(1), 3, &[1000, 2000]);
}

#[test]
fn a_download_fails_after_the_last_dropped_connection() {
    let server = serve(|_, mut stream| read_request(&mut stream));
    check_failure(&server, LONG_WAIT, "failed: ");
}

#[test]
fn a_download_stops_waiting_for_a_server_that_never_answers() {
    let server = serve(|_, stream| hang(stream));
    check_failure(&server, SHORT_WAIT, "timeout");
}

#[test]
fn a_download_stops_waiting_for_a_body_that_never_ends() {
    let server = serve(|_, mut stream| {
        read_request(&mut stream);
        write_head(&mut stream, "200 OK", "", BODY.len());
        let _ = stream.write_all(&BODY[..4]);
        hang(stream);
    });
    check_failure(&server, SHORT_WAIT, "timeout");
}

#[test]
fn a_slow_body_can_take_longer_than_the_limit_of_one_wait() {
    let server = serve(|_, mut stream| {
        read_request(&mut stream);
        write_head(&mut stream, "200 OK", "", BODY.len());
        for byte in BODY {
            std::thread::sleep(Duration::from_millis(200));
            let _ = stream.write_all(&[*byte]);
        }
    });
    let wait = Duration::from_secs(1);
    let started = Instant::now();
    check_success(&server, wait, 1, &[]);
    check(
        started.elapsed() > wait,
        "the body took longer than one wait",
    );
}

#[test]
fn a_download_tries_a_busy_server_again_and_follows_retry_after() {
    let server = serve(|request, stream| match request {
        1 => answer_with(stream, "429 Too Many Requests", "retry-after: 7\r\n"),
        2 => answer_with(stream, "503 Service Unavailable", ""),
        _ => answer_with(stream, "200 OK", ""),
    });
    check_success(&server, LONG_WAIT, 3, &[7000, 2000]);

    let busy = serve(|_, stream| answer_with(stream, "503 Service Unavailable", ""));
    check_failure(&busy, LONG_WAIT, "responded 503");
}

#[test]
fn a_missing_file_gets_one_request() {
    let server = serve(|_, stream| answer_with(stream, "404 Not Found", ""));
    let (result, waits) = download(&server, LONG_WAIT);
    check(result.unwrap().status == 404, "the answer is the 404");
    let sent = server.requests.load(Ordering::SeqCst);
    check(
        sent == 1 && waits.is_empty(),
        format!("{sent} requests, waits {waits:?}"),
    );
}
