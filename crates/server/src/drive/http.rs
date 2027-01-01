//! What the WebDAV and S3 clients share: the HTTP client, and what a failed request means.

use std::io::ErrorKind;
use std::sync::{PoisonError, RwLock};
use std::time::Duration;

use nexttodo_core::tr;
use quick_xml::Reader;
use quick_xml::events::{BytesRef, Event};
use ureq::Timeout;
use ureq::http::{Request, Response};
use ureq::unversioned::resolver::DefaultResolver;
use ureq::unversioned::transport::{ConnectionDetails, Connector, DefaultConnector};

use super::remote::Failed;

/// The largest file read from a drive: a snapshot of a large database, gzipped.
const MAX_READ: u64 = 512 * 1024 * 1024;

/// How long a drive may take to answer a request, in seconds.
const ANSWER: u64 = 60;
/// How long it may the first time, for one that may be sent again: it may have gone out on a connection that is no
/// more, unknown here, the computer having slept or changed networks since.
const QUICK: Duration = if cfg!(test) { Duration::from_millis(300) } else { Duration::from_secs(10) };
/// A file up to this size is through in no time: with no answer soon, it is not still on its way.
pub(crate) const SMALL: usize = 64 * 1024;
/// How long a connection is kept for the next request, where the drive does too: longer than from one look at the drive to
/// the next (docs/local/drive.md#用量).
const KEPT: Duration = Duration::from_secs(75);

/// A connection that broke off: the network, a proxy, or a gateway before the drive.
const CUT: [ErrorKind; 4] = [ErrorKind::ConnectionReset, ErrorKind::ConnectionAborted, ErrorKind::BrokenPipe, ErrorKind::UnexpectedEof];

/// The HTTP client of a drive, with the connections it keeps.
pub(crate) struct Client {
    agent: RwLock<ureq::Agent>,
    make: fn() -> ureq::Agent,
}

impl Client {
    pub(crate) fn new() -> Client {
        Client::of(agent)
    }

    pub(super) fn of(make: fn() -> ureq::Agent) -> Client {
        Client { agent: RwLock::new(make()), make }
    }

    fn agent(&self) -> ureq::Agent {
        self.agent.read().unwrap_or_else(PoisonError::into_inner).clone()
    }

    /// Sends `req`, once.
    pub(crate) fn send(&self, req: Request<impl ureq::AsSendBody>) -> Result<Response<ureq::Body>, Failed> {
        self.agent().run(req).map_err(transport)
    }

    /// Sends the request `make` makes, and once more on a new connection when the one it went out on broke off or
    /// brings no answer soon: only for what comes to the same done twice.
    pub(crate) fn ask<B: ureq::AsSendBody>(&self, make: impl Fn() -> Result<Request<B>, Failed>) -> Result<Response<ureq::Body>, Failed> {
        let agent = self.agent();
        match agent.run(agent.configure_request(make()?).timeout_recv_response(Some(QUICK)).build()) {
            Err(e) if gone(&e) => {
                tracing::debug!("asking the drive again on a new connection: {e}");
                self.renew();
                self.send(make()?)
            }
            answered => answered.map_err(transport),
        }
    }

    /// Sends `req`, a small one, once: with no answer soon, whether it was done is to be found out.
    pub(crate) fn once(&self, req: Request<impl ureq::AsSendBody>) -> Result<Response<ureq::Body>, Failed> {
        let agent = self.agent();
        agent.run(agent.configure_request(req).timeout_recv_response(Some(QUICK)).build()).map_err(|e| {
            if gone(&e) {
                self.renew();
            }
            match e {
                ureq::Error::Timeout(Timeout::RecvResponse) => silent(QUICK.as_secs()),
                e => transport(e),
            }
        })
    }

    /// Lets go of the connections kept.
    pub(crate) fn renew(&self) {
        *self.agent.write().unwrap_or_else(PoisonError::into_inner) = (self.make)();
    }
}

/// Whether the connection a request went out on broke off, or may have.
fn gone(e: &ureq::Error) -> bool {
    match e {
        ureq::Error::Timeout(Timeout::RecvResponse) => true,
        ureq::Error::Io(io) => CUT.contains(&io.kind()),
        _ => false,
    }
}

