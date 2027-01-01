//! `nexttodo`: the command line for NextTodo. Each command calls one tool on the server, which does
//! all the work; this only sends the arguments and prints the result. See `docs/agent.md`.

mod args;
#[cfg(windows)]
mod explorer;
mod files;
mod folder_file;
mod mcp;
mod server;

use crate::args::*;
use crate::files::{attach, download, export, ics, import, install};
use crate::mcp::mcp;
use crate::server::{Call, Config, LOCAL, Server, connect, read_config, write_config};
use anyhow::{Context, anyhow, bail};
use clap::{CommandFactory, FromArgMatches};
use nexttodo_core::{i18n, tr};
use serde::Serialize;
use serde_json::{Value, json};
use std::ffi::OsString;
use std::io::{IsTerminal, Read, Write};
use std::path::PathBuf;
use std::process::ExitCode;

/// The release this was built for, which `deploy/build.sh` gives; the crate's own version otherwise.
const VERSION: &str = match option_env!("NEXTTODO_VERSION") {
    Some(v) => v,
    None => env!("CARGO_PKG_VERSION"),
};

/// The skills of this version for agents, by name: using NextTodo, and writing its plugins; `skill install`
/// puts them where agents find them.
const SKILLS: [(&str, &str); 2] = [
    ("nexttodo", include_str!("../../../skills/nexttodo/SKILL.md")),
    ("nexttodo-plugin", include_str!("../../../skills/nexttodo-plugin/SKILL.md")),
];

/// The day and time here, in a tool's arguments: starts come by them, and repeating tasks done move on
/// from the day (docs/agent.md#引用).
fn here(args: &mut Value) {
    let now = chrono::Local::now();
    args["today"] = now.format("%Y-%m-%d").to_string().into();
    args["time"] = now.format("%H:%M").to_string().into();
}

/// What a command was given, as its tool's arguments: an option left out is not sent, and `--no-x` clears `x`.
fn given(args: impl Serialize) -> Value {
    let Value::Object(args) = json!(args) else { unreachable!("a command's arguments are a struct") };
    args.into_iter()
        .filter(|(_, value)| !value.is_null())
        .map(|(key, value)| match key.strip_prefix("no_") {
            Some(cleared) => (cleared.to_owned(), Value::Null),
            None => (key, value),
        })
        .collect()
}

/// What `edit` was given; one task alone under the name servers of earlier versions know.
fn edited(args: EditArgs) -> Value {
    let mut edit = given(&args);
    match &args.tasks[..] {
        [task] => edit["task"] = task.as_str().into(),
        tasks => edit["tasks"] = tasks.into(),
    }
    if args.unstar {
        edit["starred"] = false.into();
    }
    edit
}

/// Calls read tool `name` and prints what it gives.
fn read(name: &str, args: Value, out: &Out) -> anyhow::Result<()> {
    call(name, Call::Read, args, out)
}

/// Calls write tool `name`, which makes one change, and prints what it did.
fn write(name: &str, args: Value, out: &Out) -> anyhow::Result<()> {
    call(name, Call::Write(&out.change()), args, out)
}

fn call(name: &str, kind: Call, mut args: Value, out: &Out) -> anyhow::Result<()> {
    here(&mut args);
    let (server, token) = connect()?;
    let (text, data) = server.tool(name, &token, kind, &args)?;
    if out.json {
        println!("{}", serde_json::to_string_pretty(&data)?);
    } else {
        println!("{}", printable(&text));
    }
    Ok(())
}

fn login(LoginArgs { url, code, name, read_only }: LoginArgs) -> anyhow::Result<()> {
    let url = url.or_else(|| read_config().ok().flatten().map(|c| c.url)).context(tr!("请用 --url 指定服务器地址"))?;
    let config = match code {
        Some(code) => {
            let server = Server::at(&url)?;
            let made = server.post("/api/v1/auth/agent-code", None, &json!({ "code": code, "name": name }))?;
            let token = made["secret"].as_str().ok_or_else(|| anyhow!(tr!("服务器回复中缺少令牌")))?.to_owned();
            Config { url: if server.local { url } else { server.url }, token }
        }
        None if url == LOCAL => bail!(tr!("本机模式须用 --code 指定接入码：在 App 的“设置 → agent 接入”中复制接入指令即可获得")),
        None => password_login(Server::at(&url)?, &name, read_only)?,
    };
    let path = write_config(&config)?;
    println!("{}", printable(&tr!("已登录，令牌“{{name}}”保存在 {{path}}", name = name, path = path.display())));
    println!("{}", tr!("让 agent 学会使用 NextTodo：nexttodo skill install"));
    Ok(())
}

