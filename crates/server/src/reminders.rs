//! The user's reminders and daily digests as the web app hands them to the device, for the Android app to
//! fetch before it shows one: what changed elsewhere meanwhile counts (docs/android/reminders.md#弹出前先取最新的).

use axum::Json;
use axum::extract::State;
use jiff::{Timestamp, civil, tz};
use nexttodo_core::board::{Board, Now};
use nexttodo_core::model::{BuiltIn, Date, Time, TimeZone};
use nexttodo_core::reminders::{self, DeviceDigests, DeviceReminder, Telling, Zone};
use nexttodo_core::tr;
use serde::{Deserialize, Serialize};

use crate::auth::Auth;
use crate::error::ApiError;
use crate::tools::typed::local_millis;
use crate::{AppState, store};

const QUARTER: i64 = 15 * 60_000;

/// A time zone of the database here, or one so far from UTC all year.
pub(crate) struct Local(tz::TimeZone);

impl Local {
    /// The zone of IANA name `name`; none for one not known here.
    pub(crate) fn named(name: &str) -> Option<Local> {
        #[cfg(target_os = "android")]
        return ANDROID_ZONES.as_ref()?.get(name).ok().map(Local);
        #[cfg(not(target_os = "android"))]
        tz::TimeZone::get(name).ok().map(Local)
    }

    /// Where the user is, whose day and time were `b`'s at moment `now`, or a little before: in the account's zone where
    /// it is as far from UTC then, as it is at other times of the year too; else so far all year. None without a
    /// time, or where it is nowhere so.
    pub(crate) fn of(b: &Board, now: i64) -> Option<Local> {
        let clock = b.now();
        // Zones are whole quarters of an hour from UTC: what is left over is the time the request took to come.
        let ahead = local_millis(&clock.today, clock.time.as_ref()?) - now;
        let ahead = (ahead + QUARTER / 2).div_euclid(QUARTER) * QUARTER / 1000;
        let ahead = tz::Offset::from_seconds(i32::try_from(ahead).ok()?).ok()?;
        let at = Timestamp::from_millisecond(now).ok()?;
        let there = b.prefs().zone().and_then(|zone| Local::named(zone.as_str()));
        Some(there.filter(|there| there.0.to_offset(at) == ahead).unwrap_or_else(|| Local(tz::TimeZone::fixed(ahead))))
    }

    /// As `of`, or in UTC where that is none.
    pub(crate) fn of_or_utc(b: &Board, now: i64) -> Local {
        Local::of(b, now).unwrap_or(Local(tz::TimeZone::UTC))
    }

    /// The day it is at moment `ms`.
    pub(crate) fn day(&self, ms: i64) -> Date {
        self.clock(ms).map_or_else(|| Date::utc(ms), |(day, _)| day)
    }

    /// The moment it is on `date` what the clock reads at moment `ms`, to the millisecond; none out of range.
    pub(crate) fn same_time(&self, date: &Date, ms: i64) -> Option<i64> {
        let time = self.0.to_datetime(Timestamp::from_millisecond(ms).ok()?).time();
        self.at(date, time)
    }

    fn at(&self, date: &Date, time: civil::Time) -> Option<i64> {
        let date: civil::Date = date.as_str().parse().expect("YYYY-MM-DD");
        self.0.to_timestamp(date.to_datetime(time)).ok().map(Timestamp::as_millisecond)
    }

    /// The date and time it is at moment `ms`; none before the first date there is.
    pub(crate) fn clock(&self, ms: i64) -> Option<(Date, Time)> {
        let at = self.0.to_datetime(Timestamp::from_millisecond(ms).ok()?);
        let date = Date::try_from(format!("{:04}-{:02}-{:02}", at.year(), at.month(), at.day())).ok()?;
        Some((date, Time::try_from(format!("{:02}:{:02}", at.hour(), at.minute())).expect("HH:MM")))
    }
}

/// The day and time it is at `ms` in `zone`, one of the account's (`Prefs::zone`); none in one not known here.
pub(crate) fn now_in(zone: Option<&TimeZone>, ms: i64) -> Option<Now> {
    Local::named(zone?.as_str())?.now(ms)
}

/// Android's time zones, where its C library looks for them, those updated first: jiff looks only where
/// systems before Android 10 keep them.
#[cfg(target_os = "android")]
static ANDROID_ZONES: std::sync::LazyLock<Option<tz::TimeZoneDatabase>> = std::sync::LazyLock::new(|| {
    ["/data/misc/zoneinfo/current/tzdata", "/apex/com.android.tzdata/etc/tz/tzdata", "/system/usr/share/zoneinfo/tzdata"]
        .into_iter()
        .find_map(|path| tz::TimeZoneDatabase::from_concatenated_path(path).ok())
});

impl Zone for Local {
    fn moment(&self, date: &Date, time: &Time) -> Option<i64> {
        self.at(date, time.as_str().parse().expect("HH:MM"))
    }

    fn now(&self, ms: i64) -> Option<Now> {
        self.clock(ms).map(|(today, time)| Now { today, time: Some(time) })
    }
}

/// Where the device is, the moment it is there, and how it says its reminders.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Asked {
    zone: String,
    /// Milliseconds since 1970-01-01.
    now: i64,
    telling: Telling,
    /// When the daily digest comes; none while it is off. As it was when the device asked for it to come,
    /// which the daily summary plugin may have turned off for it since.
    digest: Option<Time>,
}

/// What the device takes, with the last change it counts.
#[derive(Serialize)]
pub struct Fetched {
    reminders: Vec<DeviceReminder>,
    digest: DeviceDigests,
    seq: i64,
}

pub async fn device(State(st): State<AppState>, auth: Auth, Json(asked): Json<Asked>) -> Result<Json<Fetched>, ApiError> {
    let there = Local::named(&asked.zone)
        .ok_or_else(|| ApiError::invalid(tr!("时区“{{s}}”不是 IANA 时区名", s = asked.zone), Some("zone".into())))?;
    st.db
        .call(move |c| {
            // One read: the `delete-user` command may write between two (docs/design.md#账号).
            let c = c.transaction()?;
            let seq = store::latest_seq(&c, &auth.user_id)?;
            let snap = store::open(&c, &auth.user_id)?;
            // The zone fixed since the device last heard of it, too (docs/design/dates.md#时区).
            let zone = snap.prefs.fixed_time_zone.as_ref().and_then(|z| Local::named(z.as_str())).unwrap_or(there);
            let now = zone.now(asked.now).ok_or_else(|| ApiError::invalid(tr!("时间超出范围"), Some("now".into())))?;
            let board = Board::new(&snap, now, &auth.user_id);
            // Of a device on the list: the daily summary plugin on for it (docs/design/plugins.md#内置插件).
            let devices = store::session_devices(&c, &auth.token_id)?;
            let summary = BuiltIn::DailySummary.on(&snap.plugins);
            let digest = asked.digest.filter(|_| devices.is_empty() || devices.iter().any(|d| summary.covers(d.id, d.kind)));
            Ok(Fetched {
                reminders: reminders::device_reminders(&board, &zone, asked.telling, asked.now),
                digest: reminders::device_digests(&board, &zone, digest.as_ref(), asked.telling == Telling::Hidden),
                seq,
            })
        })
        .await
        .map(Json)
}
