//! An S3-compatible object store (docs/local/drive.md#只在不存在时写入): a file is written where none is
//! with `If-None-Match: *`; on Aliyun OSS, which turns that down, with its own header; or on Qiniu, whose
//! S3 interface writes over it all the same, with its own upload. Requests are signed as AWS Signature Version 4 has it, with HMAC-SHA256; Qiniu's uploads
//! with HMAC-SHA1, as it has them.

use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE;
use hmac::{Hmac, KeyInit, Mac};
use nexttodo_core::model::Date;
use nexttodo_core::tr;
use quick_xml::Reader;
use quick_xml::events::Event;
use sha1::Sha1;
use sha2::{Digest, Sha256};
use ureq::http::{Request, Response};
use uuid::Uuid;

use super::http::{self, Client, Refusal, encode};
use super::remote::{Created, Failed, Remote};

/// What a bucket turning a request down means: a wrong region is a 400 at some (AWS), a wrong key a 401 at some (Qiniu).
fn refused(r: Refusal) -> Failed {
    match (r.status, r.code.as_deref()) {
        (_, Some("InvalidAccessKeyId")) => Failed::Unsent(tr!("网盘不认识这个 Access Key ID，请检查")),
        (_, Some("SignatureDoesNotMatch")) => Failed::Unsent(tr!("Secret Access Key 错误，请检查")),
        // By more than a quarter of an hour.
        (_, Some("RequestTimeTooSkewed")) => Failed::Unsent(tr!("设备的时间与网盘相差过大，请校准设备时间后重试")),
        (_, Some("NoSuchBucket")) => Failed::Unsent(tr!("找不到该存储桶，请检查名称、接口地址和区域")),
        // Alibaba Cloud's, for the accounts that turned OSS on since then.
        (_, Some("PublicEndpointForbidden")) => Failed::Unsent(tr!(
            "2025 年 3 月 20 日起开通阿里云 OSS 的账号，无法用默认域名访问中国内地的存储桶，请将存储桶建在中国香港等内地以外的地域，或改用其他网盘"
        )),
        (_, Some("SlowDown")) => Failed::Limited(tr!("网盘暂时限制了请求")),
        (400, _) => Failed::Unsent(tr!("网盘拒绝了请求（HTTP 400），请检查接口地址、区域和存储桶")),
        (401, _) => Failed::Unsent(tr!("网盘身份验证失败（HTTP 401），请检查 Access Key ID 和 Secret Access Key")),
        _ => http::refused(r),
    }
}

pub(crate) struct S3 {
    client: Client,
    /// `https://<host>`, where the bucket is.
    origin: String,
    host: String,
    /// The bucket in the path of an address: empty when it is in the host.
    bucket_path: String,
    /// The folder's objects' keys start with this.
    prefix: String,
    keys: Keys,
    qiniu: Option<Qiniu>,
    oss: bool,
}

/// Where a bucket of Qiniu's is written to, with its own upload.
struct Qiniu {
    /// `https://up-<region code>.qiniup.com`
    up: String,
    bucket: String,
}

struct Keys {
    access: String,
    secret: String,
    region: String,
}

impl S3 {
    /// The folder `folder` in `bucket`, at the endpoint `endpoint`: as a host of its own,
    /// `<bucket>.<endpoint host>`, or with `path_style` in the path, as self-hosted stores such as
    /// MinIO have it.
    pub(crate) fn new(
        endpoint: &str,
        region: &str,
        bucket: &str,
        access: &str,
        secret: &str,
        path_style: bool,
        folder: &str,
    ) -> Result<S3, String> {
        let (scheme, host) =
            endpoint.trim_end_matches('/').split_once("://").ok_or_else(|| tr!("接口地址须以 https:// 或 http:// 开头"))?;
        if host.is_empty() || host.contains('/') {
            return Err(tr!("接口地址仅写到域名或端口为止"));
        }
        // The bucket's own address, which Tencent Cloud's console shows first: the service's follows it.
        let service = host.strip_prefix(&format!("{bucket}.")).filter(|s| !s.is_empty() && !s.starts_with(':'));
        let host = if path_style { host } else { service.unwrap_or(host) };
        let name = host.split_once(':').map_or(host, |(name, _port)| name);
        let qiniu = qiniu_up(name).map(|up| Qiniu { up: format!("{scheme}://{up}"), bucket: bucket.to_owned() });
        let oss = name.ends_with(".aliyuncs.com");
        let (host, bucket_path) =
            if path_style { (host.to_owned(), format!("/{}", encode(bucket))) } else { (format!("{bucket}.{host}"), String::new()) };
        let prefix = folder.split('/').filter(|p| !p.is_empty()).map(|p| format!("{p}/")).collect();
        Ok(S3 {
            client: Client::new(),
            origin: format!("{scheme}://{host}"),
            host,
            bucket_path,
            prefix,
            keys: Keys { access: access.to_owned(), secret: secret.to_owned(), region: region.to_owned() },
            qiniu,
            oss,
        })
    }