fn silent(seconds: u64) -> Failed {
    Failed::Unknown(tr!("网盘 {{seconds}} 秒没有回应", seconds = seconds))
}

fn agent() -> ureq::Agent {
    let config = ureq::Agent::config_builder()
        .tls_config(crate::tls::ureq())
        .middleware(crate::proxy::by_system)
        .http_status_as_error(false)
        // WebDAV's MOVE, MKCOL and PROPFIND.
        .allow_non_standard_methods(true)
        // Every request goes to the drive the user gave, and nowhere it sends it on to.
        .max_redirects(0)
        // The commits read at once, each on a connection of its own.
        .max_idle_connections_per_host(super::AHEAD)
        .max_idle_age(KEPT)
        .timeout_connect(Some(Duration::from_secs(15)))
        .timeout_recv_response(Some(Duration::from_secs(ANSWER)))
        .timeout_global(Some(Duration::from_secs(600)))
        .build();
    ureq::Agent::with_parts(config, Reach::default(), DefaultResolver::default())
}

/// Connects as ureq does, and tells of a drive it never reached: ureq gives the socket's own error, as it does for a
/// connection that broke off with the request sent.
#[derive(Debug, Default)]
pub(super) struct Reach(DefaultConnector);

impl Connector for Reach {
    type Out = <DefaultConnector as Connector>::Out;

    fn connect(&self, details: &ConnectionDetails, chained: Option<()>) -> Result<Option<Self::Out>, ureq::Error> {
        self.0.connect(details, chained).map_err(|e| match &e {
            ureq::Error::Io(io) if !CUT.contains(&io.kind()) && !crate::tls::certificate(&e) => {
                tracing::warn!("connecting to the drive: {io}");
                ureq::Error::ConnectionFailed
            }
            _ => e,
        })
    }
}

/// A request that got no answer. Only one that never reached the drive is known not to have done
/// anything.
pub(crate) fn transport(e: ureq::Error) -> Failed {
    tracing::warn!("drive request failed: {e}");
    match e {
        ureq::Error::HostNotFound => Failed::Unsent(tr!("无法解析网盘的地址，请检查地址")),
        ureq::Error::ConnectionFailed | ureq::Error::ConnectProxyFailed(_) | ureq::Error::Timeout(Timeout::Resolve | Timeout::Connect) => {
            Failed::Unsent(tr!("无法连接网盘"))
        }
        e if crate::tls::certificate(&e) => Failed::Unsent(tr!("网盘的 HTTPS 证书无效，请检查地址")),
        ureq::Error::BadUri(_) | ureq::Error::Http(_) | ureq::Error::RequireHttpsOnly(_) => Failed::Unsent(tr!("网盘的地址无效")),
        // Sent, and so maybe done, from here on.
        ureq::Error::Timeout(Timeout::RecvResponse) => silent(ANSWER),
        ureq::Error::Timeout(_) => Failed::Unknown(tr!("和网盘传输超时")),
        ureq::Error::Io(e) if CUT.contains(&e.kind()) => {
            Failed::Unknown(tr!("和网盘的连接断了，请检查网络和代理；网盘前面有网关或内网穿透的，看看它的日志"))
        }
        _ => Failed::Unknown(tr!("网盘无响应")),
    }
}

/// What a drive answered in place of what it should have: the status, and the code its body gives for it, if any.
pub(crate) struct Refusal {
    pub(crate) status: u16,
    pub(crate) code: Option<String>,
}

impl Refusal {
    pub(crate) fn of(res: Response<ureq::Body>) -> Refusal {
        let status = res.status().as_u16();
        // The status says enough where the body can't be read.
        let code = res.into_body().with_config().limit(64 * 1024).read_to_vec().ok().and_then(|xml| code(&xml));
        // The code alone: the rest of the body may name the user's folders.
        tracing::warn!(status, code, "the drive turned a request down");
        Refusal { status, code }
    }
}