/// Signs in as the user, asking for their username and password, to make a token with.
fn password_login(server: Server, name: &str, read_only: bool) -> anyhow::Result<Config> {
    print!("{}", tr!("用户名："));
    std::io::stdout().flush()?;
    let mut username = String::new();
    std::io::stdin().read_line(&mut username)?;
    let password = if std::io::stdin().is_terminal() {
        rpassword::prompt_password(tr!("密码："))?
    } else {
        let mut line = String::new();
        std::io::stdin().read_line(&mut line)?;
        line.trim_end_matches(['\r', '\n']).to_owned()
    };
    let session = server.post(
        "/api/v1/auth/login",
        None,
        &json!({ "username": username.trim(), "password": password, "device": tr!("nexttodo 命令行") }),
    )?;
    let session = session["secret"].as_str().ok_or_else(|| anyhow!(tr!("服务器回复中缺少会话")))?.to_owned();
    let scope = if read_only { "read" } else { "write" };
    let made = server.post("/api/v1/tokens", Some(&session), &json!({ "name": name, "scope": scope }));
    // The session only existed to make the token.
    server.post("/api/v1/auth/logout", Some(&session), &json!({}))?;
    let token = made?["secret"].as_str().ok_or_else(|| anyhow!(tr!("服务器回复中缺少令牌")))?.to_owned();
    Ok(Config { url: server.url, token })
}

/// Writes the skills into `<dir>/<name>/SKILL.md` for each skill directory: those given, or those of the
/// agents found here.
fn install_skill(dirs: Vec<PathBuf>) -> anyhow::Result<()> {
    let dirs = if dirs.is_empty() {
        let home = std::env::home_dir().context(tr!("无法找到用户主目录"))?;
        let found: Vec<PathBuf> =
            [".claude", ".codex"].iter().map(|agent| home.join(agent)).filter(|a| a.is_dir()).map(|a| a.join("skills")).collect();
        if found.is_empty() {
            bail!(tr!("未找到 ~/.claude 或 ~/.codex，请用 --dir 指定 agent 的 skill 目录"));
        }
        found
    } else {
        dirs
    };
    for dir in dirs {
        for (name, skill) in SKILLS {
            let target = dir.join(name);
            // Linked to a copy kept up to date some other way, such as the repository's.
            if target.is_symlink() {
                println!("{}", printable(&tr!("跳过 {{path}}：它是链接", path = target.display())));
                continue;
            }
            std::fs::create_dir_all(&target).with_context(|| tr!("无法创建 {{path}}", path = target.display()))?;
            let file = target.join("SKILL.md");
            std::fs::write(&file, skill).with_context(|| tr!("无法写入 {{path}}", path = file.display()))?;
            println!("{}", printable(&tr!("已安装到 {{path}}", path = file.display())));
        }
    }
    Ok(())
}

/// What an answer ends with while a skill `skill install` put where agents find it by default is not this
/// version's: to install them again, which this does not do itself (docs/agent.md#skill).
fn skill_reminder() -> Option<String> {
    let home = std::env::home_dir()?;
    let stale = [".claude", ".codex"].iter().any(|agent| {
        SKILLS.iter().any(|(name, skill)| {
            let dir = home.join(agent).join("skills").join(name);
            // A link `install_skill` leaves alone.
            !dir.is_symlink() && std::fs::read_to_string(dir.join("SKILL.md")).is_ok_and(|s| s != *skill)
        })
    });
    stale.then(|| tr!("NextTodo 的 skill 有新版本，运行 nexttodo skill install 更新"))
}

fn plan(file: &PathBuf) -> anyhow::Result<Value> {
    let mut text = String::new();
    if file.as_os_str() == "-" {
        std::io::stdin().read_to_string(&mut text)?;
    } else {
        text = std::fs::read_to_string(file).with_context(|| tr!("无法读取 {{path}}", path = file.display()))?;
    }
    serde_saphyr::from_str(&text).map_err(|e| anyhow!(tr!("计划不是有效的 YAML：{{error}}", error = e)))
}

/// A quick prompt of “AI 整理事项”, written as its name and text: `整理=把标题改清楚`.
fn tidy_prompt(prompt: &str) -> anyhow::Result<Value> {
    let (name, text) = prompt.split_once('=').ok_or_else(|| anyhow!(tr!("快捷指令须写作 名称=内容")))?;
    Ok(json!({ "name": name, "text": text }))
}

