//! A WebDAV drive, such as Jianguoyun's (docs/local/drive.md#只在不存在时写入). Some servers, Jianguoyun's
//! among them, overwrite whatever a PUT's conditions say, so a file is written where none is by
//! uploading it to `tmp/` and moving it in place with `Overwrite: F`.

use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{PoisonError, RwLock};
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use nexttodo_core::tr;
use quick_xml::Reader;
use quick_xml::events::Event;
use ureq::http::Request;
use uuid::Uuid;

use super::http::{self, Answer, Client, Refusal, encode};
use super::remote::{Created, Failed, Remote};

/// The waits before a request refused goes again, alone, and the password is taken to be wrong: the first for any drive, all of them for
/// one known to refuse what comes at once, where another device's requests may be under way for a while.
const AGAIN: [Duration; 4] = [Duration::ZERO, Duration::from_millis(300), Duration::from_secs(1), Duration::from_secs(3)];

fn refused(res: Answer) -> Failed {
    http::refused(Refusal::of(res))
}

pub(crate) struct WebDav {
    client: Client,
    /// The folder's address, ending in `/`.
    root: String,
    /// None for a drive anyone may use, with no user nor password given.
    authorization: Option<String>,
    turns: Turns,
}

/// Which requests may be under way at once (`WebDav::in_turn`).
#[derive(Default)]
struct Turns {
    /// Held by each request until its answer is read: with others, or alone.
    turn: RwLock<()>,
    /// How many go alone, or wait to.
    in_line: AtomicUsize,
    /// The drive took a request alone that it had refused with others under way: each goes alone from then on.
    singly: AtomicBool,
    /// It refused the last one sent again alone, and took none since: the password is wrong. It is not tried twice each time then, as
    /// some shut out who fails too often, such as Synology's.
    wrong: AtomicBool,
}

impl WebDav {
    /// The folder `folder`, its parts separated by `/`, on the server at `url`.
    pub(crate) fn new(url: &str, user: &str, password: &str, folder: &str) -> WebDav {
        let mut root = url.trim_end_matches('/').to_owned();
        for part in folder.split('/').filter(|p| !p.is_empty()) {
            root.push('/');
            root.push_str(&encode(part));
        }
        root.push('/');
        let authorization =
            (!user.is_empty() || !password.is_empty()).then(|| format!("Basic {}", BASE64.encode(format!("{user}:{password}"))));
        WebDav { client: Client::new(), root, authorization, turns: Turns::default() }
    }

    fn url(&self, path: &str) -> String {
        format!("{}{path}", self.root)
    }