/// The code of an error told in XML: `TrafficRateExhausted` of Jianguoyun's `<s:exception>`, `SlowDown` of S3's `<Code>`.
/// Of ASCII letters alone, as they all are, it is safe to log.
fn code(xml: &[u8]) -> Option<String> {
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut inside = false;
    loop {
        match reader.read_event_into(&mut buf).ok()? {
            Event::Start(e) => inside = matches!(e.local_name().into_inner(), "exception" | "Code"),
            Event::Text(t) if inside => {
                let code = t.xml10_content();
                let code = code.trim();
                return (code.len() <= 64 && code.bytes().all(|b| b.is_ascii_alphabetic())).then(|| code.to_owned());
            }
            Event::Eof => return None,
            _ => {}
        }
        buf.clear();
    }
}

/// A request the drive turned down with `r`: refused, so not done, or failed on the drive's side, and maybe done.
pub(crate) fn refused(r: Refusal) -> Failed {
    let Refusal { status, code } = r;
    match code.as_deref() {
        // Jianguoyun's, with a 403 and a 503.
        Some("TrafficRateExhausted") => {
            return Failed::Unsent(tr!("坚果云本周期的流量已用完，下个周期恢复；如需立即恢复，请升级坚果云套餐或改用其他网盘"));
        }
        Some("BlockedTemporarily") => return Failed::Limited(tr!("请求过于频繁，坚果云暂时限制了访问，稍后将自动重试")),
        _ => {}
    }
    match status {
        // Jianguoyun's answer to a user name or password with Chinese in it; to any other wrong one, 401.
        400 => Failed::Unsent(tr!(
            "网盘拒绝了请求（HTTP 400），请检查地址、用户名和密码；坚果云的用户名为登录账号，而非昵称，密码须填写应用密码"
        )),
        401 => Failed::Unsent(tr!("网盘身份验证失败（HTTP 401），请检查用户名和密码；坚果云须填写应用密码，而非登录密码")),
        // S3 says so of a wrong key too, and Qiniu of most files from an account not yet verified.
        403 => Failed::Unsent(tr!(
            "网盘拒绝访问（HTTP 403），请检查密钥和账号对该文件夹的权限；也可能是网盘的流量或请求次数超出限额，或账号尚未实名认证"
        )),
        429 => Failed::Limited(tr!("网盘暂时限制了请求")),
        // Of requests coming too often, and from a proxy or tunnel whose other end is down.
        503 => Failed::Limited(tr!("网盘暂时不可用（HTTP 503）：可能是请求过于频繁，也可能是网盘或中间的代理、内网穿透出现问题")),
        // A gateway's: what is behind it may have done the request.
        502 | 504 => Failed::Unknown(tr!("网盘或中间的代理、内网穿透暂时出错（HTTP {{status}}）", status = status)),
        500.. => Failed::Unknown(tr!("网盘出错（HTTP {{status}}）", status = status)),
        _ => Failed::Unsent(tr!("网盘拒绝了请求（HTTP {{status}}）", status = status)),
    }
}

/// Folder `dir` as a path, ending in `/`; the drive's folder itself when empty.
pub(crate) fn folder(dir: &str) -> String {
    if dir.is_empty() { String::new() } else { format!("{dir}/") }
}

/// The whole body of `res`.
pub(crate) fn body(res: Response<ureq::Body>) -> Result<Vec<u8>, Failed> {
    res.into_body().with_config().limit(MAX_READ).read_to_vec().map_err(transport)
}

/// What a reference in XML text stands for: `&amp;` and the like, or a character by number. The text
/// around it comes apart from it, and is put together with it.
pub(crate) fn referred(r: &BytesRef) -> Result<String, Failed> {
    let unreadable = || Failed::Unknown(tr!("网盘的回复无法读取：XML 中有无法识别的引用"));
    if let Some(c) = r.resolve_char_ref().map_err(|_| unreadable())? {
        return Ok(c.to_string());
    }
    quick_xml::escape::resolve_predefined_entity(r).map(str::to_owned).ok_or_else(unreadable)
}

/// `s` as a part of a path or a query's value: all but the unreserved characters percent-encoded.
pub(crate) fn encode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => char::from(b).to_string(),
            b => format!("%{b:02X}"),
        })
        .collect()
}

/// An agent straight to a server on this computer, whatever proxy the environment names.
#[cfg(test)]
pub(super) fn direct() -> ureq::Agent {
    ureq::Agent::config_builder().proxy(None).http_status_as_error(false).allow_non_standard_methods(true).max_idle_age(KEPT).build().into()
}