/// A saved filter, written as its name and what it picks: folders by path, also those shared with the user
/// (`@alice/装修`), tags, those it leaves out after a `-`, `due:today`, `state:waiting`, `assignee:me`, `idle:30`, and what
/// is a tag only with its `#`: ⭐ for the starred, `direct` for what is right in the folders, `every_tag` for all of the
/// tags, `page` to show it as one.
fn filter(filter: &str) -> anyhow::Result<Value> {
    let (name, picks) = filter.split_once('=').ok_or_else(|| anyhow!(tr!("保存的筛选须写作 名称=条件，如 \"工作早上=/工作,#早上\"")))?;
    let mut filter = json!({ "name": name });
    let mut listed = Vec::new();
    for pick in picks.split(',').map(str::trim).filter(|p| !p.is_empty()) {
        match pick {
            "⭐" | "⭐\u{fe0f}" => filter["starred"] = true.into(),
            "direct" | "page" | "every_tag" => filter[pick] = true.into(),
            _ => match pick.split_once(':') {
                Some((by @ ("due" | "state" | "assignee"), to)) => filter[by] = to.into(),
                Some(("idle", days)) => {
                    filter["idle"] = days.parse::<u16>().map_err(|_| anyhow!(tr!("idle: 后面须是天数，如 idle:30")))?.into()
                }
                _ => listed.push(pick),
            },
        }
    }
    let (except, picks): (Vec<&str>, Vec<&str>) = listed.into_iter().partition(|p| p.starts_with('-'));
    let folder = |p: &&str| p.starts_with(['/', '@']);
    let (folders, tags): (Vec<&str>, Vec<&str>) = picks.into_iter().partition(folder);
    let (except_folders, except_tags): (Vec<&str>, Vec<&str>) = except.iter().map(|p| &p[1..]).partition(folder);
    filter["folders"] = folders.into();
    filter["tags"] = tags.into();
    // Only when given, as those above: servers before them turn down arguments they don't know.
    if !except_folders.is_empty() {
        filter["except_folders"] = except_folders.into();
    }
    if !except_tags.is_empty() {
        filter["except_tags"] = except_tags.into();
    }
    Ok(filter)
}

/// Text for the terminal: control characters, which could clear the screen or fake other output,
/// are shown escaped; line breaks and tabs stay.
fn printable(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        if c.is_control() && !matches!(c, '\n' | '\t') {
            out.extend(c.escape_default());
        } else {
            out.push(c);
        }
    }
    out
}

/// How a command's result is put out, and the change it makes.
struct Out {
    json: bool,
    request_id: Option<String>,
}

impl Out {
    /// The id of the change a write makes: as given, or a new one.
    fn change(&self) -> String {
        self.request_id.clone().unwrap_or_else(|| uuid::Uuid::now_v7().to_string())
    }
}