    fn request<'a>(&self, method: &str, path: &str, headers: &[(&str, &str)], body: &'a [u8]) -> Result<Request<&'a [u8]>, Failed> {
        let mut req = Request::builder().method(method).uri(self.url(path));
        if let Some(a) = &self.authorization {
            req = req.header("Authorization", a);
        }
        for (name, value) in headers {
            req = req.header(*name, *value);
        }
        req.body(body).map_err(|e| Failed::Unsent(tr!("请求无效：{{e}}", e = e)))
    }

    /// Sends a request that comes to the same done twice.
    fn ask(&self, method: &str, path: &str, headers: &[(&str, &str)], body: &[u8]) -> Result<Answer, Failed> {
        self.in_turn(|| self.client.ask(|| self.request(method, path, headers, body)))
    }

    /// Sends one that doesn't, or is long on its way.
    fn send(&self, method: &str, path: &str, headers: &[(&str, &str)], body: &[u8]) -> Result<Answer, Failed> {
        self.in_turn(|| self.client.send(self.request(method, path, headers, body)?))
    }

    /// The drive's answer to what `send` sends. fnOS's, reached through its relay, refuses some of the requests under way at once as if
    /// their password was wrong (docs/local/drive.md#同时问就拒绝的网盘): one refused, and so not done, is sent again with no other
    /// under way, and that answer counts.
    fn in_turn(&self, send: impl Fn() -> Result<Answer, Failed>) -> Result<Answer, Failed> {
        let Turns { turn, singly, wrong, .. } = &self.turns;
        let refused = |answer: &Answer| answer.status().as_u16() == 401;
        let answer = if singly.load(Ordering::SeqCst) {
            self.alone(&send)?
        } else {
            let _with_others = turn.read().unwrap_or_else(PoisonError::into_inner);
            send()?
        };
        if !refused(&answer) {
            wrong.store(false, Ordering::SeqCst);
            return Ok(answer);
        }
        self.alone(|| {
            if wrong.load(Ordering::SeqCst) {
                return Ok(answer);
            }
            let mut answer = answer;
            for wait in if singly.load(Ordering::SeqCst) { &AGAIN[..] } else { &AGAIN[..1] } {
                std::thread::sleep(*wait);
                // Not on the connection it was refused on, nor with one kept beside its own: they may count as well.
                self.client.renew();
                answer = send()?;
                if !refused(&answer) {
                    if !singly.swap(true, Ordering::SeqCst) {
                        tracing::info!("the drive refuses requests under way at once: one at a time from now on");
                    }
                    return Ok(answer);
                }
            }
            wrong.store(true, Ordering::SeqCst);
            Ok(answer)
        })
    }

    /// Does `f` with no other request under way. The connection it leaves is for those in line alone: kept longer, it would be there as
    /// another device's requests come.
    fn alone<T>(&self, f: impl FnOnce() -> T) -> T {
        let Turns { turn, in_line, .. } = &self.turns;
        in_line.fetch_add(1, Ordering::SeqCst);
        let _alone = turn.write().unwrap_or_else(PoisonError::into_inner);
        let done = f();
        if in_line.fetch_sub(1, Ordering::SeqCst) == 1 {
            self.client.renew();
        }
        done
    }

    /// Writes `body` at `path`, over what is there.
    fn put(&self, path: &str, body: &[u8]) -> Result<(), Failed> {
        let res = if body.len() <= http::SMALL { self.ask("PUT", path, &[], body)? } else { self.send("PUT", path, &[], body)? };
        match res.status().as_u16() {
            200 | 201 | 204 => Ok(()),
            _ => Err(refused(res)),
        }
    }
}

impl Remote for WebDav {
    fn get(&self, path: &str) -> Result<Option<Vec<u8>>, Failed> {
        let res = self.ask("GET", path, &[], &[])?;
        match res.status().as_u16() {
            200 => http::body(res).map(Some),
            404 => Ok(None),
            _ => Err(refused(res)),
        }
    }

    fn create(&self, path: &str, body: &[u8]) -> Result<Created, Failed> {
        let tmp = format!("tmp/{}", Uuid::now_v7());
        // Nothing is in place until the move: a failure here leaves at most a file in `tmp/`.
        self.put(&tmp, body).map_err(Failed::not_done)?;
        let res = self.send("MOVE", &tmp, &[("Destination", &self.url(path)), ("Overwrite", "F")], &[])?;
        match res.status().as_u16() {
            201 | 204 => Ok(Created::Written),
            // 412 as WebDAV has it, 409 from Jianguoyun. The folders it goes in are made beforehand, so
            // 409 can't mean that one of them is missing.
            409 | 412 => {
                // Left for the clearing of `tmp/` when this fails.
                let _ = self.delete(&tmp);
                Ok(Created::Exists)
            }
            // Locked, as by another move to the same name on OpenList, or by a client's LOCK. This one
            // moved nothing.
            423 => {
                let _ = self.delete(&tmp);
                Err(Failed::Unsent(tr!("网盘中的文件被锁定，暂时无法写入")))
            }
            _ => Err(refused(res)),
        }
    }

    /// Straight there: Jianguoyun is known to write over a file so, and not with a move.
    fn replace(&self, path: &str, body: &[u8]) -> Result<(), Failed> {
        self.put(path, body)
    }

    fn delete(&self, path: &str) -> Result<(), Failed> {
        let res = self.ask("DELETE", path, &[], &[])?;
        match res.status().as_u16() {
            200 | 204 | 404 => Ok(()),
            _ => Err(refused(res)),
        }
    }