#[cfg(test)]
mod tests {
    use std::io::{BufRead, BufReader, Write};
    use std::net::{TcpListener, TcpStream};
    use std::sync::mpsc;

    use super::*;

    /// A server answering the first request of its first connection, and all of the others; what it does with the second of
    /// the first, `then` says. The requests heard, by connection.
    fn server(then: fn(TcpStream)) -> (String, mpsc::Receiver<usize>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/a", listener.local_addr().unwrap());
        let (heard, requests) = mpsc::channel();
        std::thread::spawn(move || {
            for (n, stream) in listener.incoming().map(Result::unwrap).enumerate() {
                let heard = heard.clone();
                std::thread::spawn(move || {
                    let (mut lines, mut out) = (BufReader::new(stream.try_clone().unwrap()).lines(), stream);
                    for request in 0.. {
                        // Its head; none has a body.
                        if lines.by_ref().map_while(Result::ok).take_while(|l| !l.is_empty()).count() == 0 {
                            return;
                        }
                        let _ = heard.send(n);
                        if (n, request) == (0, 1) {
                            return then(out);
                        }
                        write!(out, "HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok").unwrap();
                    }
                });
            }
        });
        (url, requests)
    }

    fn get(url: &str) -> Result<Request<()>, Failed> {
        Ok(Request::get(url).body(()).unwrap())
    }

    fn silent_for_long(out: TcpStream) {
        std::thread::sleep(Duration::from_secs(5));
        drop(out);
    }

    #[test]
    fn what_may_be_asked_twice_is_asked_again_on_a_new_connection_when_the_one_kept_is_gone() {
        for then in [silent_for_long as fn(TcpStream), drop] {
            let (url, requests) = server(then);
            let client = Client::of(direct);
            for _ in 0..3 {
                let answer = client.ask(|| get(&url)).unwrap();
                assert_eq!(body(answer).unwrap(), b"ok");
            }
            assert_eq!(requests.try_iter().collect::<Vec<_>>(), [0, 0, 1, 1], "one connection at a time, kept in between");
        }
    }

    #[test]
    fn what_is_to_be_done_once_is_sent_once_and_not_waited_for_long() {
        let (url, requests) = server(silent_for_long);
        let client = Client::of(direct);
        body(client.once(get(&url).unwrap()).unwrap()).unwrap();
        assert!(matches!(client.once(get(&url).unwrap()), Err(Failed::Unknown(_))));
        assert_eq!(requests.try_iter().collect::<Vec<_>>(), [0, 0]);
        // What comes after goes on a new connection.
        body(client.once(get(&url).unwrap()).unwrap()).unwrap();
        assert_eq!(requests.try_iter().collect::<Vec<_>>(), [1]);
    }

    #[test]
    fn a_drive_saying_why_it_turns_a_request_down_is_heard() {
        let told = |status: u16, body: &str| {
            let res = Response::builder().status(status).body(ureq::Body::builder().data(body.to_owned())).unwrap();
            refused(Refusal::of(res))
        };
        let jianguoyun = |exception: &str| {
            format!(
                r#"<?xml version="1.0" encoding="utf-8" standalone="no"?><d:error xmlns:d="DAV:" xmlns:s="http://ns.jianguoyun.com"><s:exception>{exception}</s:exception><s:message>/dav/同步 …</s:message></d:error>"#
            )
        };
        let spent = told(403, &jianguoyun("TrafficRateExhausted"));
        assert!(matches!(&spent, Failed::Unsent(m) if m.contains("流量已用完")), "{spent:?}");
        // Asked less from then on.
        assert!(matches!(told(503, &jianguoyun("BlockedTemporarily")), Failed::Limited(_)));
        for body in [jianguoyun("SomethingElse"), "<html>403</html>".into(), String::new()] {
            assert!(matches!(told(403, &body), Failed::Unsent(m) if m.contains("HTTP 403")));
        }
    }

    #[test]
    fn a_drive_never_reached_is_known_to_have_done_nothing() {
        let closed = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
        let agent = ureq::Agent::with_parts(direct().config().clone(), Reach::default(), DefaultResolver::default());
        let failed = transport(agent.get(format!("http://{closed}/")).call().unwrap_err());
        assert!(matches!(failed, Failed::Unsent(_)), "{failed:?}");
    }
}