fn run(cli: Cli) -> anyhow::Result<()> {
    let j = &Out { json: cli.json, request_id: cli.request_id };
    match cli.command {
        Command::Login(args) => login(args),
        Command::Tree => read("tree", json!({}), j),
        Command::Ls(args) => read("list", given(args), j),
        Command::Next(args) => read("next", given(args), j),
        Command::Agenda(args) => read("agenda", given(args), j),
        Command::Recap(args) => read("recap", given(args), j),
        Command::Show(args) => read("show", given(args), j),
        Command::Search(SearchArgs { query, limit }) => read("search", json!({ "query": query.join(" "), "limit": limit }), j),
        Command::Graph(args) => read("graph", given(args), j),
        Command::Log(args) => read("log", given(args), j),
        Command::Jobs => read("jobs", json!({}), j),
        Command::AiNotes(AiNotesArgs { folder, text: None, clear: false }) => read("ai_notes", json!({ "folder": folder }), j),
        Command::AiNotes(AiNotesArgs { folder, text, clear: _ }) => {
            write("set_ai_note", json!({ "folder": folder, "text": text.unwrap_or_default() }), j)
        }
        Command::Devices => read("devices", json!({}), j),
        Command::Plugins => read("plugins", json!({}), j),
        Command::Cards(args) => read("cards", given(args), j),
        Command::Enable(EnableArgs { plugin, mut on }) => {
            let on = if on.len() == 1 { Value::from(on.remove(0)) } else { Value::from(on) };
            write("enable", json!({ "plugin": plugin, "on": on }), j)
        }
        Command::Scope(ScopeArgs { plugin, folders }) => {
            let folders = if folders.is_empty() { Value::Null } else { Value::from(folders) };
            write("scope", json!({ "plugin": plugin, "folders": folders }), j)
        }
        Command::AutoUpdate(AutoUpdateArgs { plugin, state }) => write("auto_update", json!({ "plugin": plugin, "on": state == "on" }), j),
        Command::PluginAi(PluginAiArgs { plugin, ai }) => write("plugin_ai", json!({ "plugin": plugin, "use": ai }), j),
        Command::Install(InstallArgs { from, on }) => install(&from, on, j),
        Command::Rollback(args) => write("rollback", given(args), j),
        Command::Uninstall(args) => write("uninstall", given(args), j),
        Command::PluginRun(PluginRunArgs { plugin, action, args }) => {
            let args: Value = match args {
                Some(a) => serde_json::from_str(&a).map_err(|e| anyhow!(tr!("参数不是有效的 JSON：{{e}}", e = e)))?,
                None => json!({}),
            };
            call("plugin_run", Call::Run, json!({ "plugin": plugin, "action": action, "args": args }), j)
        }
        Command::Device(args) => write("device", given(args), j),
        Command::Lock(args) => write("lock", given(args), j),
        Command::Usage(args) => read("ai_usage", given(args), j),
        Command::Prefs(args) => {
            let mut set = given(&args);
            if let Some(prompts) = args.tidy_prompts {
                set["tidy_prompts"] = prompts.iter().map(|p| tidy_prompt(p)).collect::<Result<_, _>>()?;
            }
            if let Some(filters) = args.filters {
                set["filters"] = filters.iter().map(|f| filter(f)).collect::<Result<_, _>>()?;
            }
            if set == json!({}) { read("prefs", set, j) } else { write("set_prefs", set, j) }
        }
        Command::Sync => read("sync", json!({}), j),
        Command::Add(args) => write("add", given(args), j),
        Command::Edit(args) => write("edit", edited(args), j),
        Command::Reschedule(args) => write("reschedule", given(args), j),
        Command::Done(args) => write("done", given(args), j),
        Command::Drop(args) => write("drop", given(args), j),
        Command::Reopen(args) => write("reopen", given(args), j),
        Command::Skip(args) => write("skip", given(args), j),
        Command::Snooze(args) => write("snooze", given(args), j),
        Command::Pause(args) => write("pause", with_items(given(&args), &args.items), j),
        Command::Resume(ResumeArgs { items }) => write("resume", with_items(json!({}), &items), j),
        Command::Mkdir(args) => write("mkdir", given(args), j),
        Command::Describe(DescribeArgs { folder, description, clear: _ }) => {
            write("describe", json!({ "folder": folder, "description": description.unwrap_or_default() }), j)
        }
        Command::Sort(args) => write("sort", given(args), j),
        Command::Rename(RenameArgs { target, name, attachment: true }) => write("rename", json!({ "attachment": target, "name": name }), j),
        Command::Rename(RenameArgs { target, name, attachment: false }) => write("rename", json!({ "folder": target, "name": name }), j),
        Command::Attach(AttachArgs { task, files, name }) => attach(&task, &files, name, j),
        Command::Detach(args) => write("detach", given(args), j),
        Command::Attachments(args) => read("attachments", given(args), j),
        Command::Download(DownloadArgs { id, output }) => download(&id, output, j.json),
        Command::Export(ExportArgs { file, folder: None, tasks, name: None, keep_done: false }) if tasks.is_empty() => export(file, j.json),
        Command::Export(args) => folder_file::export(args, j.json),
        Command::Import(ImportArgs { file }) => import(&file, j),
        Command::Ics => ics(),
        Command::Mv(MvArgs { items: mut list }) => {
            let to = list.pop().expect("at least two arguments");
            let (tasks, folders) = items(&list);
            write("move", json!({ "tasks": tasks, "folders": folders, "to": to }), j)
        }
        Command::Tags => read("tags", json!({}), j),
        Command::Tag(args) => write("tag", given(args), j),
        Command::Style(args) => write("style", given(args), j),
        Command::Cp(CpArgs { items: mut list, name }) => {
            let to = if list.len() > 1 { list.pop_if(|last| !is_task(last)) } else { None };
            let (tasks, folders) = items(&list);
            let mut args = json!({ "to": to, "name": name });
            match (&tasks[..], &folders[..]) {
                ([], [folder]) => args["folder"] = json!(folder),
                ([_, ..], []) => args["tasks"] = json!(tasks),
                _ => bail!(tr!("一次只能复制几个事项，或一个文件夹")),
            }
            write("copy", args, j)
        }
        Command::Rm(RmArgs { items: list }) => {
            let (tasks, folders) = items(&list);
            write("delete", json!({ "tasks": tasks, "folders": folders }), j)
        }
        Command::Dep { command: Dep::Add { tasks } } => {
            let args = match &tasks[..] {
                [before, after] => json!({ "before": before, "after": after }),
                _ => json!({ "tasks": tasks }),
            };
            write("dep_add", args, j)
        }
        Command::Dep { command: Dep::Rm { before, after } } => write("dep_remove", json!({ "before": before, "after": after }), j),
        Command::Apply(ApplyArgs { file, dry_run }) => write("apply", json!({ "plan": plan(&file)?, "dry_run": dry_run }), j),
        Command::Share(args) => write("share", given(args), j),
        Command::Unshare(args) => write("unshare", given(args), j),
        Command::Undo(args) => write("undo", given(args), j),
        Command::Mcp => mcp(),
        Command::Skill { command: Skill::Install { dir } } => install_skill(dir),
        Command::Skill { command: Skill::Show { name } } => {
            let (_, skill) = SKILLS.iter().find(|(n, _)| *n == name).expect("one of the names clap allows");
            print!("{skill}");
            Ok(())
        }
    }
}