    fn list(&self, dir: &str) -> Result<Vec<String>, Failed> {
        const ASK: &[u8] = br#"<?xml version="1.0" encoding="utf-8"?><propfind xmlns="DAV:"><prop><resourcetype/></prop></propfind>"#;
        let (folder, mut found) = (http::folder(dir), Vec::new());
        let mut page = Some(folder.clone());
        while let Some(path) = page {
            let res = self.ask("PROPFIND", &path, &[("Depth", "1"), ("Content-Type", "application/xml")], ASK)?;
            page = res.headers().get("link").and_then(|link| next_page(link.to_str().ok()?)).map(|query| format!("{folder}?{query}"));
            match res.status().as_u16() {
                207 => found.extend(hrefs(&http::body(res)?)?),
                404 => return Ok(Vec::new()),
                _ => return Err(refused(res)),
            }
        }
        Ok(within(&found))
    }

    fn mkdir(&self, dir: &str) -> Result<(), Failed> {
        let res = self.ask("MKCOL", &http::folder(dir), &[], &[])?;
        match res.status().as_u16() {
            // 405: it is there already.
            200 | 201 | 405 => Ok(()),
            _ => Err(refused(res)),
        }
    }

    /// A folder goes with all there is in it.
    fn clear(&self, dir: &str) -> Result<(), Failed> {
        self.delete(dir)
    }

    fn renew(&self) {
        self.client.renew();
    }

    /// Jianguoyun takes 600 requests in half an hour from those who don't pay, and a file is two.
    fn between_files(&self) -> Duration {
        if self.root.starts_with("https://dav.jianguoyun.com/") { Duration::from_secs(12) } else { Duration::ZERO }
    }
}

/// The names of what is in a folder, from the `hrefs` a PROPFIND answered: the folder itself is among them too, as the one the others are
/// in.
fn within(hrefs: &[String]) -> Vec<String> {
    let Some(own) = hrefs.iter().min_by_key(|h| h.len()) else { return Vec::new() };
    hrefs.iter().filter(|h| *h != own).filter_map(|h| h.trim_end_matches('/').rsplit('/').next()).map(str::to_owned).collect()
}

/// The query for the next page of a listing, from the `Link` header of one: Jianguoyun lists 750 files at once. The path there, encoded
/// twice, is the folder's.
fn next_page(link: &str) -> Option<&str> {
    let (url, _) = link.split('<').filter_map(|l| l.split_once('>')).find(|(_, rel)| rel.contains("rel=\"next\""))?;
    Some(url.split_once('?')?.1)
}