    /// Sends a request that comes to the same done twice, as `request` makes it.
    fn ask(&self, method: &str, path: Option<&str>, query: &str) -> Result<Response<ureq::Body>, Failed> {
        self.client.ask(|| self.request(method, path, query, &[], &[]))
    }

    /// Writes with `req`, whose body is `size` bytes: once, what is there already being told by its answer alone.
    fn write(&self, req: Request<impl ureq::AsSendBody>, size: usize) -> Result<Response<ureq::Body>, Failed> {
        if size <= http::SMALL { self.client.once(req) } else { self.client.send(req) }
    }

    /// A request for the object at `path` in the folder, or with a `query`, for the bucket.
    fn request<'a>(
        &self,
        method: &str,
        path: Option<&str>,
        query: &str,
        headers: &[(&str, &str)],
        body: &'a [u8],
    ) -> Result<Request<&'a [u8]>, Failed> {
        let uri = match path {
            Some(path) => {
                format!("{}/{}", self.bucket_path, format!("{}{path}", self.prefix).split('/').map(encode).collect::<Vec<_>>().join("/"))
            }
            None if self.bucket_path.is_empty() => "/".into(),
            None => self.bucket_path.clone(),
        };
        let payload = hex(&Sha256::digest(body));
        let at = now();
        let mut signed: Vec<(&str, &str)> = vec![("host", &self.host), ("x-amz-content-sha256", &payload), ("x-amz-date", &at)];
        signed.extend_from_slice(headers);
        let authorization = authorization(&self.keys, method, &uri, query, &mut signed, &payload, &at);
        let address = if query.is_empty() { format!("{}{uri}", self.origin) } else { format!("{}{uri}?{query}", self.origin) };
        let mut req = Request::builder().method(method).uri(address).header("Authorization", authorization);
        for (name, value) in signed {
            req = req.header(name, value);
        }
        req.body(body).map_err(|e| Failed::Unsent(tr!("请求无效：{{e}}", e = e)))
    }

    /// Writes `body` at `path` with Qiniu's form upload, which `insertOnly` keeps from writing over a
    /// file where `only_new`.
    fn upload(&self, q: &Qiniu, path: &str, body: &[u8], only_new: bool) -> Result<Created, Failed> {
        let key = format!("{}{path}", self.prefix);
        // Checked once the upload is in: an hour is more than a request may take.
        let deadline = unix_ms() / 1000 + 3600;
        let policy = serde_json::json!({ "scope": format!("{}:{key}", q.bucket), "deadline": deadline, "insertOnly": i32::from(only_new) });
        let boundary = Uuid::now_v7().simple().to_string();
        let mut form = Vec::with_capacity(body.len() + 1024);
        for (name, value) in [("token", upload_token(&self.keys, &policy.to_string())), ("key", key)] {
            form.extend(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n").bytes());
        }
        form.extend(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"file\"\r\n\r\n").bytes());
        form.extend_from_slice(body);
        form.extend(format!("\r\n--{boundary}--\r\n").bytes());
        let req = Request::post(&q.up)
            .header("Content-Type", format!("multipart/form-data; boundary={boundary}"))
            .body(form)
            .map_err(|e| Failed::Unsent(tr!("请求无效：{{e}}", e = e)))?;
        let res = self.write(req, body.len())?;
        match res.status().as_u16() {
            200 => Ok(Created::Written),
            614 => Ok(Created::Exists),
            _ => Err(refused(Refusal::of(res))),
        }
    }
}

impl Remote for S3 {
    fn get(&self, path: &str) -> Result<Option<Vec<u8>>, Failed> {
        let res = self.ask("GET", Some(path), "")?;
        match res.status().as_u16() {
            200 => http::body(res).map(Some),
            404 => Ok(None),
            _ => Err(refused(Refusal::of(res))),
        }
    }

