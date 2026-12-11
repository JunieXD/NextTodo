//! GitHub, as plugins are installed from it and shown (docs/design/plugins.md#安装和更新): read through its
//! API without an account, which allows 60 calls an hour, so what does not change often is kept a day; packages
//! are downloaded by their public links, which are not calls of it.

use std::collections::HashMap;
use std::io::Read;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use nexttodo_core::model::{MAX_FILE_SIZE, PluginId};
use nexttodo_core::tr;
use serde::Deserialize;
use serde::de::DeserializeOwned;

use crate::error::ApiError;

/// The repository of the community list and the plugins turned off for good.
pub const LIST: &str = "JunieXD/nexttodo-plugins";

const A_DAY: Duration = Duration::from_secs(24 * 3600);
const JSON: &str = "application/vnd.github+json";
/// A file's content as it is.
const RAW: &str = "application/vnd.github.raw";

pub struct GitHub {
    /// `https://api.github.com`, or what stands in for it.
    base: String,
    agent: ureq::Agent,
    /// What it answered, by what was asked.
    kept: Mutex<HashMap<String, Answer>>,
}

struct Answer {
    at: Instant,
    body: Arc<[u8]>,
}

/// A repository's latest release.
#[derive(Deserialize)]
pub struct Release {
    pub tag_name: String,
    #[serde(with = "rfc3339")]
    pub published_at: i64,
    /// What changed, in Markdown.
    pub body: Option<String>,
    pub assets: Vec<Asset>,
}

#[derive(Deserialize)]
pub struct Asset {
    pub name: String,
    /// Where anyone downloads it.
    pub browser_download_url: String,
    pub size: u64,
}

#[derive(Deserialize)]
pub struct Repository {
    pub stargazers_count: u32,
    pub homepage: Option<String>,
    pub license: Option<License>,
}

#[derive(Deserialize)]
pub struct License {
    pub spdx_id: Option<String>,
}

impl GitHub {
    pub fn new(base: impl Into<String>) -> Self {
        let agent = ureq::Agent::config_builder()
            .tls_config(crate::tls::ureq())
            .http_status_as_error(false)
            .timeout_connect(Some(Duration::from_secs(30)))
            .timeout_per_read(Some(Duration::from_secs(60)))
            .build()
            .into();
        GitHub { base: base.into(), agent, kept: Mutex::default() }
    }

    /// The latest release of `repo` now: one just published is what its author wants installed.
    pub fn release(&self, repo: &PluginId) -> Result<Release, ApiError> {
        let mut res = self.get(&format!("{}/repos/{}/releases/latest", self.base, repo.as_str()), JSON)?;
        json(&res.body_mut().read_to_vec().map_err(|e| unreachable(&e))?)
    }

    pub fn repository(&self, repo: &PluginId) -> Result<Repository, ApiError> {
        json(&self.kept(&format!("/repos/{}", repo.as_str()), JSON)?)
    }

    /// The community list.
    pub fn listed(&self) -> Result<Arc<[u8]>, ApiError> {
        self.kept(&format!("/repos/{LIST}/contents/plugins.json"), RAW)
    }

    /// The blocklist now: a version added to it is not to be installed from then on.
    pub fn blocklist(&self) -> Result<Vec<u8>, ApiError> {
        let mut res = self.get(&format!("{}/repos/{LIST}/contents/blocked.json", self.base), RAW)?;
        res.body_mut().read_to_vec().map_err(|e| unreachable(&e))
    }

    /// `asset`, no bigger than any file is.
    pub fn download(&self, asset: &Asset) -> Result<Vec<u8>, ApiError> {
        if asset.size > u64::from(MAX_FILE_SIZE) {
            return Err(ApiError::too_large());
        }
        let mut body = self.get(&asset.browser_download_url, "application/octet-stream")?.into_body();
        let mut bytes = Vec::new();
        body.as_reader().take(u64::from(MAX_FILE_SIZE) + 1).read_to_end(&mut bytes).map_err(|e| unreachable(&e))?;
        if bytes.len() > MAX_FILE_SIZE as usize {
            return Err(ApiError::too_large());
        }
        Ok(bytes)
    }

    /// What GitHub answered to `path` within the last day, or answers now.
    fn kept(&self, path: &str, accept: &str) -> Result<Arc<[u8]>, ApiError> {
        if let Some(kept) = self.kept.lock().unwrap_or_else(PoisonError::into_inner).get(path)
            && kept.at.elapsed() < A_DAY
        {
            return Ok(kept.body.clone());
        }
        let mut res = self.get(&format!("{}{path}", self.base), accept)?;
        let body: Arc<[u8]> = res.body_mut().read_to_vec().map_err(|e| unreachable(&e))?.into();
        self.kept.lock().unwrap_or_else(PoisonError::into_inner).insert(path.to_owned(), Answer { at: Instant::now(), body: body.clone() });
        Ok(body)
    }

    fn get(&self, url: &str, accept: &str) -> Result<ureq::http::Response<ureq::Body>, ApiError> {
        let res = self
            .agent
            .get(url)
            .header("Accept", accept)
            .header("X-GitHub-Api-Version", "2022-11-28")
            .call()
            .map_err(|e| unreachable(&e))?;
        let status = res.status().as_u16();
        if matches!(status, 403 | 429)
            && let Some(minutes) = limited(res.headers())
        {
            return Err(ApiError::upstream(tr!("GitHub 访问次数已达上限，请 {{count}} 分钟后重试", count = minutes)));
        }
        match status {
            200..=299 => Ok(res),
            404 => Err(ApiError::not_found(tr!("GitHub 上无此仓库，或该仓库尚未发布版本"))),
            status => Err(ApiError::upstream(tr!("GitHub 出错（{{status}}）", status = status))),
        }
    }
}

/// When GitHub turned a call away for having had all it allows this hour, in how many minutes it allows more: by
/// its own clock, which the server's may be off from.
fn limited(headers: &ureq::http::HeaderMap) -> Option<i64> {
    let header = |name| headers.get(name).and_then(|v| v.to_str().ok());
    if header("x-ratelimit-remaining")? != "0" {
        return None;
    }
    let reset: i64 = header("x-ratelimit-reset")?.parse().ok()?;
    let now = jiff::fmt::rfc2822::DateTimeParser::new().parse_timestamp(header("date")?).ok()?;
    Some((reset - now.as_second() + 59).div_euclid(60).max(1))
}

fn unreachable(e: &dyn std::fmt::Display) -> ApiError {
    ApiError::upstream(tr!("无法连接 GitHub：{{e}}", e = e.to_string()))
}

fn json<T: DeserializeOwned>(body: &[u8]) -> Result<T, ApiError> {
    serde_json::from_slice(body).map_err(|e| ApiError::upstream(tr!("无法解析 GitHub 的响应：{{e}}", e = e.to_string())))
}

/// A time GitHub writes, `2026-12-10T08:00:00Z`, in milliseconds.
mod rfc3339 {
    use serde::{Deserialize, Deserializer};

    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<i64, D::Error> {
        let at: jiff::Timestamp = String::deserialize(d)?.parse().map_err(serde::de::Error::custom)?;
        Ok(at.as_millisecond())
    }
}