/// The command line's arguments, long options taken with underscores too: `--end_repeat`, as the tools' arguments, and with them
/// the server's errors, are named.
fn parse(line: impl IntoIterator<Item = OsString>) -> Result<Cli, clap::Error> {
    fn also_with_underscores(command: clap::Command) -> clap::Command {
        let args = command.mut_args(|a| match a.get_long().filter(|long| long.contains('-')) {
            Some(long) => {
                let alias = long.replace('-', "_");
                a.alias(alias)
            }
            None => a,
        });
        args.mut_subcommands(also_with_underscores)
    }
    Cli::from_arg_matches(&also_with_underscores(Cli::command()).try_get_matches_from(line)?)
}

fn main() -> ExitCode {
    i18n::speak(i18n::system());
    #[cfg(windows)]
    if std::env::args_os().len() == 1 && explorer::alone() {
        return explorer::explain();
    }
    let code = match parse(std::env::args_os()) {
        // `mcp` says it in its first tool's answer; `skill` is about them.
        Ok(cli) if matches!(cli.command, Command::Mcp | Command::Skill { .. }) => return ran(run(cli)),
        Ok(cli) => ran(run(cli)),
        // Arguments wrong, as an old skill may have them: said as `parse` would, and reminded of it too.
        Err(e) => {
            let _ = e.print();
            ExitCode::from(e.exit_code() as u8)
        }
    };
    if let Some(reminder) = skill_reminder() {
        eprintln!("{reminder}");
    }
    code
}

fn ran(result: anyhow::Result<()>) -> ExitCode {
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{}", tr!("错误：{{message}}", message = printable(&format!("{e:#}"))));
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Servers of earlier versions turn down arguments they don't know, even unset.
    #[test]
    fn only_what_is_given_is_sent() {
        let sent = |line: &str| match parse(line.split(' ').map(Into::into)).unwrap().command {
            Command::Next(args) => given(args),
            Command::Agenda(args) => given(args),
            Command::Recap(args) => given(args),
            Command::Prefs(args) => given(args),
            Command::Tag(args) => given(args),
            Command::Add(args) => given(args),
            Command::Edit(args) => edited(args),
            Command::Done(args) => given(args),
            _ => unreachable!("not among those below"),
        };
        for (line, args) in [
            ("nexttodo next", json!({})),
            ("nexttodo agenda", json!({})),
            ("nexttodo recap --starred", json!({ "starred": true })),
            ("nexttodo prefs --no-language --countdown-all false", json!({ "language": null, "countdown_all": false })),
            ("nexttodo tag a", json!({ "name": "a" })),
            ("nexttodo add a", json!({ "title": "a" })),
            ("nexttodo edit 1 --no-due", json!({ "task": "1", "due": null })),
            ("nexttodo edit 1 2 --tag a", json!({ "tasks": ["1", "2"], "tag": ["a"] })),
            // As the server's errors name it.
            ("nexttodo done 1 --end_repeat", json!({ "tasks": ["1"], "end_repeat": true })),
        ] {
            assert_eq!(sent(line), args, "{line}");
        }
    }
}