    fn create(&self, path: &str, body: &[u8]) -> Result<Created, Failed> {
        if let Some(q) = &self.qiniu {
            return self.upload(q, path, body, true);
        }
        let only_new = if self.oss { ("x-oss-forbid-overwrite", "true") } else { ("if-none-match", "*") };
        let res = self.write(self.request("PUT", Some(path), "", &[only_new], body)?, body.len())?;
        match (res.status().as_u16(), self.oss) {
            (200, _) => Ok(Created::Written),
            (412, false) => Ok(Created::Exists),
            // Another write of it is under way: this one may go in yet, or not.
            (409, false) => Err(Failed::Unknown(tr!("网盘正在写入同一个文件"))),
            (501, _) => Err(Failed::Unsent(tr!("该网盘不支持仅在不存在时写入"))),
            // A 409 also when its encryption key can't be used.
            _ => match Refusal::of(res) {
                Refusal { status: 409, code: Some(code) } if self.oss && code == "FileAlreadyExists" => Ok(Created::Exists),
                r => Err(refused(r)),
            },
        }
    }

    fn replace(&self, path: &str, body: &[u8]) -> Result<(), Failed> {
        if let Some(q) = &self.qiniu {
            return self.upload(q, path, body, false).map(drop);
        }
        let res = self.write(self.request("PUT", Some(path), "", &[], body)?, body.len())?;
        match res.status().as_u16() {
            200 => Ok(()),
            _ => Err(refused(Refusal::of(res))),
        }
    }

    fn delete(&self, path: &str) -> Result<(), Failed> {
        let res = self.ask("DELETE", Some(path), "")?;
        match res.status().as_u16() {
            200 | 204 | 404 => Ok(()),
            _ => Err(refused(Refusal::of(res))),
        }
    }

    fn list(&self, dir: &str) -> Result<Vec<String>, Failed> {
        let prefix = format!("{}{}", self.prefix, http::folder(dir));
        let (mut names, mut next) = (Vec::new(), None);
        loop {
            // In order, as the signature has it.
            let from = next.map(|token: String| format!("continuation-token={}&", encode(&token))).unwrap_or_default();
            let query = format!("{from}delimiter=%2F&list-type=2&prefix={}", encode(&prefix));
            let res = self.ask("GET", None, &query)?;
            let page = match res.status().as_u16() {
                200 => listed(&http::body(res)?, &prefix)?,
                _ => return Err(refused(Refusal::of(res))),
            };
            names.extend(page.names);
            next = page.next;
            if next.is_none() {
                return Ok(names);
            }
        }
    }

    /// Object stores have no folders.
    fn mkdir(&self, _: &str) -> Result<(), Failed> {
        Ok(())
    }

    fn renew(&self) {
        self.client.renew();
    }

    /// Object stores don't limit requests as few as these.
    fn often(&self) -> Duration {
        Duration::from_secs(5)
    }
}

/// A page of a listing.
#[derive(Debug, PartialEq)]
struct Listed {
    names: Vec<String>,
    /// Where the next page starts, when there is one.
    next: Option<String>,
}

/// The names of what is under `prefix`, from a ListObjectsV2 answer: its objects' keys, and the
/// common prefixes, as folders.
fn listed(xml: &[u8], prefix: &str) -> Result<Listed, Failed> {
    let unreadable = |e: quick_xml::Error| Failed::Unknown(tr!("网盘的回复无法读取：{{e}}", e = e));
    let mut reader = Reader::from_reader(xml);
    let (mut buf, mut path, mut text) = (Vec::new(), Vec::<String>::new(), String::new());
    let (mut found, mut next) = (Vec::new(), None);
    loop {
        match reader.read_event_into(&mut buf).map_err(unreadable)? {
            Event::Start(e) => {
                path.push(e.local_name().into_inner().to_owned());
                text.clear();
            }
            Event::Text(t) => text.push_str(&t.xml10_content()),
            Event::GeneralRef(r) => text.push_str(&http::referred(&r)?),
            Event::End(_) => {
                match path.as_slice() {
                    [.., a, b] if (a == "Contents" && b == "Key") || (a == "CommonPrefixes" && b == "Prefix") => {
                        if let Some(name) = text.strip_prefix(prefix).map(|n| n.trim_end_matches('/')).filter(|n| !n.is_empty()) {
                            found.push(name.to_owned());
                        }
                    }
                    [.., a] if a == "NextContinuationToken" => next = Some(text.clone()),
                    _ => {}
                }
                path.pop();
                text.clear();
            }
            Event::Eof => return Ok(Listed { names: found, next }),
            _ => {}
        }
        buf.clear();
    }
}