fn hrefs(xml: &[u8]) -> Result<Vec<String>, Failed> {
    let unreadable = |e: quick_xml::Error| Failed::Unknown(tr!("网盘的回复无法读取：{{e}}", e = e));
    let mut reader = Reader::from_reader(xml);
    let (mut buf, mut found, mut href) = (Vec::new(), Vec::new(), None::<String>);
    loop {
        match reader.read_event_into(&mut buf).map_err(unreadable)? {
            Event::Start(e) => href = (e.local_name().into_inner() == "href").then(String::new),
            Event::Text(t) => {
                if let Some(h) = &mut href {
                    h.push_str(&t.xml10_content());
                }
            }
            Event::GeneralRef(r) => {
                if let Some(h) = &mut href {
                    h.push_str(&http::referred(&r)?);
                }
            }
            Event::End(_) => found.extend(href.take().map(|h| h.trim().to_owned())),
            Event::Eof => return Ok(found),
            _ => {}
        }
        buf.clear();
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Barrier, mpsc};

    use super::*;

    /// How many requests go at once in the tests of that.
    const AT_ONCE: usize = 4;

    /// What happened on one of a drive's connections, by its number: a request came, or it was closed.
    type Event = (usize, bool);

    /// A drive that answers each request with the status `answer` gives for how many came before, and whether it came with no other
    /// under way; the first `AT_ONCE` once they are all there.
    fn drive(answer: fn(before: usize, alone: bool) -> &'static str) -> (WebDav, mpsc::Receiver<Event>) {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/dav/", server.local_addr().unwrap());
        let (happened, events) = mpsc::channel();
        let shared = Arc::new((AtomicUsize::new(0), AtomicUsize::new(0), Barrier::new(AT_ONCE)));
        std::thread::spawn(move || {
            for (on, stream) in server.incoming().map(Result::unwrap).enumerate() {
                let (happened, shared) = (happened.clone(), shared.clone());
                std::thread::spawn(move || {
                    let (came, under_way, all_there) = &*shared;
                    let (mut lines, mut out) = (BufReader::new(stream.try_clone().unwrap()).lines(), stream);
                    // Its head; none has a body.
                    while lines.by_ref().map_while(Result::ok).take_while(|l| !l.is_empty()).count() > 0 {
                        let alone = under_way.fetch_add(1, Ordering::SeqCst) == 0;
                        let before = came.fetch_add(1, Ordering::SeqCst);
                        let _ = happened.send((on, true));
                        if before < AT_ONCE {
                            all_there.wait();
                        } else {
                            // For another to come meanwhile, should one.
                            std::thread::sleep(Duration::from_millis(20));
                        }
                        // Over before the answer is out: one sent on that answer doesn't come with this one.
                        under_way.fetch_sub(1, Ordering::SeqCst);
                        write!(out, "HTTP/1.1 {}\r\nContent-Length: 2\r\n\r\nno", answer(before, alone)).unwrap();
                    }
                    let _ = happened.send((on, false));
                });
            }
        });
        (WebDav { client: Client::of(http::direct), ..WebDav::new(&url, "u", "p", "NextTodo") }, events)
    }

    /// Reads a file that isn't there `AT_ONCE` times at once: whether the drive said so each time.
    fn reads_at_once(dav: &WebDav) -> bool {
        std::thread::scope(|s| {
            let reads: Vec<_> = (0..AT_ONCE).map(|_| s.spawn(|| dav.get("a"))).collect();
            reads.into_iter().map(|read| read.join().unwrap()).filter(|read| matches!(read, Ok(None))).count() == AT_ONCE
        })
    }

    #[test]
    fn a_drive_that_refuses_what_comes_at_once_is_asked_one_at_a_time() {
        // The three refused at first go again, and what comes then one after another.
        const THEN: usize = AT_ONCE + (AT_ONCE - 1) + AT_ONCE;
        // And the next meets with another device's, twice.
        let (dav, events) =
            drive(|before, alone| if alone && !(THEN..THEN + 2).contains(&before) { "404 Not Found" } else { "401 Unauthorized" });
        assert!(reads_at_once(&dav) && reads_at_once(&dav));
        assert!(matches!(dav.get("a"), Ok(None)));
        let (mut heard, mut open) = (Vec::new(), BTreeSet::new());
        let mut hear = |(on, request): Event| {
            if request {
                heard.push(on);
                open.insert(on);
            } else {
                open.remove(&on);
            }
            open.len()
        };
        let mut left = events.try_iter().map(&mut hear).last().unwrap();
        while left > 0 {
            left = hear(events.recv_timeout(Duration::from_secs(10)).expect("no connection is kept with nothing to ask"));
        }
        assert_eq!(heard.len(), THEN + 3);
        assert!(heard[AT_ONCE..].iter().all(|on| *on >= AT_ONCE), "none of the connections from before is used: {heard:?}");
    }

    #[test]
    fn a_wrong_password_is_tried_once_more_and_not_each_time() {
        let (dav, events) = drive(|_, _| "401 Unauthorized");
        let heard = || events.try_iter().filter(|(_, request)| *request).count();
        assert!(!reads_at_once(&dav));
        assert_eq!(heard(), AT_ONCE + 1);
        assert!(dav.get("a").is_err());
        assert_eq!(heard(), 1);
    }

    #[test]
    fn lists_what_is_in_a_folder_not_the_folder() {
        let xml = br#"<?xml version="1.0" encoding="utf-8"?>
            <d:multistatus xmlns:d="DAV:">
              <d:response><d:href>/dav/%E5%90%8C%E6%AD%A5/g/snapshots/</d:href></d:response>
              <d:response><d:href>/dav/%E5%90%8C%E6%AD%A5/g/snapshots/200.db.gz</d:href></d:response>
              <d:response><d:href>/dav/%E5%90%8C%E6%AD%A5/g/snapshots/400.db.gz</d:href></d:response>
            </d:multistatus>"#;
        let listed = |xml: &[u8]| within(&hrefs(xml).unwrap());
        assert_eq!(listed(xml), ["200.db.gz", "400.db.gz"]);
        // A reference in XML text, as for `&` where the server does not percent-encode it.
        let xml = br#"<d:multistatus xmlns:d="DAV:"><d:response><d:href>/dav/Work&amp;Home/</d:href></d:response>
            <d:response><d:href>/dav/Work&amp;Home/a&#38;b</d:href></d:response></d:multistatus>"#;
        assert_eq!(listed(xml), ["a&b"]);
        assert_eq!(
            WebDav::new("https://dav.example.com/dav/", "u", "p", "同步").url("g/"),
            "https://dav.example.com/dav/%E5%90%8C%E6%AD%A5/g/"
        );
    }

    #[test]
    fn a_folder_listed_in_pages_is_listed_whole() {
        use std::io::Read;
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/dav/", server.local_addr().unwrap());
        // As Jianguoyun does: the path in the link encoded once more, the folder itself on the first page alone.
        let link = format!("<{url}%25E5%2590%258C%25E6%25AD%25A5/g/files/?mk=a%2Bb>; rel=\"next\"");
        std::thread::spawn(move || {
            for stream in server.incoming() {
                let mut stream = stream.unwrap();
                let mut from = BufReader::new(&stream);
                let head: Vec<String> = from.by_ref().lines().map(Result::unwrap).take_while(|l| !l.is_empty()).collect();
                let length = head.iter().find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length: ")?.parse().ok());
                from.read_exact(&mut vec![0; length.expect("a PROPFIND says what for")]).unwrap();
                let (names, more) = match head[0].split(' ').nth(1).unwrap() {
                    "/dav/%E5%90%8C%E6%AD%A5/g/files/" => (&["", "a", "b"][..], format!("Link: {link}\r\n")),
                    "/dav/%E5%90%8C%E6%AD%A5/g/files/?mk=a%2Bb" => (&["c", "d"][..], String::new()),
                    other => panic!("asked for {other}"),
                };
                let responses: String = names
                    .iter()
                    .map(|n| format!("<d:response><d:href>/dav/%E5%90%8C%E6%AD%A5/g/files/{n}</d:href></d:response>"))
                    .collect();
                let xml = format!("<d:multistatus xmlns:d=\"DAV:\">{responses}</d:multistatus>");
                write!(stream, "HTTP/1.1 207 Multi-Status\r\n{more}Content-Length: {}\r\nConnection: close\r\n\r\n{xml}", xml.len())
                    .unwrap();
            }
        });
        let dav = WebDav { client: Client::of(http::direct), ..WebDav::new(&url, "u", "p", "同步") };
        assert_eq!(dav.list("g/files").unwrap(), ["a", "b", "c", "d"]);
    }

    #[test]
    fn with_no_user_nor_password_it_asks_as_anyone() {
        // Like IIS letting anyone in: credentials it doesn't know are refused.
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/dav/", server.local_addr().unwrap());
        std::thread::spawn(move || {
            for stream in server.incoming() {
                let mut stream = stream.unwrap();
                let signed = BufReader::new(&stream)
                    .lines()
                    .map(Result::unwrap)
                    .take_while(|l| !l.is_empty())
                    .any(|l| l.to_ascii_lowercase().starts_with("authorization:"));
                let status = if signed { "401 Unauthorized" } else { "404 Not Found" };
                write!(stream, "HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").unwrap();
            }
        });
        let at = |user, password| WebDav { client: Client::of(http::direct), ..WebDav::new(&url, user, password, "NextTodo") };
        assert!(matches!(at("", "").get("nexttodo.json"), Ok(None)));
        assert!(at("u", "p").get("nexttodo.json").is_err());
    }
}