/// The `Authorization` header for a request: `headers`, by lowercase names, are what is signed, and
/// are sorted.
fn authorization(k: &Keys, method: &str, uri: &str, query: &str, headers: &mut [(&str, &str)], payload: &str, at: &str) -> String {
    headers.sort_unstable_by_key(|(name, _)| *name);
    let canonical: String = headers.iter().map(|(name, value)| format!("{name}:{}\n", value.trim())).collect();
    let names = headers.iter().map(|(name, _)| *name).collect::<Vec<_>>().join(";");
    let request = format!("{method}\n{uri}\n{query}\n{canonical}\n{names}\n{payload}");
    let day = &at[..8];
    let scope = format!("{day}/{}/s3/aws4_request", k.region);
    let to_sign = format!("AWS4-HMAC-SHA256\n{at}\n{scope}\n{}", hex(&Sha256::digest(request)));
    let key = ["s3", "aws4_request"]
        .iter()
        .fold(mac(mac(format!("AWS4{}", k.secret).as_bytes(), day).as_slice(), &k.region), |key, part| mac(&key, part));
    format!("AWS4-HMAC-SHA256 Credential={}/{scope}, SignedHeaders={names}, Signature={}", k.access, hex(&mac(&key, &to_sign)))
}

fn mac(key: &[u8], data: &str) -> Vec<u8> {
    let mut mac = Hmac::<Sha256>::new_from_slice(key).expect("HMAC takes keys of any length");
    mac.update(data.as_bytes());
    mac.finalize().into_bytes().to_vec()
}

/// Qiniu's upload token for upload policy `policy`, a JSON object.
fn upload_token(k: &Keys, policy: &str) -> String {
    let policy = URL_SAFE.encode(policy);
    let mut mac = Hmac::<Sha1>::new_from_slice(k.secret.as_bytes()).expect("HMAC takes keys of any length");
    mac.update(policy.as_bytes());
    format!("{}:{}:{policy}", k.access, URL_SAFE.encode(mac.finalize().into_bytes()))
}

/// Where Qiniu takes uploads for the bucket at its S3 endpoint `host`, `s3.<region>.qiniucs.com` or
/// `s3-<region>.qiniucs.com`; `None` for another store's.
fn qiniu_up(host: &str) -> Option<String> {
    let region = host.strip_suffix(".qiniucs.com")?;
    let region = region.strip_prefix("s3.").or_else(|| region.strip_prefix("s3-"))?;
    // The regions Qiniu had before it named them as S3 does keep their old codes.
    let code = match region {
        "cn-east-1" => "z0",
        "cn-north-1" => "z1",
        "cn-south-1" => "z2",
        "us-north-1" => "na0",
        "ap-southeast-1" => "as0",
        region => region,
    };
    Some(format!("up-{code}.qiniup.com"))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Now, as `x-amz-date` has it: `20130524T000000Z`.
fn now() -> String {
    let ms = unix_ms();
    let secs = ms.div_euclid(1000).rem_euclid(86_400);
    format!("{}T{:02}{:02}{:02}Z", Date::utc(ms).as_str().replace('-', ""), secs / 3600, secs / 60 % 60, secs % 60)
}

fn unix_ms() -> i64 {
    i64::try_from(SystemTime::now().duration_since(UNIX_EPOCH).expect("after 1970").as_millis()).expect("before the year 292 million")
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The example in AWS's documentation of Signature Version 4 for S3, "GET Object".
    #[test]
    fn signs_as_aws_does() {
        let k = Keys {
            access: "AKIAIOSFODNN7EXAMPLE".into(),
            secret: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY".into(),
            region: "us-east-1".into(),
        };
        let empty = hex(&Sha256::digest(b""));
        let mut headers = [
            ("host", "examplebucket.s3.amazonaws.com"),
            ("range", "bytes=0-9"),
            ("x-amz-content-sha256", empty.as_str()),
            ("x-amz-date", "20130524T000000Z"),
        ];
        let signed = authorization(&k, "GET", "/test.txt", "", &mut headers, &empty, "20130524T000000Z");
        assert!(signed.ends_with("Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"), "{signed}");
    }

    /// The example in Qiniu's documentation of upload tokens.
    #[test]
    fn signs_upload_tokens_as_qiniu_does() {
        let k = Keys { access: "MY_ACCESS_KEY".into(), secret: "MY_SECRET_KEY".into(), region: "cn-east-1".into() };
        let policy = r#"{"scope":"my-bucket:sunflower.jpg","deadline":1451491200,"returnBody":"{\"name\":$(fname),\"size\":$(fsize),\"w\":$(imageInfo.width),\"h\":$(imageInfo.height),\"hash\":$(etag)}"}"#;
        assert_eq!(
            upload_token(&k, policy),
            "MY_ACCESS_KEY:wQ4ofysef1R7IKnrziqtomqyDvI=:eyJzY29wZSI6Im15LWJ1Y2tldDpzdW5mbG93ZXIuanBnIiwiZGVhZGxpbmUiOjE0NTE0OTEyMDAsInJldHVybkJvZHkiOiJ7XCJuYW1lXCI6JChmbmFtZSksXCJzaXplXCI6JChmc2l6ZSksXCJ3XCI6JChpbWFnZUluZm8ud2lkdGgpLFwiaFwiOiQoaW1hZ2VJbmZvLmhlaWdodCksXCJoYXNoXCI6JChldGFnKX0ifQ=="
        );
    }

    #[test]
    fn takes_an_endpoint_with_the_bucket_in_it_as_the_buckets_own() {
        let at = |endpoint: &str, bucket: &str| S3::new(endpoint, "ap-guangzhou", bucket, "a", "s", false, "").unwrap();
        let cos = "notes-1250000000.cos.ap-guangzhou.myqcloud.com";
        assert_eq!(at("https://cos.ap-guangzhou.myqcloud.com", "notes-1250000000").host, cos);
        assert_eq!(at("https://notes-1250000000.cos.ap-guangzhou.myqcloud.com/", "notes-1250000000").host, cos);
        // Qiniu's still, with its own uploads.
        let qiniu = at("https://notes.s3.cn-east-1.qiniucs.com", "notes");
        assert_eq!(
            (qiniu.host.as_str(), qiniu.qiniu.map(|q| q.up)),
            ("notes.s3.cn-east-1.qiniucs.com", Some("https://up-z0.qiniup.com".into()))
        );
    }

    #[test]
    fn lists_keys_and_folders_under_the_prefix() {
        let xml = br#"<?xml version="1.0" encoding="UTF-8"?>
            <ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
              <Name>b</Name><Prefix>NextTodo/</Prefix><KeyCount>3</KeyCount>
              <Contents><Key>NextTodo/nexttodo.json</Key><Size>40</Size></Contents>
              <CommonPrefixes><Prefix>NextTodo/0193a1b2-0000-7000-8000-000000000000/</Prefix></CommonPrefixes>
            </ListBucketResult>"#;
        let names = ["nexttodo.json", "0193a1b2-0000-7000-8000-000000000000"].map(str::to_owned).to_vec();
        assert_eq!(listed(xml, "NextTodo/").unwrap(), Listed { names, next: None });
        let more = br#"<ListBucketResult><IsTruncated>true</IsTruncated><NextContinuationToken>1ueGcxLPRx1Tr/XYExHnhbYLgveDs2J/wm36Hy4vbOwM=</NextContinuationToken>
            <Contents><Key>NextTodo/tmp/a</Key></Contents></ListBucketResult>"#;
        let next = Some("1ueGcxLPRx1Tr/XYExHnhbYLgveDs2J/wm36Hy4vbOwM=".to_owned());
        assert_eq!(listed(more, "NextTodo/tmp/").unwrap(), Listed { names: vec!["a".into()], next });
        // XML writes some characters as references, in the folder's name as in the others.
        let escaped = br#"<ListBucketResult><Contents><Key>Work&amp;Home/a&#x26;b&lt;c</Key></Contents>
            <CommonPrefixes><Prefix>Work&amp;Home/0193a1b2-0000-7000-8000-000000000000/</Prefix></CommonPrefixes></ListBucketResult>"#;
        let names = ["a&b<c", "0193a1b2-0000-7000-8000-000000000000"].map(str::to_owned).to_vec();
        assert_eq!(listed(escaped, "Work&Home/").unwrap(), Listed { names, next: None });
    }
}
