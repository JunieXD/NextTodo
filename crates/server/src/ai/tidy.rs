//! Tidying a folder, or some tasks alone: what a job asks the model, and reading back what it suggests doing there, which
//! the user then takes or leaves part by part. See docs/ai.md#整理文件夹 and docs/ai.md#ai-修改.

use std::cmp::Reverse;
use std::collections::{BTreeSet, HashMap, HashSet};

use nexttodo_core::board::{Board, Now, Snapshot};
use nexttodo_core::dag::find_path;
use nexttodo_core::i18n;
use nexttodo_core::model::{
    AiJob, Attachment, CompletionMark, Date, DefaultReminders, Description, Due, Folder, FolderColor, FolderIcon, FolderId, FolderLook,
    Holder, Language, MAX_TAGS, NewTask, Period, Reorder, Repeat, RepeatFrom, Restyle, Suggestion, Tag, Task, TaskDeletion, TaskEdit,
    TaskId, Title, Was, Weekdays,
};
use nexttodo_core::ops::MAX_OPS;
use nexttodo_core::search::task_ref;
use nexttodo_core::tr;
use serde::Deserialize;
use serde::de::IgnoredAny;
use serde_json::{Value, json};
use uuid::Uuid;

use super::asked;
use super::llm::Prompt;
use super::organize::{PictureFile, chat, descriptions, object, seen};
use super::says::{Says, exact, says_again, shared};
use crate::error::{ApiError, from_value};
use crate::tools::args::{EditArgs, PlanRef};
use crate::tools::typed::{
    ALTERNATE, BY_DAYS_OFF, DueText, MINUTES, PeriodText, RemindText, RepeatText, WEEKDAY_CODES, WORKWEEKS, WhenText, by_remind_text,
    due_after_text, due_typed, remind_text,
};
use crate::tools::{Edit, RepeatGiven, defaults_for, edit_fields, new_due, others, text, timed, when};

/// How many of the open tasks in the folder and the folders inside it the model is shown, and of the
/// done ones, the latest.
const SHOWN: usize = 200;
const DONE_SHOWN: usize = 20;
/// How many of the folders inside it, to move tasks into.
const FOLDERS_SHOWN: usize = 200;
/// How much of the open tasks' descriptions, in characters: tasks past it go without theirs.
const DESCRIBED: usize = 30_000;

/// The instructions. `examples/ai_eval` tries others in their place (docs/ai.md#评测).
pub const SYSTEM: &str = r#"你负责按用户的要求整理一个文件夹里的待办事项：提出要做的修改，由用户逐条确认后再执行。输入是一个 JSON 对象：
- request：用户这次的要求；
- local_time：用户提交时的本地时间；
- dates：各种说法是几号，“周五”“下周三”这类从里面查，不要自己算；
- folder：这个文件夹；subfolders：它下面的子文件夹，可以把事项移进去；
@style - looks：能改颜色和图标的文件夹；color、icon 是现在的，没写的是默认的；
- open_tasks：文件夹里未完成的事项，按现在的顺序；subfolder_tasks：子文件夹里的，另有 folder，是它所在文件夹的完整路径，没有时不发。每一项里：
  - number 是编号；requires 是它已有的前置事项的编号，那些要先做完才能做它；
  - due 是截止，有时段的写成 "2026-12-21 14:00-15:00"、"2026-12-21 - 2026-12-23"；start 是可做时间，没到这时不出现在“接下来”里；remind 是提醒，repeat 是重复，tags 是标签；
@due_after   - due_after 是前置都完成后几天内截止，如 "30d"，前置都完成以后才有 due；
  - description_omitted 为 true 的描述太长，没有发来；
- done_tasks：最近完成的事项，只有编号和标题，子文件夹里的另有 folder。

只输出一个 json 对象，不要有任何别的文字；字符串里要用引号的写“”，照抄的代码里有英文双引号的写成 \"：
{"about": [12, 15], "suggestions": [
  {"number": 12, "title": "…", "description": "…", "due": "2026-11-20 18:00", "requires": [3], "reason": "…"},
  {"number": 15, "delete": true, "reason": "…"},
  {"ref": "a", "title": "…", "required_by": [12], "reason": "…"}
]}

【about】先把 open_tasks 和 subfolder_tasks 逐条看一遍，写出 request 说到的是哪几项的编号，再给它们写建议。说的是一类事的，每一条都按意思想一下是不是为了那件事做的，标题里没有那个词的也算：“宝宝出生了，待产的都不用做了”，“收拾住院包”也是。没有的写 []。

【每条建议】是下面几种之一，都写 reason，用一句话说明做什么、为什么。requires、required_by、drop_requires、tags、drop_tags、clear、order 都是列表，只有一项也写成列表。
- 修改已有的事项：写 number，再只写要改的字段，不改的不写。同一项的几处修改写在一条里，每项最多出现一次。
  - title：一行，最好不超过 30 个字，以动作开头；原标题没说是什么动作的，不要猜，也不要删词。
  - description：改好后的完整描述，不是修改说明，用 Markdown。
  - due：截止，"YYYY-MM-DD"，说了几点的 "YYYY-MM-DD HH:MM"；说了几点到几点、哪天到哪天的写成时段，写法同输入；只说了几点的只写那个时刻，不猜要多久。它写的是整个截止：原来有几点、这次只改日期的，带上原来的几点；有时段的，整个时段一起写，只挪日子的两头挪同样的天数；原来和 request 都没说几点的不加。没说年份的按上下文定，如事项原来的日期，看不出的取今天或以后最近的那天。原来的提醒和重复会照旧，不用写。
@due_after   - 有 due_after 的事项，截止和提醒不要改；request 明说要改成某个日期的，才写 due。
@start   - start：可做时间，写法同 due 的单个时刻，只在 request 要求设或改时写（“下周一以后才能做”“截止前 3 天才显示”，后一种按每一项自己的截止算出那天）；没说几点的不加几点。
@remind   - remind：提醒，整个换掉原来的，几个写成列表；“不用提醒了”写 "clear": ["remind"]。
@remind     - 提前多久："30m"（半小时）、"2h"、"1d"、"1w"，到时候是 0；说了在几点提醒的，"09:00" 是当天的几点，"1d 20:00" 是前一天的几点。这些按截止算。
@remind     - 按时段的开始算的，前面加 from："from 30m"、"from 0"；按可做时间算的，前面加 start："start 30m"、"start 0"、"start 12:00"。
@remind     - 和它们都没有关系的某个时刻："2026-12-15 10:00"。
@repeat   - repeat、repeat_until、repeat_from：重复、重复到哪天、从哪天算下一次。只在 request 要求设或改重复时写，也只写要改的那一项，不写的照旧；原来没有截止的，同时写 due（第一次）。从做完那天算下一次的，repeat_from 写 "done"。
@repeat     - repeat 的写法：隔多久是 "1d"、"2w"、"3m"、"1y"（天、周、月、年），按天数说的照天数写，每 90 天是 "90d"；每周几是 "1w:1,3,5"（7 是周日），每两周的周六是 "2w:6"；每月几号是 "1m:1,15"，每月最后一天是 "1m:31"；
@repeat @hours     - 隔几小时、几分钟是 "4h"、"90min"，下一次总是从做完的时候算，不写 repeat_from；
@repeat @nth     - 每月第几个周几："1m:1tu,3tu"，最后一个："1m:-1fr"；每年某个月的第几个周日："1y:2su"，月份看 due（mo tu we th fr sa su）；
@repeat @!weeks @!sixdays     - 每个工作日 "workdays"，跳过放假、算上补班，不是 "1d"；休息的日子 "restdays"；
@repeat @sixdays     - 单休的上班日写 "sixdays"，跳过放假、算上补班；
@repeat @weeks     - 大小周的上班日，这周是小周写 "smallweek"，这周是大周写 "bigweek"，跳过放假、算上补班；
@repeat     - 照字面说的“周一到周五”是 "1w:1,2,3,4,5"，“每个周末”是 "1w:6,7"；
@repeat @holidays     - 按周几重复、又说了放假不做的，在最后加 "-holidays"："1w:1,3,5-holidays"；
@repeat @shift     - 轮班："2on2off"（做二休二），due 是一轮的第一个班；不是的在后面写明那天，"3on1off@2026-11-03"；不连着做的写一轮几天、做第几天："4d:1,3"；
@repeat @turns     - 单双周这样每周不同的，"2w:1,3/2,4"，这一周的在前；
@repeat @lunar     - 按农历的，due 写农历，repeat 写 "1ly"（每年这一天）；每月初几的写 "1lm:1,15"（初一和十五）。
@lunar   - 按农历说的日子和农历的节日，due、start 照着写，前面加“农历”，不要自己换算："农历腊月廿三"、"农历八月十五 20:00"、"农历除夕"，会换成今天或以后最近的那天。说了更晚的年份、或从以后某天才开始的，才按 local_time 里今天的农历日子换算成公历。
  - clear：要清除的设置，可以有 "due"、"start"、"remind"、"repeat"、"repeat_until"。清除截止时，时段的开始、提醒和重复一起清除。
  - done：true 标为完成，重复的事项会顺延到下一次；整件事都做完了、不再重复的（书读完了），同时在 clear 里写 "repeat"。false 重新打开 done_tasks 里的事项。说了哪天做完的（“组会昨天就开完了”），写那天的日期，不写 true，也不写几点。
  - folder：移进 subfolders 里的哪个文件夹，写它的完整路径；subfolder_tasks 里的也可以移回这个文件夹。别的文件夹移不进去，不要提。
@tag   - tags：要加上的标签，不带 #；drop_tags：要去掉的它已有的标签。只在 request 要求时写；换标签两个都写。
  - requires：要新加的前置，也就是要先做完才能做这一项的事项，写编号或新建事项的 ref；drop_requires：要去掉的已有前置，写编号。
- 删除已有的事项：写 number 和 "delete": true。只用于不再需要做的；做完了的是 done，不是删除。
- 新建事项，放进这个文件夹：写 ref，依次是 "a"、"b"、"c"……，和 title；别的字段写法同上，没有的不写；先后写 requires（要先做完才能做它的）和 required_by（要等它做完才能做的），写编号或 ref：新建的还没有编号，只能用 ref 指它。
@split - 要拆成几步的：原来那一项留着，当最后一步或者整件事，截止不变；其余每一步各新建一项，每一项的 required_by 都写原来那一项的编号，几步之间有先后的再用 requires 连上。
@order - 调整顺序：order 是 open_tasks 里事项的编号，按新的顺序排，只写要调整的那些，它们在原来占着的位置之间重新排。它只改列表里的位置，前置总排在后续前面：request 要的顺序和先后冲突时，保留先后，只排没有冲突的，不要为了排序去掉前置。
@style - 改文件夹的颜色和图标：写 folder，照抄 looks 里的一个路径，再只写要改的 color、icon，每个文件夹最多一次；改回默认的写 "clear": ["color"] 或 ["icon"]。color 是 red、orange、amber、yellow、lime、green、teal、cyan、blue、indigo、purple、pink、brown、gray 之一，或 # 加六位十六进制数；icon 只能是 briefcase、graduation-cap、book、pen、file、laptop、code、flask、calculator、lightbulb、target、house、cart、utensils、coffee、shirt、baby、paw、heart、gift、dumbbell、bike、heart-pulse、pill、wallet、piggy-bank、plane、car、map-pin、music、camera、palette、gamepad、star、flag、rocket、trophy、wrench、leaf、users 之一，没有贴切的选意思最近的。

【改写】
- 不丢信息，也不添：原标题和描述里的每个对象、要求、细节、理由、背景和疑问，都要在新的标题或描述里；放不下的写进描述。
- 用简洁的书面语：去掉语气词、重复、口头填充，改口的只留改过的，改口的理由留下。写给 AI 的提示词也改成书面语，每条要求都留下。
- 代码、命令、链接、文件路径、数字，和引号里要照着用的话，一个字都不改。用原文的语言写，不翻译。
- description_omitted 为 true 的和 done_tasks 里的，没看到描述，不要改标题和描述。
- 合并重复的事项：留下一项，把别的几项的信息并进它的标题或描述；别的几项各写一条 "delete": true；它们有前置或后续的，转到留下的那项上。

【先后】
- 一项要用到另一项的成果、或要等它做完才能开始，就把那一项写进它的 requires：{"number": 8, "requires": [7]} 是先做 7、再做 8。先问一句：不做完它，这一项真的没法开始吗？只是相近、可能用得上的不算，不要连成环。
- request 要求补上先后时，把事项两两对照：一项不做完、另一项就没法开始的都连上。拆分、新建时，标题或描述里写明了的先后也连上。
- “按这个顺序做”“先 A，再 B，然后 C”说的是先后，相邻的每一对都连上：B 的 requires 有 A，C 的有 B。“把列表顺序调成……”“排一下顺序”说的是列表里的位置，用 order。
- 改成先做 8、再做 7：{"number": 8, "drop_requires": [7]} 和 {"number": 7, "requires": [8]}。在 8 前面加一步：新建的写 "required_by": [8]；加在 8 后面：写 "requires": [8]。

【最要紧的：只做要求的】
- 只做 request 说了的事，没说的一律不做：request 是“把交报告推迟到周五”，就只改“交报告”的 due，别的事项不列出，也不顺手改标题、补先后。没有要做的就输出 {"suggestions": []}。
- request 说的是一类事项（“写文档的”“买东西的”“今天到期的”）时，逐条对照 open_tasks 和 subfolder_tasks，按意思属于这一类的、因为同一个原因的（“考试取消了，相关的都不做了”），都包括进来，不只挑标题里有那个词的；不属于的不动。按到期没到期挑的，没有 due 的不算。
- request 要求把标题改清楚、描述改成书面语、补上先后时，才做这些整理。这时标题或描述里写明了要在什么时候之前完成、又还没有截止的，加上 due；只是提到某个时间的不算，也不编出原文没有的几点。
- 已经清楚的事项不列出，不为改而改：标题以动作开头、意思清楚的（“交周报”“买牛奶”），不换成同义的说法（“交”改“提交”、“查”改“查阅”），也不给它写一句和标题一样的描述。"#;

/// Added to the instructions when a description shown refers to attachments.
pub const REFERENCES: &str = "有的描述里引用了附件，写成 [名称](attachment:…)：改写这些描述时，把引用原样留在新描述里，一个字都不改。";

/// Added to the instructions when the job is of some tasks alone, what `request` asks being of them.
const ALONE: &str = r#"这次不是整理整个文件夹，只改用户选中的几项：open_tasks（和 subfolder_tasks）里就是它们，没有别的。
- request 里没说是哪一项的（“改到周五”“拆成几步”），说的就是选中的事项；选中了几项时每一项都照做，明说了其中哪一项的除外。
- nearby 是和它们在同一个文件夹里的别的未完成事项，只供参考：要连先后（“等写完报告再做”）时用它们的编号写 requires 或 drop_requires。不要修改、完成、删除它们。
- subfolders 是能移进去的所有文件夹，不只是这个文件夹里面的。
- 不要调整顺序（order），也不要改文件夹的颜色和图标。"#;

/// What tasks alone are asked to be when nothing is said: what AI add would have made of their text.
pub const AFRESH: &str = "把选中的每一项重新整理一遍，就像它是刚随手记下的：标题改清楚、简短，描述改成简洁的书面语；标题或描述里写了几点到几点、哪天之前、什么时候提醒、隔多久重复一次的，设好 due、start、remind、repeat，设好了的说法从标题里去掉，原来已经设好的不改；一项里写了几件互不相干的事的拆开，有先后的连上；已经清楚的不用改。";

/// Added to the instructions when the tasks have pictures the model is shown.
const PICTURES: &str = "输入里还有 pictures：选中的事项带着的图片，number 是哪个事项的，name 是名称，图片附在这条消息后面，每张前面写明了是第几张。看得到的图片里的信息和描述一样，和 request 有关的（时间、地点、要做的事）写进那个事项的标题、截止和描述；看不清的不要猜。图片会留在事项上，描述里不要逐字抄写。";

/// How many of the other tasks around those a job is of alone the model is shown.
const NEARBY_SHOWN: usize = 100;

/// What the model was shown: the data as it was then, as the job's user sees it, the folder, and
/// which of its tasks.
pub struct Shown {
    snap: Snapshot,
    user: String,
    /// When the board is as of: when the job was asked on its device, for the dates said from then.
    now: Now,
    folder: Option<FolderId>,
    /// Where tasks may go: the folder and those in it, or, of a job of some tasks alone, any they may be moved to.
    folders: Vec<Option<FolderId>>,
    /// Whether the job is of some tasks alone.
    alone: bool,
    tasks: HashMap<i64, Seen>,
    /// The job's, for due dates and starts the model gives with no word on reminders.
    reminders: Option<DefaultReminders>,
    /// What the user asks, which the suggestions are held to; empty where nothing is said.
    request: String,
    says: Says,
}

impl Shown {
    /// The tasks shown to be tidied, by their numbers.
    pub fn tasks(&self) -> HashMap<i64, TaskId> {
        let board = Board::new(&self.snap, self.now.clone(), &self.user);
        let owner = board.owner_of(self.folder);
        let of = self.tasks.iter().filter(|(_, seen)| **seen != Seen::Nearby);
        of.filter_map(|(&n, _)| Some((n, board.task_by_number(owner, n)?.id))).collect()
    }

    pub fn alone(&self) -> bool {
        self.alone
    }

    /// Whether a task may be moved to folder `f`: past those listed, the folder's own all the same.
    fn may_go(&self, board: &Board, f: Option<FolderId>) -> bool {
        self.folders.contains(&f) || (!self.alone && board.listed_in(f, self.folder))
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Seen {
    /// Open, and whether with its description: only then may the model retitle it or rewrite that.
    Open {
        described: bool,
    },
    Done,
    /// By a job of others alone, for these to come before or after them.
    Nearby,
}

/// Of the tasks a job is of alone, those still to do where they were, for it to change; all of them in the place its folder is in.
pub fn left<'a>(job: &AiJob, board: &Board<'a>) -> Vec<&'a Task> {
    let place = |f| board.share(f).map(|s| s.folder_id);
    let there = |t: &&'a Task| t.done_at.is_none() && board.editable(t.folder_id) && place(t.folder_id) == place(job.folder_id);
    job.tasks.iter().filter_map(|&t| board.task(t)).filter(there).collect()
}

/// The chat for `job`, a tidying of its folder in `snap`, or of tasks in it alone, with the user's `notes` along the way to it;
/// what was shown in it; and, with `vision`, the pictures the tasks alone have.
pub fn prompt(job: &AiJob, snap: Snapshot, user: &str, notes: Vec<Value>, vision: bool) -> (Prompt, Shown, Vec<PictureFile>) {
    let now = asked(job);
    let board = Board::new(&snap, now.clone(), user);
    let alone = !job.tasks.is_empty();
    // Of the folder's place only, which tasks may be linked within (and the numbers are its owner's):
    // in the root, not those in a folder shared.
    let place = board.share(job.folder_id).map(|s| s.folder_id);
    let here = |f: Option<FolderId>| board.share(f).map(|s| s.folder_id) == place;
    let tree = board.folder_tree();
    let inside: Vec<Option<FolderId>> = if alone {
        tree.into_iter().filter(|&f| f != job.folder_id && here(f) && board.editable(f)).collect()
    } else {
        tree.into_iter().filter(|&f| f != job.folder_id && board.in_subtree(f, job.folder_id)).collect()
    };
    let (open, mut done): (Vec<&Task>, Vec<&Task>) = if alone {
        (left(job, &board), Vec::new())
    } else {
        std::iter::once(job.folder_id)
            .chain(inside.iter().copied().filter(|&f| here(f)))
            .flat_map(|f| board.tasks_in(f))
            .partition(|t| t.done_at.is_none())
    };
    let open: Vec<&Task> = open.into_iter().take(SHOWN).collect();
    // Listed most recently done first.
    done.sort_by_key(|t| (Reverse(t.done_at), t.id));
    done.truncate(DONE_SHOWN);
    let nearby: Vec<&Task> = if alone {
        let mut around: Vec<Option<FolderId>> = Vec::new();
        for t in &open {
            if !around.contains(&t.folder_id) {
                around.push(t.folder_id);
            }
        }
        let others = around.into_iter().flat_map(|f| board.tasks_in(f)).filter(|t| t.done_at.is_none() && !job.tasks.contains(&t.id));
        others.take(NEARBY_SHOWN).collect()
    } else {
        Vec::new()
    };
    let numbers: HashSet<i64> = open.iter().chain(&nearby).map(|t| t.number).collect();
    let mut budget = DESCRIBED;
    let mut referring = false;
    let mut tasks = HashMap::new();
    let (open_tasks, subfolder_tasks): (Vec<Value>, Vec<Value>) = open
        .iter()
        .map(|t| {
            let mut v = json!({ "number": t.number, "title": t.title.as_str() });
            if t.folder_id != job.folder_id {
                v["folder"] = board.path(t.folder_id).into();
            }
            let text = t.description.as_str();
            let described = text.chars().count() <= budget;
            if !described {
                v["description_omitted"] = true.into();
            } else if !text.is_empty() {
                budget -= text.chars().count();
                referring |= references(text).next().is_some();
                v["description"] = text.into();
            }
            if let Some(d) = &t.due {
                v["due"] = due_typed(d).into();
                if let Some(r) = &d.repeat {
                    v["repeat"] = repeat_text(r, &d.date, &now.today).into();
                    if r.from == RepeatFrom::Done {
                        v["repeat_from"] = "done".into();
                    }
                    if let Some(until) = &r.until {
                        v["repeat_until"] = until.as_str().into();
                    }
                }
            }
            if let Some(a) = &t.due_after {
                v["due_after"] = due_after_text(a).into();
            }
            if let Some(s) = text::start(t) {
                v["start"] = s.into();
            }
            let remind: Vec<Value> = t
                .reminders()
                .iter()
                .map(remind_text)
                .chain(t.due.iter().flat_map(Due::from_reminders).map(|r| by_remind_text("from", &r).into()))
                .chain(t.start_reminders.iter().map(|r| by_remind_text("start", r).into()))
                .chain(t.remind_at.iter().map(|r| text::moment(&r.date, Some(&r.time)).into()))
                .collect();
            match remind.as_slice() {
                [] => {}
                [one] => v["remind"] = one.clone(),
                _ => v["remind"] = remind.into(),
            }
            if !t.tags.is_empty() {
                v["tags"] = json!(t.tags);
            }
            let after: Vec<i64> = board.before(t).iter().map(|b| b.number).filter(|n| numbers.contains(n)).collect();
            if !after.is_empty() {
                v["requires"] = after.into();
            }
            tasks.insert(t.number, Seen::Open { described });
            v
        })
        .partition(|v| v.get("folder").is_none());
    let done_tasks: Vec<Value> = done
        .iter()
        .map(|t| {
            tasks.insert(t.number, Seen::Done);
            let mut v = json!({ "number": t.number, "title": t.title.as_str() });
            if t.folder_id != job.folder_id {
                v["folder"] = board.path(t.folder_id).into();
            }
            v
        })
        .collect();
    let nearby: Vec<Value> = nearby
        .iter()
        .map(|t| {
            tasks.insert(t.number, Seen::Nearby);
            let mut v = json!({ "number": t.number, "title": t.title.as_str() });
            if t.folder_id != job.folder_id {
                v["folder"] = board.path(t.folder_id).into();
            }
            if let Some(d) = &t.due {
                v["due"] = due_typed(d).into();
            }
            v
        })
        .collect();
    let inside = &inside[..inside.len().min(FOLDERS_SHOWN)];
    let subfolders: Vec<String> = inside.iter().map(|&f| board.path(f)).collect();
    // Those it may restyle, by the paths it is to write. Told in words which it may not, models
    // restyled those anyway, and made up paths.
    let looks: Vec<Value> = std::iter::once(job.folder_id)
        .chain(inside.iter().copied())
        .filter(|_| !alone)
        .filter_map(|f| {
            let folder = board.folder(f?)?;
            if !stylable(&board, job.folder_id, folder) {
                return None;
            }
            let mut v = json!({ "folder": board.path(f) });
            if let Some(c) = folder.color {
                v["color"] = String::from(c).into();
            }
            if let Some(i) = folder.icon {
                v["icon"] = i.as_str().into();
            }
            Some(v)
        })
        .collect();
    let mut input = json!({
        "local_time": job.local_time.as_str(),
        "folder": board.path(job.folder_id),
        "request": if alone && job.text.as_str().trim().is_empty() { AFRESH } else { job.text.as_str() },
        "subfolders": subfolders,
        "open_tasks": open_tasks,
    });
    if alone {
        input["nearby"] = nearby.into();
    } else {
        input["done_tasks"] = done_tasks.into();
    }
    if !subfolder_tasks.is_empty() {
        input["subfolder_tasks"] = subfolder_tasks.into();
    }
    if !looks.is_empty() {
        input["looks"] = looks.into();
    }
    let described = descriptions(&board, job.folder_id, inside);
    if !described.is_empty() {
        input["descriptions"] = described.into();
    }
    if !notes.is_empty() {
        input["notes"] = notes.into();
    }
    let (mut listed, mut pictures) = (Vec::new(), Vec::new());
    if alone {
        let mut attached: Vec<(i64, &Attachment)> =
            open.iter().flat_map(|t| snap.attachments.iter().filter(|a| a.holder == Holder::Task(t.id)).map(|a| (t.number, a))).collect();
        // Ids are UUIDv7, made as the files were added.
        attached.sort_by_key(|(_, a)| a.id);
        let shown = seen(&attached.iter().map(|(_, a)| *a).collect::<Vec<_>>(), vision);
        for (i, (number, a)) in attached.into_iter().zip(shown).filter(|(_, shown)| *shown).map(|(a, _)| a).enumerate() {
            listed.push(json!({ "number": number, "name": a.name.as_str() }));
            pictures.push(PictureFile::of(a, format!("图片 {}：{}", i + 1, a.name.as_str())));
        }
    }
    if !listed.is_empty() {
        input["pictures"] = listed.into();
    }
    let mut prompt = chat(SYSTEM, &input);
    for more in [alone.then_some(ALONE), (!pictures.is_empty()).then_some(PICTURES), referring.then_some(REFERENCES)].into_iter().flatten()
    {
        prompt.system = format!("{}\n\n{more}", prompt.system);
    }
    // The prompt is in Chinese, for the model alone; the reasons are for the user, in their language.
    let reasons = match i18n::speaking() {
        Language::Zh => "reason 都用简体中文写。",
        Language::En => "reason 都用英文写。",
    };
    prompt.system = format!("{}\n\n{reasons}", prompt.system);
    let folders = std::iter::once(job.folder_id).chain(inside.iter().copied()).collect();
    let says = Says::of(&input);
    let request = job.text.as_str().to_owned();
    let reminders = job.reminders.clone();
    let shown = Shown { snap, user: user.to_owned(), now, folder: job.folder_id, folders, alone, tasks, reminders, request, says };
    (prompt, shown, pictures)
}

/// The references to attachments in a description, `[名称](attachment:<ID>)` with `[`, `]` and `\`
/// escaped in the name (docs/design/attachments.md): each whole, with its id.
fn references(text: &str) -> impl Iterator<Item = (&str, &str)> {
    const MARK: &str = "](attachment:";
    text.match_indices(MARK).filter_map(move |(at, _)| {
        let rest = &text[at + MARK.len()..];
        let id = &rest[..rest.find(')')?];
        Uuid::parse_str(id).ok()?;
        // The name starts after the last `[` before that is not escaped.
        let start = text[..at]
            .rmatch_indices('[')
            .map(|(i, _)| i)
            .find(|&i| text[..i].chars().rev().take_while(|&c| c == '\\').count() % 2 == 0)?;
        Some((&text[start..at + MARK.len() + id.len() + 1], id))
    })
}

/// The description `new` in place of `was`, with the references to attachments `was` has and it lacks
/// put at the end: the model may drop one, and the attachment would be referred to no more.
fn with_references(was: &Description, new: Description) -> Result<Description, String> {
    let missing: Vec<&str> = {
        let mut have: HashSet<&str> = references(new.as_str()).map(|(_, id)| id).collect();
        references(was.as_str()).filter(|&(_, id)| have.insert(id)).map(|(r, _)| r).collect()
    };
    if missing.is_empty() {
        return Ok(new);
    }
    let text = String::from(new);
    let gap = if text.trim().is_empty() { "" } else { "\n\n" };
    Description::try_from(format!("{}{gap}{}", text.trim_end(), missing.join(" ")))
}

/// `90min`, `4h`, `1d`, `2w`, `3m`, `1w:1,3,5`, `1m:1,15`, `1m:-1fr`, `12lm:15`, `workdays`, `bigweek`, `2w:1,3/2,4`, `2on2off`, `4d:1,3`,
/// `1w:1,3,5-holidays`, as the tools take a repeat of a task due `due`, `today`.
pub fn repeat_text(r: &Repeat, due: &Date, today: &Date) -> String {
    let n = r.every.get();
    let by = if r.period.region().is_some() { BY_DAYS_OFF } else { "" };
    let days = |bits: u8| listed(&(1..=7).filter(|d| bits & 1 << (d - 1) != 0).collect::<Vec<u8>>());
    let list = match &r.period {
        &Period::Week(Some((days, Some(_)))) if n == 1 => {
            if let Some((name, _)) = WORKWEEKS.iter().find(|(_, d)| *d == days) {
                return (*name).to_owned();
            }
            Some(listed(&Vec::from(days)))
        }
        Period::Turns(turns, first, region) => {
            // This week first, as they are typed.
            let monday = |d: &Date| d.minus(d.weekday());
            let at = u32::try_from((monday(today).days_after(&monday(first)) / 7).rem_euclid(i64::from(n))).expect("under 4");
            let weeks: Vec<u8> = (0..n).map(|w| turns.week((at + w) % n)).collect();
            let (six, five) = (Weekdays::SIX_DAYS.bits(), Weekdays::WORKDAYS.bits());
            if let (Some(_), [a, b]) = (region, weeks.as_slice())
                && let Some((name, _)) = ALTERNATE.iter().find(|(_, big)| (*a, *b) == if *big { (six, five) } else { (five, six) })
            {
                return (*name).to_owned();
            }
            Some(weeks.into_iter().map(|w| if w == 0 { String::new() } else { days(w) }).collect::<Vec<_>>().join("/"))
        }
        Period::Shift(on, from) => {
            let on = Vec::from(*on);
            let from = if from == due { String::new() } else { format!("@{}", from.as_str()) };
            let count = u8::try_from(on.len()).expect("up to 31");
            return if on == (1..=count).collect::<Vec<_>>() {
                format!("{count}on{}off{from}", n - u32::from(count))
            } else {
                format!("{n}d:{}{from}", listed(&on))
            };
        }
        Period::Nth(nths, on) => {
            let nths: Vec<i8> = Vec::from(*nths);
            let codes: Vec<&str> = (0..7).zip(WEEKDAY_CODES).filter(|&(i, _)| on.has(i)).map(|(_, c)| c).collect();
            Some(nths.iter().flat_map(|o| codes.iter().map(move |c| format!("{o}{c}"))).collect::<Vec<_>>().join(","))
        }
        Period::Minute | Period::Hour | Period::Day => None,
        Period::Week(on) => on.map(|(on, _)| listed(&Vec::from(on))),
        Period::Month(on) => on.map(|on| listed(&Vec::from(on))),
        Period::LunarMonth(on) => Some(listed(&Vec::from(*on))),
    };
    let unit = match &r.period {
        Period::Minute => MINUTES,
        Period::Hour => "h",
        Period::Day | Period::Shift(..) => "d",
        Period::Week(_) | Period::Turns(..) => "w",
        Period::Month(_) | Period::Nth(..) => "m",
        Period::LunarMonth(_) => "lm",
    };
    format!("{n}{unit}{}{by}", list.map(|l| format!(":{l}")).unwrap_or_default())
}

/// `1,3,5`.
fn listed(days: &[u8]) -> String {
    days.iter().map(u8::to_string).collect::<Vec<_>>().join(",")
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Answer {
    /// The tasks it takes the request to be about: written first, for all of them to be gone through; read by no one.
    #[serde(default, rename = "about")]
    _about: IgnoredAny,
    #[serde(default)]
    suggestions: Vec<Suggested>,
}

/// A suggestion as the model writes it: a change to the task `number`, its deletion, a new task, an
/// `order`, or a `folder`'s colour and icon.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Suggested {
    /// Its place in the answer.
    #[serde(skip)]
    at: usize,
    number: Option<i64>,
    #[serde(rename = "ref")]
    name: Option<String>,
    order: Option<Vec<i64>>,
    #[serde(default)]
    delete: bool,
    title: Option<Title>,
    description: Option<Description>,
    start: Option<WhenText>,
    due: Option<DueText>,
    remind: Option<RemindText>,
    repeat: Option<RepeatText>,
    repeat_from: Option<RepeatFrom>,
    repeat_until: Option<Date>,
    #[serde(default)]
    clear: Vec<Setting>,
    done: Option<CompletionMark>,
    folder: Option<String>,
    color: Option<FolderColor>,
    icon: Option<FolderIcon>,
    #[serde(default)]
    tags: Vec<Tag>,
    #[serde(default)]
    drop_tags: Vec<Tag>,
    #[serde(default, rename = "requires")]
    after: Vec<PlanRef>,
    #[serde(default, rename = "required_by")]
    before: Vec<PlanRef>,
    #[serde(default, rename = "drop_requires")]
    unlink: Vec<i64>,
    /// Models leave it out at times.
    #[serde(default)]
    reason: String,
}

impl Suggested {
    /// Whether it says to do anything: models write some for a task with nothing to do in it.
    fn says(&self) -> bool {
        self.of_task() || self.folder.is_some() || self.styles()
    }

    /// Whether it changes anything of a task's own, the folder it is in aside.
    fn of_task(&self) -> bool {
        self.delete
            || self.title.is_some()
            || self.description.is_some()
            || self.start.is_some()
            || self.due.is_some()
            || self.remind.is_some()
            || self.repeat.is_some()
            || self.repeat_from.is_some()
            || self.repeat_until.is_some()
            || self.clear.iter().any(|c| !matches!(c, Setting::Color | Setting::Icon))
            || self.done.is_some()
            || !self.tags.is_empty()
            || !self.drop_tags.is_empty()
            || !self.after.is_empty()
            || !self.before.is_empty()
            || !self.unlink.is_empty()
    }

    /// Whether it gives a folder a colour or an icon.
    fn styles(&self) -> bool {
        self.color.is_some() || self.icon.is_some() || self.clear.iter().any(|c| matches!(c, Setting::Color | Setting::Icon))
    }

    /// The one suggestion `self` and `later`, for the same task or folder, make: what both change, the later
    /// one's way where they differ.
    fn merge(&mut self, later: Suggested) {
        if !later.says() {
            return;
        }
        self.reason = match (self.says(), self.reason.is_empty(), later.reason.is_empty()) {
            (true, false, false) => format!("{}{}{}", self.reason.trim_end_matches(['。', '.']), tr!("；"), later.reason),
            (_, _, false) => later.reason,
            _ => std::mem::take(&mut self.reason),
        };
        self.delete |= later.delete;
        // A setting one clears and the other sets is as the later one says.
        self.clear.retain(|c| match c {
            Setting::Start => later.start.is_none(),
            Setting::Due => later.due.is_none(),
            Setting::Remind => later.remind.is_none(),
            Setting::Repeat => later.repeat.is_none(),
            Setting::RepeatUntil => later.repeat_until.is_none(),
            Setting::Color => later.color.is_none(),
            Setting::Icon => later.icon.is_none(),
        });
        self.unset(&later.clear);
        self.title = later.title.or(self.title.take());
        self.description = later.description.or(self.description.take());
        self.start = later.start.or(self.start.take());
        self.due = later.due.or(self.due.take());
        self.remind = later.remind.or(self.remind.take());
        self.repeat = later.repeat.or(self.repeat.take());
        self.repeat_from = later.repeat_from.or(self.repeat_from);
        self.repeat_until = later.repeat_until.or(self.repeat_until.take());
        self.clear.extend(later.clear);
        self.done = later.done.or(self.done.take());
        self.folder = later.folder.or(self.folder.take());
        self.color = later.color.or(self.color);
        self.icon = later.icon.or(self.icon);
        self.tags.extend(later.tags);
        self.drop_tags.extend(later.drop_tags);
        self.after.extend(later.after);
        self.before.extend(later.before);
        self.unlink.extend(later.unlink);
    }

    /// Drops what `clear` clears, as `edit` would: the due date's reminder and repeat with it.
    fn unset(&mut self, clear: &[Setting]) {
        for c in clear {
            match c {
                Setting::Start => self.start = None,
                Setting::Due => (self.due, self.remind, self.repeat, self.repeat_from, self.repeat_until) = (None, None, None, None, None),
                Setting::Remind => self.remind = None,
                Setting::Repeat => (self.repeat, self.repeat_from, self.repeat_until) = (None, None, None),
                Setting::RepeatUntil => self.repeat_until = None,
                Setting::Color => self.color = None,
                Setting::Icon => self.icon = None,
            }
        }
    }
}

/// What `clear` clears: as `null` does for `edit`, which models write for what they leave alone.
#[derive(Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "snake_case")]
enum Setting {
    Start,
    Due,
    Remind,
    Repeat,
    RepeatUntil,
    Color,
    Icon,
}

/// What the model suggests, for tasks it was shown, leaving out what would change nothing. Checked
/// as the change taking all of it would be: links that close no cycle, few enough operations.
pub fn parse(answer: &str, shown: &Shown) -> Result<Vec<Suggestion>, String> {
    read(answer, shown, &BTreeSet::new()).map(|(suggestions, _)| suggestions)
}

/// What a request that may have titles changed has a word of.
const TITLED: &[&str] = &[
    "标题", "题", "名", "叫", "改成", "改为", "换成", "写成", "加", "合并", "重复", "整理", "清楚", "规范", "书面", "精简", "缩短", "简短",
    "翻译", "英文", "中文", "拆",
];

/// What a request that gives something to write in a description has a word or a mark of.
const GIVEN: &[&str] = &[
    "加上", "加个", "加一", "加到", "写上", "写明", "写进", "写到", "注明", "备注", "记上", "记下", "补充", "添加", "附上", "：", ":", "“",
    "\"", "「",
];

/// What suggestions that can be taken may have wrong, for the model to look once more: a day the request names with its date in
/// none of them; one put to a day gone by, which was not to be done by one; links, commands and the like gone from a task
/// reworded; one new, retitled or deleted that the request has no word for; none new where a task is to be split, or deleted where several
/// are to be one.
pub fn doubted(answer: &str, shown: &Shown) -> Option<String> {
    let suggestions = parse(answer, shown).ok()?;
    let board = Board::new(&shown.snap, shown.now.clone(), &shown.user);
    let said = object(answer).ok()?;
    let times =
        said["suggestions"].as_array()?.iter().flat_map(|s| [&s["due"], &s["start"], &s["done"], &s["remind"]]).map(Value::to_string);
    let mut doubts = shown.says.days_missed(&times.collect::<Vec<_>>());
    let today = &shown.now.today;
    let asks = |words: &[&str]| !shown.says.reads() || shown.request.is_empty() || words.iter().any(|w| shown.request.contains(w));
    let [mut new, mut gone] = [false; 2];
    for s in &suggestions {
        match s {
            Suggestion::Edit(t) => {
                let now = board.task(t.task)?;
                let was_gone = now.due.as_ref().is_some_and(|d| &d.date < today);
                if let Some(Some(due)) = &t.due
                    && &due.date < today
                    && !was_gone
                    && t.done.is_none()
                {
                    doubts.push(format!("#{} 的 due {} 已经过去了", now.number, due.date.as_str()));
                }
                if t.title.is_some() && !asks(TITLED) {
                    doubts.push(format!("request 没说要改标题，却改了 #{} 的标题", now.number));
                }
                let title = t.title.as_ref().unwrap_or(&now.title).as_str();
                let description = t.description.as_ref().unwrap_or(&now.description).as_str();
                for gone in exact(&format!("{}\n{}", now.title.as_str(), now.description.as_str())) {
                    if !title.contains(&gone) && !description.contains(&gone) {
                        doubts.push(format!("#{} 原来的 {gone} 不见了", now.number));
                    }
                }
            }
            Suggestion::Create(c) => {
                new = true;
                if !asks(&["加", "增", "添", "新", "建", "补", "记", "另", "再", "拆"]) {
                    doubts.push(format!("request 没说要新建事项，却新建了“{}”", c.title.as_str()));
                }
                if c.done.is_none() && c.due.as_ref().is_some_and(|d| &d.date < today) {
                    doubts.push(format!("“{}”的 due 已经过去了", c.title.as_str()));
                }
            }
            Suggestion::Delete(d) => {
                gone = true;
                if !asks(&["删", "清", "去掉", "移除", "合并", "重复", "取消", "不用", "不要", "不做", "不去", "不需要", "作废", "没必要"])
                {
                    doubts.push(format!("request 没说不做了，却删除了 #{}", board.task(d.delete)?.number));
                }
            }
            Suggestion::Order(_) | Suggestion::Style(_) => {}
        }
    }
    if shown.says.reads() && shown.request.contains('拆') && !new {
        doubts.push("要拆成几步，却没有新建事项".to_owned());
    }
    if shown.says.reads() && shown.request.contains("合并") && !gone {
        doubts.push("要合并，却没有删掉并进去的那几项".to_owned());
    }
    (!doubts.is_empty()).then(|| format!("对照 request 再看一遍：{}。真漏了、写错了的改过来，不是的照原样", doubts.join("；")))
}

/// The tasks to do in `input`, what the model was given, those in folders inside too.
pub fn open_tasks(input: &str) -> Vec<Value> {
    let input: Value = serde_json::from_str(input).expect("the model is given JSON");
    ["open_tasks", "subfolder_tasks"].iter().filter_map(|k| input[k].as_array()).flatten().cloned().collect()
}

/// As `parse`, leaving out those whose places in the answer `without` has; and the new tasks by their suggestions' places.
pub fn read(answer: &str, shown: &Shown, without: &BTreeSet<usize>) -> Result<(Vec<Suggestion>, HashMap<usize, TaskId>), String> {
    let board = Board::new(&shown.snap, shown.now.clone(), &shown.user);
    let mut suggestions = merged(suggested(answer, &shown.says, without)?, &board)?;
    if shown.alone {
        // However it is told, a model may see to the others too.
        let nearby = |n: i64| shown.tasks.get(&n) == Some(&Seen::Nearby);
        suggestions.retain(|s| s.order.is_none() && !s.styles() && !s.number.is_some_and(nearby));
        // Nor do they come to wait for a new one.
        for s in &mut suggestions {
            s.before.retain(|r| {
                let n = match r {
                    PlanRef::Number(n) => Some(*n),
                    PlanRef::Name(s) => task_ref(s).map(|(_, n)| n),
                };
                !n.is_some_and(nearby)
            });
        }
    }
    // New tasks get their ids first: suggestions before them may refer to them.
    let ids: Vec<Option<TaskId>> =
        suggestions.iter().map(|s| (s.number.is_none() && s.order.is_none() && !s.styles()).then(|| TaskId(Uuid::now_v7()))).collect();
    let texts = shown.snap.tasks.iter().filter(|t| shown.tasks.contains_key(&t.number));
    let r = Reading {
        shown,
        board: &board,
        // The folder's tasks all have its owner's numbers.
        owner: board.owner_of(shown.folder),
        refs: refs(&suggestions, &ids)?,
        edges: shown.snap.dependencies.iter().map(|d| (d.before, d.after)).collect(),
        told: texts.flat_map(|t| [t.title.as_str(), t.description.as_str()]).chain([shown.request.as_str()]).collect(),
        gives: !shown.says.reads() || GIVEN.iter().any(|w| shown.request.contains(w)),
    };
    let mut out = Vec::new();
    let mut order = None;
    let mut created = HashMap::new();
    for (s, id) in suggestions.into_iter().zip(ids) {
        super::check_completion_mark(&s.done).map_err(|e| e.describe())?;
        if let Some(numbers) = s.order {
            if order.replace((numbers, s.reason)).is_some() {
                return Err(tr!("结果中调整顺序的建议不止一条"));
            }
            continue;
        }
        if s.styles() {
            out.extend(restyle(&board, shown, s)?.map(Suggestion::Style));
            continue;
        }
        if matches!(&s.done, Some(CompletionMark::Date(date)) if date > &shown.now.today) {
            return Err(tr!("完成日期不能晚于今天"));
        }
        out.push(match s.number {
            None => {
                let id = id.expect("new tasks have ids");
                created.insert(s.at, id);
                Suggestion::Create(r.create(s, id)?)
            }
            Some(n) => r.change(s, n)?,
        });
    }
    let deleted: HashSet<TaskId> = out.iter().filter_map(|s| if let Suggestion::Delete(d) = s { Some(d.delete) } else { None }).collect();
    prune(&mut out, &deleted);
    r.check_links(&out, &deleted)?;
    if let Some((numbers, reason)) = order {
        out.extend(r.reorder(numbers, reason, &deleted)?.map(Suggestion::Order));
    }
    // Taking all of it is one change, which deletes the job too.
    if op_count(&out) + 1 > MAX_OPS {
        return Err(tr!("建议的修改过多，无法一次应用，请缩小范围后重试"));
    }
    Ok((out, created))
}

/// The suggestions in the model's `answer`, held to what the user `says`, but for those whose places in it `without` has, and what comes
/// before or after a new task that goes with them.
fn suggested(answer: &str, says: &Says, without: &BTreeSet<usize>) -> Result<Vec<Suggested>, String> {
    let mut v = object(answer)?;
    let mut places = Vec::new();
    if let Some(all) = v.get_mut("suggestions").and_then(Value::as_array_mut) {
        let mut placed: Vec<(usize, Value)> = std::mem::take(all).into_iter().enumerate().collect();
        by_number(&mut placed);
        let gone: Vec<Value> =
            placed.extract_if(.., |(at, _)| without.contains(at)).map(|(_, s)| s["ref"].clone()).filter(|name| !name.is_null()).collect();
        for refs in placed.iter_mut().flat_map(|(_, s)| links(s)) {
            refs.retain(|r| !gone.contains(r));
        }
        apart(&mut placed);
        // An empty field is one the model has nothing for, as in organizing; a reason alone a word on the whole, as models add at the end.
        placed.retain_mut(|(_, s)| {
            let Some(fields) = s.as_object_mut() else { return true };
            fields.retain(|k, f| !f.is_null() && (k == "reason" || f.as_str().is_none_or(|s| !s.trim().is_empty())));
            says.hold_hour(fields);
            fields.keys().any(|k| k != "reason")
        });
        (places, *all) = placed.into_iter().unzip();
    }
    let Answer { suggestions, .. } = from_value(v).map_err(|e| tr!("模型返回的结果不符合格式：{{problem}}", problem = e.describe()))?;
    Ok(suggestions.into_iter().zip(places).map(|(s, at)| Suggested { at, ..s }).collect())
}

/// The lists of what comes before and after suggestion `s`, as a model writes them.
fn links(s: &mut Value) -> impl Iterator<Item = &mut Vec<Value>> {
    let fields = s.as_object_mut().into_iter().flatten();
    fields.filter(|(field, _)| matches!(field.as_str(), "requires" | "required_by")).filter_map(|(_, refs)| refs.as_array_mut())
}

/// Has a task there is go by its number alone, though a model gave it a ref too.
fn by_number(all: &mut [(usize, Value)]) {
    let mut named = HashMap::new();
    for (_, s) in all.iter_mut() {
        if let Some(number) = s["number"].as_i64()
            && let Some(Value::String(name)) = s.as_object_mut().and_then(|fields| fields.remove("ref"))
        {
            named.insert(name, number);
        }
    }
    for r in all.iter_mut().flat_map(|(_, s)| links(s)).flatten() {
        if let Some(&number) = r.as_str().and_then(|name| named.get(name)) {
            *r = number.into();
        }
    }
}

/// Has suggestions models write in ways of their own, each with its place, be as they are read: an order apart from what else is with
/// it; and what comes after a task there is, `required_by` as for a new one, as the `requires` of those, unless another there has it
/// the other way round.
fn apart(all: &mut Vec<(usize, Value)>) {
    let mut orders = Vec::new();
    for (at, s) in all.iter_mut() {
        let reason = s["reason"].clone();
        if let Some(fields) = s.as_object_mut().filter(|fields| ["number", "ref"].iter().any(|k| fields.contains_key(*k)))
            && let Some(order) = fields.remove("order")
        {
            orders.push((*at, json!({ "order": order, "reason": reason })));
        }
    }
    all.extend(orders);
    let list = |s: &Value, field: &str| s[field].as_array().cloned().unwrap_or_default();
    // Before and after, by what each is called.
    let mut said: HashSet<(String, String)> = HashSet::new();
    let mut turned = Vec::new();
    for (at, s) in all.iter() {
        let own = if s["number"].is_null() { &s["ref"] } else { &s["number"] };
        said.extend(list(s, "requires").iter().map(|b| (b.to_string(), own.to_string())));
        said.extend(list(s, "required_by").iter().map(|a| (own.to_string(), a.to_string())));
        if !s["number"].is_null() {
            turned.extend(list(s, "required_by").into_iter().map(|a| (*at, own.clone(), a, s["reason"].clone())));
        }
    }
    // Of a new one and one there, each before the other, what the new one says is meant: a step before what it is split from.
    let contrary = |(_, before, after, _): &(usize, Value, Value, Value)| said.contains(&(after.to_string(), before.to_string()));
    turned.retain(|t| !(t.2.is_string() && contrary(t)));
    if turned.iter().any(contrary) {
        return;
    }
    for (_, s) in all.iter_mut().filter(|(_, s)| !s["number"].is_null()) {
        s.as_object_mut().expect("has a number").remove("required_by");
    }
    for (at, before, after, reason) in turned {
        match all.iter_mut().map(|(_, s)| s).find(|s| s["ref"] == after || s["number"] == after) {
            Some(later) if list(later, "requires").contains(&before) => {}
            Some(later) => later["requires"] = [list(later, "requires"), vec![before]].concat().into(),
            None => all.push((at, json!({ "number": after, "requires": [before], "reason": reason }))),
        }
    }
}

/// `all`, what one of them suggests for a task, or a folder's look, in one.
fn merged(all: Vec<Suggested>, board: &Board) -> Result<Vec<Suggested>, String> {
    // Models split what they suggest for a task, or a folder, at times, however they are told.
    let mut suggestions: Vec<Suggested> = Vec::new();
    for mut s in all {
        // Before it is merged into another, which would hide what does not go with a folder's look.
        if s.styles() && (s.order.is_some() || s.number.is_some() || s.name.is_some() || s.of_task()) {
            return Err(tr!("修改文件夹颜色和图标的建议只能包含 folder、color、icon、clear 和 reason"));
        }
        // A setting one suggestion both sets and clears is cleared.
        s.unset(&s.clear.clone());
        let folder = |x: &Suggested| x.folder.as_deref().and_then(|p| board.find_folder(p));
        let same = |x: &Suggested| {
            x.order.is_none()
                && s.order.is_none()
                && match x.number {
                    Some(_) => x.number == s.number,
                    None => x.styles() && s.styles() && folder(x).is_some() && folder(x) == folder(&s),
                }
        };
        match suggestions.iter_mut().find(|x| same(x)) {
            Some(first) => first.merge(s),
            None => suggestions.push(s),
        }
    }
    Ok(suggestions)
}

/// The new tasks' ids, `ids` as `suggestions` give them, by their refs.
fn refs(suggestions: &[Suggested], ids: &[Option<TaskId>]) -> Result<HashMap<String, TaskId>, String> {
    let mut refs = HashMap::new();
    for (s, id) in suggestions.iter().zip(ids) {
        let (Some(id), Some(name)) = (id, &s.name) else { continue };
        if task_ref(name).is_some() {
            return Err(tr!("新事项的 ref“{{name}}”将被当作事项编号", name = name));
        }
        if refs.insert(name.clone(), *id).is_some() {
            return Err(tr!("结果中有多个新事项的 ref 均为“{{name}}”", name = name));
        }
    }
    Ok(refs)
}

/// Leaves out of `out` the links to tasks it deletes and what then changes nothing.
fn prune(out: &mut Vec<Suggestion>, deleted: &HashSet<TaskId>) {
    // A task deleted goes with its dependencies: those suggested for it are of no use.
    for s in out.iter_mut() {
        match s {
            Suggestion::Edit(e) => {
                e.after.retain(|b| !deleted.contains(b));
                e.unlink.retain(|b| !deleted.contains(b));
            }
            Suggestion::Create(c) => {
                c.after.retain(|b| !deleted.contains(b));
                c.before.retain(|a| !deleted.contains(a));
            }
            Suggestion::Delete(_) | Suggestion::Order(_) | Suggestion::Style(_) => {}
        }
    }
    out.retain(|s| match s {
        Suggestion::Edit(e) => changes(e) || e.done.is_some(),
        Suggestion::Style(r) => r.color.is_some() || r.icon.is_some(),
        Suggestion::Delete(_) | Suggestion::Create(_) | Suggestion::Order(_) => true,
    });
}

/// How many operations taking all of `out` is.
fn op_count(out: &[Suggestion]) -> usize {
    out.iter()
        .map(|s| match s {
            Suggestion::Edit(e) => {
                usize::from(
                    e.title.is_some()
                        || e.description.is_some()
                        || e.start.is_some()
                        || e.due.is_some()
                        || e.done.is_some()
                        || e.folder.is_some()
                        || !e.tag.is_empty()
                        || !e.untag.is_empty(),
                ) + e.after.len()
                    + e.unlink.len()
            }
            Suggestion::Delete(_) | Suggestion::Style(_) => 1,
            Suggestion::Create(c) => 1 + c.after.len() + c.before.len(),
            Suggestion::Order(o) => o.order.len(),
        })
        .sum()
}

/// What suggestions are read against: the tasks shown, the new ones by their refs, the links there are.
struct Reading<'a> {
    shown: &'a Shown,
    board: &'a Board<'a>,
    owner: &'a str,
    refs: HashMap<String, TaskId>,
    edges: Vec<(TaskId, TaskId)>,
    /// All that the tasks shown and the request say.
    told: String,
    /// Whether the request may give a description to write, a machine not reading it included.
    gives: bool,
}

impl Reading<'_> {
    /// Shown task number `n`, and how it was shown.
    fn task(&self, n: i64) -> Result<(&Task, Seen), String> {
        let seen = *self.shown.tasks.get(&n).ok_or_else(|| tr!("结果引用了不在该文件夹中的事项 #{{number}}", number = n))?;
        Ok((self.board.task_by_number(self.owner, n).expect("shown tasks are in the snapshot"), seen))
    }

    fn resolve(&self, r: &PlanRef) -> Result<TaskId, String> {
        match r {
            PlanRef::Number(n) => Ok(self.task(*n)?.0.id),
            PlanRef::Name(s) => match task_ref(s) {
                Some((None, n)) => Ok(self.task(n)?.0.id),
                Some((Some(_), _)) => Err(tr!("“{{s}}”不是该文件夹中的事项", s = s)),
                None => self.refs.get(s).copied().ok_or_else(|| tr!("结果中无 ref 为“{{name}}”的新事项", name = s)),
            },
        }
    }

    /// The task new suggestion `s` makes, as `id`.
    fn create(&self, s: Suggested, id: TaskId) -> Result<NewTask, String> {
        let title = s.title.ok_or_else(|| tr!("新事项缺少标题"))?;
        if s.delete || s.folder.is_some() || !s.clear.is_empty() || !s.unlink.is_empty() || !s.drop_tags.is_empty() {
            return Err(tr!(
                "新事项“{{title}}”只能包含 title、description、start、due、remind、repeat、repeat_from、repeat_until、tags、requires、required_by 和 done",
                title = title.as_str()
            ));
        }
        let (due, from, start) =
            (timed(s.due.as_ref(), s.repeat.as_ref()), s.due.as_ref().and_then(DueText::span), s.start.as_ref().map(|w| w.time.is_some()));
        let remind = s.remind.unwrap_or_else(|| defaults_for(self.shown.reminders.as_ref(), due, from, start));
        let repeat = RepeatGiven {
            rule: s.repeat,
            from: s.repeat_from,
            until: s.repeat_until,
            region: self.shown.snap.prefs.region(),
            today: self.shown.now.today.clone(),
        };
        let failed = |e: ApiError| tr!("新事项“{{title}}”：{{problem}}", title = title.as_str(), problem = e.describe());
        let start = s.start.map(|s| when(s, &self.shown.now, None, "start")).transpose().map_err(failed)?;
        let starts = start.as_ref().map(|(date, time)| (date, time.as_ref()));
        let (start_reminders, remind_at) = others(remind.start, remind.at, starts, &self.shown.now).map_err(failed)?;
        let (due, _) =
            new_due(s.due, None, remind.due, remind.from, repeat, starts.map(|(date, _)| date), &self.shown.now).map_err(failed)?;
        let done = s.done.filter(|d| *d != CompletionMark::State(false));
        if done.is_some() && due.as_ref().is_some_and(|d| d.repeat.is_some()) {
            return Err(tr!("新事项“{{title}}”不能同时标为完成和设置重复", title = title.as_str()));
        }
        let tags = distinct_tags(s.tags);
        if tags.len() > MAX_TAGS {
            return Err(tr!("新事项“{{title}}”的标签最多 {{max}} 个", title = title.as_str(), max = MAX_TAGS));
        }
        let after = distinct(s.after.iter().map(|r| self.resolve(r)))?;
        let before = distinct(s.before.iter().map(|r| self.resolve(r)))?;
        Ok(NewTask {
            create: id,
            title,
            description: s.description,
            start: start.as_ref().map(|(date, _)| date.clone()),
            start_time: start.and_then(|(_, time)| time),
            due,
            start_reminders,
            remind_at,
            done,
            after,
            before,
            tags,
            reason: s.reason,
        })
    }

    /// What suggestion `s` for task number `n` does: deletes it, or changes it.
    fn change(&self, s: Suggested, n: i64) -> Result<Suggestion, String> {
        if !s.before.is_empty() {
            return Err(tr!("修改事项 #{{n}} 的建议不能包含 required_by，后续须写在后续事项自身的 requires 中", n = n));
        }
        let (t, state) = self.task(n)?;
        let was = Was {
            title: t.title.clone(),
            description: t.description.clone(),
            start: t.start.clone(),
            start_time: t.start_time.clone(),
            due: t.due.clone(),
            done_at: t.done_at,
            dropped: t.dropped,
            occurrence: t.occurrence(),
            due_after: t.due_after.clone(),
            start_reminders: t.start_reminders.clone(),
            remind_at: t.remind_at.clone(),
            tags: t.tags.clone(),
            folder_id: t.folder_id,
        };
        if s.delete {
            return Ok(Suggestion::Delete(TaskDeletion { delete: t.id, reason: s.reason, was }));
        }
        // Not having seen the description, it would lose what the title held that this lacks.
        let described = state == Seen::Open { described: true };
        let title = s.title.filter(|_| described);
        // One where there was none, the title over again, or of what is said nowhere where nothing is given to write: models write
        // such for what is clear already.
        let adds = |d: &Description| {
            let again = says_again(d.as_str(), title.as_ref().unwrap_or(&t.title).as_str());
            !t.description.as_str().is_empty() || !again && (self.gives || shared(d.as_str(), &self.told) >= 0.5)
        };
        let description = s
            .description
            .filter(|d| described && adds(d))
            .map(|d| with_references(&t.description, d))
            .transpose()
            .map_err(|e| tr!("事项 #{{number}}：{{problem}}", number = n, problem = e))?;
        let current = t.due.as_ref().and_then(|d| d.repeat.as_ref());
        // A last day cleared where there is none changes nothing.
        let clears = s.clear.iter().any(|&c| c != Setting::RepeatUntil || current.is_some_and(|r| r.until.is_some()));
        let fields = title.is_some()
            || description.is_some()
            || s.start.is_some()
            || s.due.is_some()
            || s.remind.is_some()
            || s.repeat.is_some()
            || s.repeat_from.is_some()
            || s.repeat_until.is_some()
            || clears;
        let Edit { title, description, start, due, start_reminders, remind_at, .. } = if fields {
            let clear = |x| s.clear.contains(&x);
            // The parts of a repeat given, the rest as they are, as models leave out what they keep;
            // edits take a repeat whole.
            let (repeat, repeat_from, repeat_until) = match current {
                Some(r)
                    if !clear(Setting::Due)
                        && !clear(Setting::Repeat)
                        && (s.repeat.is_some() || s.repeat_from.is_some() || s.repeat_until.is_some() || clear(Setting::RepeatUntil)) =>
                {
                    let rule = s.repeat.unwrap_or(RepeatText { every: r.every, period: PeriodText::Is(r.period.clone()) });
                    // By the clock, it has nothing else to count from.
                    let from = s.repeat_from.or_else(|| (!rule.by_clock()).then_some(r.from));
                    (Some(rule), from, if clear(Setting::RepeatUntil) { None } else { s.repeat_until.or_else(|| r.until.clone()) })
                }
                _ => (s.repeat, s.repeat_from, s.repeat_until),
            };
            // One due some days after its prerequisites keeps the reminders by that (docs/ai.md#整理文件夹).
            let kept = |r: RemindText| if t.due_after.is_some() { RemindText { due: t.reminders(), ..r } } else { r };
            // Given or cleared, they take the place of all three kinds; otherwise they follow the due date
            // and the start, by the job's defaults (docs/design/dates.md#提醒).
            let remind = match s.remind {
                _ if clear(Setting::Remind) => Some(Some(kept(RemindText::default()))),
                Some(r) => Some(Some(kept(r))),
                None => None,
            };
            let args = EditArgs {
                tasks: Vec::new(),
                title,
                description,
                replace: Vec::new(),
                append: None,
                start: if clear(Setting::Start) { Some(None) } else { s.start.map(Some) },
                due: if clear(Setting::Due) { Some(None) } else { s.due.map(Some) },
                due_after: None,
                remind,
                repeat: if clear(Setting::Repeat) { Some(None) } else { repeat.map(Some) },
                repeat_from,
                repeat_until,
                this_time: false,
                assign: Vec::new(),
                unassign: Vec::new(),
                tag: Vec::new(),
                untag: Vec::new(),
                starred: None,
                done_at: None,
                record: None,
            };
            edit_fields(self.board, t, args, self.shown.reminders.as_ref())
                .map_err(|e| tr!("事项 #{{number}}：{{problem}}", number = n, problem = e.describe()))?
        } else {
            Edit {
                id: t.id,
                title: None,
                description: None,
                start: None,
                start_reminders: None,
                remind_at: None,
                due: None,
                due_after: None,
                assign: Vec::new(),
                unassign: Vec::new(),
                tag: Vec::new(),
                untag: Vec::new(),
            }
        };
        let folder = match s.folder.as_deref().map(|p| (p, self.board.find_folder(p))) {
            None => None,
            Some((_, Some(f))) if f == t.folder_id => None,
            Some((_, Some(f))) if self.shown.may_go(self.board, f) => Some(f),
            Some((p, _)) => return Err(tr!("建议将 #{{n}} 移到 {{p}}，但它不是该文件夹，也不在该文件夹中", n = n, p = p)),
        };
        let after: Vec<TaskId> =
            distinct(s.after.iter().map(|r| self.resolve(r)))?.into_iter().filter(|&b| !self.edges.contains(&(b, t.id))).collect();
        let unlink: Vec<TaskId> = distinct(s.unlink.iter().map(|&m| self.task(m).map(|(b, _)| b.id)))?
            .into_iter()
            .filter(|&b| self.edges.contains(&(b, t.id)))
            .collect();
        // Those it has, or lacks, already are no change.
        let tag: Vec<Tag> = distinct_tags(s.tags).into_iter().filter(|g| !t.tags.contains(g)).collect();
        let untag: Vec<Tag> = distinct_tags(s.drop_tags).into_iter().filter(|g| t.tags.contains(g)).collect();
        if t.tags.len() + tag.len() - untag.len() > MAX_TAGS {
            return Err(tr!("事项 #{{n}} 的标签最多 {{MAX_TAGS}} 个", n = n, MAX_TAGS = MAX_TAGS));
        }
        // The start it has already is no change.
        let start =
            start.filter(|s| s.as_ref().map(|(date, time)| (date, time.as_ref())) != t.start.as_ref().map(|d| (d, t.start_time.as_ref())));
        let edit = TaskEdit {
            task: t.id,
            title: title.filter(|x| *x != t.title),
            description: description.filter(|x| *x != t.description),
            start_time: start.as_ref().map(|s| s.as_ref().and_then(|(_, time)| time.clone())),
            start: start.map(|s| s.map(|(date, _)| date)),
            // One due some days after its prerequisites takes a date of its own only (docs/ai.md#整理文件夹),
            // which is a change also when the same as the one they gave.
            due: due.filter(|d| if t.due_after.is_some() { d.is_some() } else { *d != t.due }),
            start_reminders,
            remind_at,
            done: s.done.filter(|d| *d != CompletionMark::State(t.done_at.is_some())),
            folder,
            after,
            unlink,
            tag,
            untag,
            reason: s.reason,
            was,
        };
        if state == Seen::Done && edit.done != Some(CompletionMark::State(false)) && changes(&edit) {
            return Err(tr!("事项 #{{n}} 已完成，须先重新打开才能修改", n = n));
        }
        Ok(Suggestion::Edit(Box::new(edit)))
    }

    /// Checks that the links `out` adds close no cycle with those there are, less those it removes and
    /// those of tasks it deletes.
    fn check_links(&self, out: &[Suggestion], deleted: &HashSet<TaskId>) -> Result<(), String> {
        let mut links = Vec::new();
        let mut unlinks = HashSet::new();
        for s in out {
            match s {
                Suggestion::Edit(e) => {
                    links.extend(e.after.iter().map(|&b| (b, e.task)));
                    unlinks.extend(e.unlink.iter().map(|&b| (b, e.task)));
                }
                Suggestion::Create(c) => {
                    links.extend(c.after.iter().map(|&b| (b, c.create)).chain(c.before.iter().map(|&a| (c.create, a))))
                }
                Suggestion::Delete(_) | Suggestion::Order(_) | Suggestion::Style(_) => {}
            }
        }

        let name = |id: TaskId| {
            let new = out.iter().find_map(|s| if let Suggestion::Create(c) = s { (c.create == id).then_some(&c.title) } else { None });
            new.map_or_else(|| format!("#{}", self.board.task(id).expect("linked tasks are shown").number), |t| format!("“{}”", t.as_str()))
        };
        let mut edges: Vec<(TaskId, TaskId)> =
            self.edges.iter().copied().filter(|e| !unlinks.contains(e) && !deleted.contains(&e.0) && !deleted.contains(&e.1)).collect();
        for (b, a) in links {
            if edges.contains(&(b, a)) {
                continue;
            }
            if find_path(&edges, a, b).is_some() {
                return Err(tr!("建议将 {{before}} 设为 {{after}} 的前置，但这样依赖将成环", before = name(b), after = name(a)));
            }
            edges.push((b, a));
        }
        Ok(())
    }

    /// The order `numbers` puts the folder's tasks in, less those deleted; none when it is theirs already.
    fn reorder(&self, numbers: Vec<i64>, reason: String, deleted: &HashSet<TaskId>) -> Result<Option<Reorder>, String> {
        let mut ids = Vec::new();
        for n in numbers {
            let (t, state) = self.task(n)?;
            if state == Seen::Done {
                return Err(tr!("调整顺序只能排未完成的事项，#{{n}} 已完成", n = n));
            }
            if t.folder_id != self.shown.folder {
                return Err(tr!(
                    "调整顺序只能排列该文件夹自身的事项，#{{number}} 在 {{folder}}",
                    number = n,
                    folder = self.board.path(t.folder_id)
                ));
            }
            if ids.contains(&t.id) {
                return Err(tr!("调整顺序中事项 #{{n}} 出现了不止一次", n = n));
            }
            if !deleted.contains(&t.id) {
                ids.push(t.id);
            }
        }
        let now: Vec<TaskId> = self.board.tasks_in(self.shown.folder).iter().map(|t| t.id).filter(|id| ids.contains(id)).collect();
        Ok((ids.len() > 1 && ids != now).then_some(Reorder { order: ids, reason }))
    }
}

/// The colour and icon `s` gives a folder: the one tidied or one inside it, leaving out what it has
/// already. None for the root, which has none, and one not [`stylable`]: not in `looks`, but models
/// restyle them when asked to, and the rest still holds.
fn restyle(board: &Board, shown: &Shown, s: Suggested) -> Result<Option<Restyle>, String> {
    let path = s.folder.as_deref().ok_or_else(|| tr!("修改颜色和图标的建议缺少 folder"))?;
    let f = match board.find_folder(path) {
        Some(None) => return Ok(None),
        Some(Some(id)) if board.listed_in(Some(id), shown.folder) => board.folder(id).expect("found by path"),
        _ => return Err(tr!("建议修改 {{path}} 的颜色和图标，但它不是该文件夹或其中的子文件夹", path = path)),
    };
    if !stylable(board, shown.folder, f) {
        return Ok(None);
    }
    let clear = |x| s.clear.contains(&x);
    Ok(Some(Restyle {
        style: f.id,
        color: if clear(Setting::Color) { Some(None) } else { s.color.map(Some) }.filter(|&c| c != f.color),
        icon: if clear(Setting::Icon) { Some(None) } else { s.icon.map(Some) }.filter(|&i| i != f.icon),
        reason: s.reason,
        was: FolderLook { color: f.color, icon: f.icon },
    }))
}

/// Whether a tidying of `tidied` may restyle `f`, a folder inside it. Not a folder someone shares with
/// the user, which only they can restyle; what is inside it, only when tidying in there, not the root.
fn stylable(board: &Board, tidied: Option<FolderId>, f: &Folder) -> bool {
    board.owner_of(Some(f.id)) == board.owner_of(tidied) && !board.shared_with_me().iter().any(|x| x.id == f.id)
}

/// Whether `e` changes anything but whether the task is done.
fn changes(e: &TaskEdit) -> bool {
    e.title.is_some()
        || e.description.is_some()
        || e.start.is_some()
        || e.due.is_some()
        || e.start_reminders.is_some()
        || e.remind_at.is_some()
        || e.folder.is_some()
        || !e.tag.is_empty()
        || !e.untag.is_empty()
        || !e.after.is_empty()
        || !e.unlink.is_empty()
}

/// `tags` each once.
fn distinct_tags(tags: Vec<Tag>) -> Vec<Tag> {
    let mut out: Vec<Tag> = Vec::new();
    for g in tags {
        if !out.contains(&g) {
            out.push(g);
        }
    }
    out
}

/// The tasks `refs` find, each once.
fn distinct(refs: impl Iterator<Item = Result<TaskId, String>>) -> Result<Vec<TaskId>, String> {
    let mut out = Vec::new();
    for id in refs {
        let id = id?;
        if !out.contains(&id) {
            out.push(id);
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use nexttodo_core::model::{ColorPreset, Dependency, Person, Share};

    /// `prompt`, no pictures shown.
    fn asked_for(job: &AiJob, snap: Snapshot, user: &str, notes: Vec<Value>) -> (Prompt, Shown) {
        let (prompt, shown, _) = prompt(job, snap, user, notes, false);
        (prompt, shown)
    }

    fn id(n: i64) -> String {
        format!("00000000-0000-7000-8000-{n:012}")
    }

    fn task(n: i64, title: &str, extra: Value) -> Task {
        let mut v = json!({
            "id": id(n), "number": n, "folder_id": id(100), "title": title, "description": "", "done_at": null, "due": null,
            "sort_key": format!("a{n:02}1"), "assignees": [], "created_at": 0, "updated_at": 0, "created_by": "me", "updated_by": "me", "created_via": null, "updated_via": null,
        });
        v.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
        serde_json::from_value(v).unwrap()
    }

    fn snap() -> Snapshot {
        let folder = |n: i64, name: &str, parent: Option<i64>| {
            serde_json::from_value(
                json!({ "id": id(n), "parent_id": parent.map(id), "name": name, "sort_key": "a0", "created_at": 0, "updated_at": 0 }),
            )
            .unwrap()
        };
        // The last two are too long together: the second goes without its description.
        let long = "字".repeat(18_000);
        let tasks = vec![
            task(1, "官网", json!({ "description": "就是说要做一个官网" })),
            task(2, "写官网文档", json!({ "due": { "date": "2026-11-20", "time": "18:00", "reminders": [{ "before": 30 }] } })),
            task(3, "长的", json!({ "description": long })),
            task(
                4,
                "也长",
                json!({ "description": long, "due": { "date": "2026-11-09", "repeat": { "every": 1, "unit": "week", "from": "done", "until": "2026-12-31" } } }),
            ),
            task(5, "订机票", json!({ "done_at": 1 })),
            task(6, "别处的", json!({ "folder_id": null })),
        ];
        let dependencies = vec![Dependency { before: tasks[0].id, after: tasks[1].id, created_at: 0 }];
        let folders = vec![folder(100, "官网", None), folder(101, "文档", Some(100)), folder(102, "别处", None)];
        Snapshot { folders, tasks, dependencies, ..Default::default() }
    }

    fn job() -> AiJob {
        serde_json::from_value(json!({
            "id": "00000000-0000-7000-8000-000000000099", "folder_id": id(100), "kind": "tidy", "text": "整理一下",
            "local_time": "2026-11-07 10:00 星期六", "state": "running", "error": null, "created_at": 0, "updated_at": 0,
        }))
        .unwrap()
    }

    fn tid(n: i64) -> TaskId {
        TaskId(id(n).parse().unwrap())
    }

    #[test]
    fn null_is_nothing_to_suggest() {
        let (_, shown) = asked_for(&job(), snap(), "me", vec![]);
        assert!(parse(r#"{"suggestions": null}"#, &shown).unwrap().is_empty());
    }

    #[test]
    fn an_answer_of_another_shape_is_an_error() {
        let (_, shown) = asked_for(&job(), snap(), "me", vec![]);
        for answer in ["[]", r#"[{"number": 5, "title": "开会"}]"#, "42", "true", r#""没有要改的""#, r#"{"suggestions": {"number": 5}}"#]
        {
            assert!(parse(answer, &shown).unwrap_err().contains("不符合格式"), "{answer}");
        }
    }

    #[test]
    fn only_calendar_dates_can_backdate_completions() {
        let (_, shown) = asked_for(&job(), snap(), "me", vec![]);
        for invalid in ["2026-11-06 14:00", "2026-11-08"] {
            let out = json!({"suggestions": [{"number": 5, "done": invalid}]}).to_string();
            assert!(parse(&out, &shown).is_err());
        }
        let out = r#"{"suggestions": [{"number": 5, "done": "2026-11-06"},{"ref":"a","title":"开会","done":"2026-11-07"},{"number": 4,"done":"2026-11-06"}]}"#;
        let got = parse(out, &shown).unwrap();
        let [Suggestion::Edit(existing), Suggestion::Create(new), Suggestion::Edit(repeat)] = got.as_slice() else { panic!("{got:?}") };
        assert_eq!(existing.done, Some(CompletionMark::Date("2026-11-06".to_owned().try_into().unwrap())));
        assert_eq!(new.done, Some(CompletionMark::Date("2026-11-07".to_owned().try_into().unwrap())));
        assert_eq!(serde_json::to_value(&repeat.was.occurrence).unwrap(), json!({ "due": "2026-11-09", "completions": 0 }));
    }

    #[test]
    fn what_a_request_has_no_word_for_or_missed_is_doubted() {
        let doubts = |request: &str, answer: Value| {
            let job = AiJob { text: request.to_owned().try_into().unwrap(), ..job() };
            let (_, shown) = asked_for(&job, snap(), "me", vec![]);
            doubted(&json!({ "suggestions": answer }).to_string(), &shown)
        };
        for (request, wrong, right) in [
            ("官网改到周三", json!([{ "number": 1, "due": "2026-11-12" }]), json!([{ "number": 1, "due": "2026-11-11" }])),
            ("官网 1 月 15 号上线", json!([{ "number": 1, "due": "2026-01-15" }]), json!([{ "number": 1, "due": "2027-01-15" }])),
            (
                "官网定在周三",
                json!([{ "ref": "a", "title": "看竞品", "due": "2026-11-11" }]),
                json!([{ "number": 1, "due": "2026-11-11" }]),
            ),
            (
                "把官网推迟到周三",
                json!([{ "number": 1, "delete": true }, { "number": 2, "due": "2026-11-11" }]),
                json!([{ "number": 1, "due": "2026-11-11" }]),
            ),
            ("把官网拆成几步", json!([{ "number": 1, "title": "做官网" }]), json!([{ "ref": "a", "title": "看竞品", "required_by": [1] }])),
            ("合并重复的", json!([{ "number": 1, "title": "做官网" }]), json!([{ "number": 3, "delete": true }])),
        ] {
            assert!(doubts(request, wrong).is_some(), "{request}");
            assert_eq!(doubts(request, right), None, "{request}");
        }
        // Reworded, a link in it is gone.
        let linked = Snapshot { tasks: vec![task(1, "部署", json!({ "description": "照 https://example.com/deploy 做" }))], ..snap() };
        let (_, shown) = asked_for(&job(), Snapshot { dependencies: vec![], ..linked }, "me", vec![]);
        let reworded = |text: &str| doubted(&json!({ "suggestions": [{ "number": 1, "description": text }] }).to_string(), &shown);
        assert!(reworded("照部署指南做").is_some());
        assert_eq!(reworded("步骤见 https://example.com/deploy"), None);
    }

    #[test]
    fn a_description_made_up_or_the_title_again_is_left_out() {
        let job = |text: &str| AiJob { text: text.to_owned().try_into().unwrap(), ..job() };
        let described = |request: &str, description: &str| {
            let (_, shown) = asked_for(&job(request), snap(), "me", vec![]);
            let answer = json!({ "suggestions": [{ "number": 2, "description": description }] }).to_string();
            !parse(&answer, &shown).unwrap().is_empty()
        };
        assert!(described("写官网文档那项再加上：接口部分先不写", "接口部分先不写"));
        assert!(described("写官网文档的描述加上：去找老王问问钱什么时候能打过来", "向老王确认到账时间。"));
        assert!(!described("把描述写清楚", "编写产品说明与使用教程，便于用户查阅。"));
        assert!(!described("把描述写清楚", "写官网文档。"));
    }

    #[test]
    fn a_description_of_what_a_title_says_already_is_left_out() {
        let titled = |title: &str| {
            let mut snap = snap();
            let t = snap.tasks.iter_mut().find(|t| t.id == tid(3)).unwrap();
            (t.title, t.description) = (title.to_owned().try_into().unwrap(), Description::default());
            snap
        };
        for (title, description, kept) in [
            ("Deploy", "https://example.com/deploy", true),
            ("Deploy", "Run `deploy --prod`", true),
            ("Deploy the site", "Deploy the site.", false),
            ("采购办公用品", "采购办公用品。", false),
            ("采购办公用品", "采购办公用品：https://example.com/a", true),
        ] {
            let job = AiJob { text: "描述写上怎么做".to_owned().try_into().unwrap(), ..job() };
            let (_, shown) = asked_for(&job, titled(title), "me", vec![]);
            let got = parse(&json!({ "suggestions": [{ "number": 3, "description": description }] }).to_string(), &shown).unwrap();
            assert_eq!(!got.is_empty(), kept, "{title}: {description}");
        }
    }

    #[test]
    fn suggestions_written_in_ways_of_their_own_are_taken_as_meant() {
        let (_, shown) = asked_for(&job(), snap(), "me", vec![]);
        // One there is given a ref, and gone by it; an order with a change; no reason.
        let answer = r#"{"suggestions": [{"number": 1, "ref": "a", "title": "建好官网", "order": [4, 3], "reason": null}, {"ref": "b", "title": "看竞品", "requires": ["a"]}]}"#;
        let got = parse(answer, &shown).unwrap();
        let [Suggestion::Edit(one), Suggestion::Create(new), Suggestion::Order(order)] = got.as_slice() else { panic!("{got:?}") };
        assert_eq!((one.task, &*new.after, &*order.order), (tid(1), &[tid(1)][..], &[tid(4), tid(3)][..]));
        // Told apart from its number, it isn't another's.
        let got =
            parse(r#"{"suggestions": [{"number": 1, "ref": 3, "title": "建好官网"}, {"number": 2, "requires": [3]}]}"#, &shown).unwrap();
        let [Suggestion::Edit(_), Suggestion::Edit(two)] = got.as_slice() else { panic!("{got:?}") };
        assert_eq!((two.task, &*two.after), (tid(2), &[tid(3)][..]));
        // What comes after one there is, as theirs, said twice or not; but not where another has it the other way round.
        let answer = r#"{"suggestions": [{"number": 1, "required_by": [3, 4, "a"], "reason": "先做"}, {"number": 3, "requires": [1]}, {"ref": "a", "title": "看竞品", "requires": [2]}]}"#;
        let got = parse(answer, &shown).unwrap();
        let [Suggestion::Edit(three), Suggestion::Create(new), Suggestion::Edit(four)] = got.as_slice() else { panic!("{got:?}") };
        assert_eq!((three.task, &*three.after, &*new.after), (tid(3), &[tid(1)][..], &[tid(2), tid(1)][..]));
        assert_eq!((four.task, &*four.after, four.reason.as_str()), (tid(4), &[tid(1)][..], "先做"));
        // Split into a step that comes before it, whatever is said of it too; and a word of the whole.
        let answer = r#"{"suggestions": [{"number": 1, "required_by": ["a"]}, {"ref": "a", "title": "看竞品", "required_by": [1]}, {"reason": "先看再做"}]}"#;
        let got = parse(answer, &shown).unwrap();
        let [Suggestion::Create(new)] = got.as_slice() else { panic!("{got:?}") };
        assert_eq!((&*new.after, &*new.before), (&[][..], &[tid(1)][..]));
        // Nothing comes of one that goes: not its order, nor what comes after it, nor a word of it in another's.
        for answer in [
            r#"[{"number": 1, "required_by": [3]}, {"number": 3, "title": "采购"}]"#,
            r#"[{"ref": "a", "title": "看竞品", "order": [4, 3]}, {"number": 3, "title": "采购", "requires": ["a"]}]"#,
            r#"[{"ref": "a", "title": "看竞品"}, {"number": 3, "title": "采购", "required_by": ["a"]}]"#,
        ] {
            let (got, _) = read(&format!(r#"{{"suggestions": {answer}}}"#), &shown, &BTreeSet::from([0])).unwrap();
            let [Suggestion::Edit(three)] = got.as_slice() else { panic!("{answer}: {got:?}") };
            assert_eq!((three.task, three.title.as_ref().map(Title::as_str), three.after.len()), (tid(3), Some("采购"), 0), "{answer}");
        }
        let other = r#"{"suggestions": [{"number": 1, "required_by": [3]}, {"number": 1, "requires": [3]}]}"#;
        assert_eq!(parse(other, &shown).unwrap_err(), "修改事项 #1 的建议不能包含 required_by，后续须写在后续事项自身的 requires 中");
    }

    #[test]
    fn of_tasks_alone_the_others_are_only_for_these_to_come_after() {
        let (_, shown) = asked_for(&AiJob { tasks: vec![tid(1)], ..job() }, snap(), "me", vec![]);
        let answer = r##"{"suggestions": [{"ref": "a", "title": "看竞品", "requires": [3], "required_by": [1, 2, "#4"]}, {"number": 2, "done": true}]}"##;
        let got = parse(answer, &shown).unwrap();
        let [Suggestion::Create(new)] = got.as_slice() else { panic!("{got:?}") };
        assert_eq!((&*new.after, &*new.before), (&[tid(3)][..], &[tid(1)][..]));
    }

    #[test]
    fn a_repeat_can_be_backdated_to_the_epoch_but_not_before() {
        let (_, shown) = asked_for(&job(), snap(), "me", vec![]);
        let answer = |date| json!({"suggestions": [{"number": 4, "done": date}]}).to_string();
        assert_eq!(parse(&answer("1969-12-31"), &shown).unwrap_err(), "完成日期不能早于 1970-01-01（done）");
        let got = parse(&answer("1970-01-01"), &shown).unwrap();
        let [Suggestion::Edit(edit)] = got.as_slice() else { panic!("{got:?}") };
        assert_eq!(edit.done, Some(CompletionMark::Date(Date::utc(0))));
    }

    #[test]
    fn shows_the_folder() {
        let (prompt, shown) = asked_for(&job(), snap(), "me", vec![]);
        let input: Value = serde_json::from_str(&prompt.user).unwrap();
        assert_eq!(input["folder"], "/官网");
        assert_eq!(input["request"], "整理一下");
        assert_eq!(input["subfolders"], json!(["/官网/文档"]));
        assert_eq!(
            input["open_tasks"][1],
            json!({ "number": 2, "title": "写官网文档", "due": "2026-11-20 18:00", "remind": 30, "requires": [1] })
        );
        assert_eq!(input["open_tasks"][2]["description"].as_str().unwrap().len(), 18_000 * 3);
        assert_eq!(
            input["open_tasks"][3],
            json!({ "number": 4, "title": "也长", "description_omitted": true, "due": "2026-11-09", "repeat": "1w", "repeat_from": "done", "repeat_until": "2026-12-31" })
        );
        assert_eq!(input["done_tasks"], json!([{ "number": 5, "title": "订机票" }]));
        assert_eq!(input["open_tasks"].as_array().unwrap().len(), 4);
        assert!(shown.tasks[&3] == Seen::Open { described: true } && shown.tasks[&4] == Seen::Open { described: false });
        assert!(
            input.get("notes").is_none() && prompt.system == format!("{}\n\nreason 都用简体中文写。", shown.says.fit(SYSTEM)),
            "no notes, no word of them"
        );
        assert!(input.get("subfolder_tasks").is_none(), "none in its folders");
    }

    #[test]
    fn gives_the_notes_with_what_to_make_of_them() {
        let notes = vec![json!({ "folder": "/", "text": "标题用英文" }), json!({ "folder": "/官网", "text": "按页面拆开" })];
        let (prompt, shown) = asked_for(&job(), snap(), "me", notes.clone());
        let input: Value = serde_json::from_str(&prompt.user).unwrap();
        assert_eq!(input["notes"], json!(notes));
        let system = shown.says.fit(SYSTEM);
        assert_eq!(prompt.system, format!("{system}\n\n{}\n\nreason 都用简体中文写。", super::super::organize::NOTES));
    }

    #[test]
    fn asks_for_the_reasons_in_the_users_language() {
        let (prompt, _) = i18n::answering_blocking(Language::En, || asked_for(&job(), snap(), "me", vec![]));
        assert!(prompt.system.ends_with("\n\nreason 都用英文写。"), "{}", prompt.system);
    }

    #[test]
    fn reads_each_kind() {
        let (_, shown) = asked_for(&job(), snap(), "me", vec![]);
        let ok = r#"{"suggestions": [
            {"number": 1, "title": "建好官网", "description": "做一个官网。", "due": "2026-11-20", "requires": ["a"], "reason": "标题以动作开头"},
            {"number": 2, "due": "2026-11-21 09:00", "folder": "/官网/文档", "requires": [1], "drop_requires": [4], "reason": "推迟一天"},
            {"number": 4, "title": "短", "done": true, "clear": ["repeat"], "reason": "描述没发来"},
            {"number": 3, "delete": true, "title": "删了", "reason": "重复了"},
            {"ref": "a", "title": "选域名", "due": "2026-11-15 10:00", "remind": 60, "required_by": [2], "reason": "要先有域名"},
            {"number": 5, "done": false, "requires": [1], "reason": "还没订"},
            {"order": [2, 1], "reason": "反过来"}
        ]}"#;
        let s = parse(ok, &shown).unwrap();
        let [
            Suggestion::Edit(a),
            Suggestion::Edit(b),
            Suggestion::Edit(c),
            Suggestion::Delete(d),
            Suggestion::Create(e),
            Suggestion::Edit(f),
            Suggestion::Order(g),
        ] = s.as_slice()
        else {
            panic!("{s:?}")
        };
        assert_eq!(a.title.as_ref().unwrap().as_str(), "建好官网");
        assert_eq!(a.after, [e.create]);
        assert_eq!(a.was.title.as_str(), "官网");
        // Moved on, the reminder stays; an existing link is not added again, nor a missing one removed.
        let due = b.due.clone().flatten().unwrap();
        assert_eq!((due.date.as_str(), due.at.unwrap().remind_before), ("2026-11-21", vec![30]));
        assert_eq!(b.folder, Some(Some(FolderId(id(101).parse().unwrap()))));
        assert!(b.after.is_empty() && b.unlink.is_empty());
        // Not having seen the description, no new title.
        assert!(c.title.is_none() && c.done == Some(CompletionMark::State(true)));
        assert_eq!(c.due.clone().flatten().unwrap().repeat, None);
        assert_eq!(d.delete, tid(3));
        assert_eq!(e.before, [tid(2)]);
        assert_eq!(e.due.as_ref().unwrap().at.as_ref().unwrap().remind_before, [60]);
        assert!(f.done == Some(CompletionMark::State(false)) && f.after == [tid(1)]);
        assert_eq!(g.order, [tid(2), tid(1)]);
        // Given twice, a task's suggestion is one, the later's way where they differ.
        let twice = r#"{"suggestions": [
            {"number": 1, "title": "a", "requires": [3], "clear": ["due"], "reason": "一"}, {"number": 1, "drop_requires": [], "reason": "空"},
            {"number": 1, "title": "b", "description": "c", "due": "2026-12-01", "reason": "二"}
        ]}"#;
        let merged = parse(twice, &shown).unwrap();
        let [Suggestion::Edit(e)] = merged.as_slice() else { panic!("{merged:?}") };
        assert_eq!((e.title.as_ref().unwrap().as_str(), e.description.as_ref().unwrap().as_str()), ("b", "c"));
        assert_eq!(e.due.clone().flatten().unwrap().date.as_str(), "2026-12-01");
        assert_eq!((e.after.as_slice(), e.reason.as_str()), ([tid(3)].as_slice(), "一；二"));
        // The parts of a repeat given change, the rest stays, also given in two.
        let repeat = |answer: &str, shown: &Shown| {
            let s = parse(answer, shown).unwrap();
            let [Suggestion::Edit(e)] = s.as_slice() else { panic!("{s:?}") };
            let r = e.due.clone().flatten().unwrap().repeat.unwrap();
            (r.every.get(), r.from, r.until.map(String::from))
        };
        let twice =
            r#"{"suggestions": [{"number": 4, "repeat_until": "2026-12-19", "reason": ""}, {"number": 4, "repeat": "2w", "reason": ""}]}"#;
        assert_eq!(repeat(twice, &shown), (2, RepeatFrom::Done, Some("2026-12-19".into())));
        let cleared = r#"{"suggestions": [{"number": 4, "clear": ["repeat_until"], "reason": ""}]}"#;
        assert_eq!(repeat(cleared, &shown), (1, RepeatFrom::Done, None));
        // The due date cleared takes its repeat along, also what an earlier suggestion set of it.
        for answer in [
            r#"{"suggestions": [{"number": 4, "clear": ["due"], "reason": ""}]}"#,
            r#"{"suggestions": [{"number": 4, "clear": ["due", "repeat_until"], "reason": ""}]}"#,
            r#"{"suggestions": [{"number": 4, "repeat_until": "2026-12-19", "reason": ""}, {"number": 4, "clear": ["due"], "reason": ""}]}"#,
        ] {
            let s = parse(answer, &shown).unwrap();
            let [Suggestion::Edit(e)] = s.as_slice() else { panic!("{s:?}") };
            assert_eq!(e.due, Some(None), "{answer}");
        }
        // Set and cleared in one suggestion, it is cleared, whether the task repeated or not.
        let both = r#"{"suggestions": [{"number": NUMBER, "repeat": "2d", "repeat_until": "2026-12-19", "clear": ["repeat_until"], "reason": ""}]}"#;
        assert_eq!(repeat(&both.replace("NUMBER", "4"), &shown), (2, RepeatFrom::Done, None));
        let (_, nothing) =
            asked_for(&job(), Snapshot { tasks: vec![task(1, "x", json!({ "due": { "date": "2026-11-09" } }))], ..snap() }, "me", vec![]);
        assert_eq!(repeat(&both.replace("NUMBER", "1"), &nothing), (2, RepeatFrom::Due, None));
        // A last day cleared where there is none changes nothing.
        assert!(parse(r#"{"suggestions": [{"number": 1, "clear": ["repeat_until"], "reason": ""}]}"#, &nothing).unwrap().is_empty());
        // What changes nothing goes.
        let same = r#"{"suggestions": [{"number": 1, "title": "官网", "reason": ""}, {"number": 5, "done": true, "reason": ""}, {"order": [1, 2], "reason": ""}]}"#;
        assert!(parse(same, &shown).unwrap().is_empty());
    }

    #[test]
    fn keeps_the_references_to_attachments_a_new_description_drops() {
        let mut s = snap();
        let (picture, sheet) = (
            "[图片 \\[1\\].png](attachment:00000000-0000-7000-8000-000000000201)",
            "[表格.csv](attachment:00000000-0000-7000-8000-000000000202)",
        );
        s.tasks[0].description = Description::try_from(format!("看 {picture}，还有 {sheet} 和 {picture}")).unwrap();
        let (prompt, shown) = asked_for(&job(), s, "me", vec![]);
        assert_eq!(prompt.system, format!("{}\n\n{REFERENCES}\n\nreason 都用简体中文写。", shown.says.fit(SYSTEM)));
        // What is left of the picture's is no reference.
        let rewritten = format!("做官网，见 {sheet}，图见 (attachment:00000000-0000-7000-8000-000000000201)");
        let answer = format!(r#"{{"suggestions": [{{"number": 1, "description": "{rewritten}", "reason": ""}}]}}"#);
        let suggested = parse(&answer, &shown).unwrap();
        let [Suggestion::Edit(e)] = suggested.as_slice() else { panic!("{suggested:?}") };
        assert_eq!(e.description.as_ref().unwrap().as_str(), format!("{rewritten}\n\n{picture}"));
    }

    #[test]
    fn default_reminders_go_by_a_first_due_date_only() {
        let own = json!({ "start": "2026-11-10", "start_time": "09:00", "start_reminders": [{ "before": 30 }], "remind_at": [{ "date": "2026-11-12", "time": "10:00" }] });
        let full: Vec<Value> = (0..100).map(|m| json!({ "date": "2026-11-12", "time": format!("{:02}:{:02}", m / 60, m % 60) })).collect();
        let mut snap = snap();
        snap.tasks[0] = task(1, "官网", own);
        snap.tasks[2] = task(3, "长的", json!({ "remind_at": full }));
        let mut job = job();
        job.reminders = Some(
            serde_json::from_value(json!({ "timed": [{ "before": 60 }], "dated": [], "dated_start": [{ "days": 1, "time": "20:00" }] }))
                .unwrap(),
        );
        let (_, shown) = asked_for(&job, snap, "me", vec![]);
        let s = parse(
            r#"{"suggestions": [{"number": 1, "due": "2026-11-20 18:00", "reason": ""}, {"number": 3, "due": "2026-11-20 18:00", "reason": ""}, {"number": 2, "start": "2026-11-13", "reason": ""}]}"#,
            &shown,
        )
        .unwrap();
        let [Suggestion::Edit(a), Suggestion::Edit(c), Suggestion::Edit(b)] = s.as_slice() else { panic!("{s:?}") };
        // Given a start, those by a start on a date alone.
        assert_eq!(b.start_reminders, Some(vec![serde_json::from_value(json!({ "days": 1, "time": "20:00" })).unwrap()]));
        // Those it has by the start and at a time of its own stay.
        assert_eq!(a.due.clone().flatten().unwrap().at.unwrap().remind_before, [60]);
        assert!(a.start_reminders.is_none() && a.remind_at.is_none());
        // With 100 of its own, it gets none.
        assert!(c.due.clone().flatten().unwrap().at.unwrap().remind_before.is_empty());
    }

    #[test]
    fn sets_and_clears_start_dates() {
        let mut snap = snap();
        snap.tasks[0] = task(1, "官网", json!({ "start": "2026-11-10", "start_time": "09:00", "start_reminders": [{ "before": 30 }] }));
        let (_, shown) = asked_for(&job(), snap, "me", vec![]);
        let s = parse(
            r#"{"suggestions": [
                {"number": 2, "start": "2026-11-13", "remind": "start 12:00", "reason": ""},
                {"number": 1, "clear": ["start"], "reason": ""},
                {"title": "订酒店", "start": "2026-11-12 09:00", "remind": "start 30m", "reason": ""}
            ]}"#,
            &shown,
        )
        .unwrap();
        let [Suggestion::Edit(b), Suggestion::Edit(a), Suggestion::Create(c)] = s.as_slice() else { panic!("{s:?}") };
        // Given reminders take the place of those by the due date too.
        assert_eq!((b.start.clone(), b.start_time.clone()), (Some(Some(Date::try_from("2026-11-13".to_owned()).unwrap())), Some(None)));
        assert_eq!(serde_json::to_value(&b.start_reminders).unwrap(), json!([{ "days": 0, "time": "12:00" }]));
        assert_eq!(b.due.clone().flatten().unwrap().at.unwrap().remind_before, Vec::<u32>::new());
        assert_eq!(b.was.start, None);
        assert_eq!((a.start.clone(), a.start_time.clone()), (Some(None), Some(None)));
        assert_eq!((c.start.as_ref().unwrap().as_str(), c.start_time.as_ref().unwrap().as_str()), ("2026-11-12", "09:00"));
        assert_eq!(serde_json::to_value(&c.start_reminders).unwrap(), json!([{ "before": 30 }]));
        // The start it has already is no change.
        let same = parse(r#"{"suggestions": [{"number": 1, "start": "2026-11-10 09:00", "reason": ""}]}"#, &shown).unwrap();
        assert!(same.is_empty(), "{same:?}");
    }

    #[test]
    fn adds_and_removes_tags() {
        let mut snap = snap();
        snap.tasks[0] = task(1, "官网", json!({ "tags": ["早上", "电话"] }));
        let (prompt, shown) = asked_for(&job(), snap, "me", vec![]);
        let input: Value = serde_json::from_str(&prompt.user).unwrap();
        assert_eq!(input["open_tasks"][0]["tags"], json!(["早上", "电话"]));
        fn tags(v: &[Tag]) -> Vec<&str> {
            v.iter().map(Tag::as_str).collect()
        }
        let s = parse(
            r#"{"suggestions": [
                {"number": 1, "tags": ["电话", "出门", "出门"], "drop_tags": ["早上", "工作"], "reason": ""},
                {"number": 2, "tags": ["电话"], "reason": ""},
                {"ref": "a", "title": "打电话", "tags": ["电话"], "reason": ""}
            ]}"#,
            &shown,
        )
        .unwrap();
        let [Suggestion::Edit(a), Suggestion::Edit(b), Suggestion::Create(c)] = s.as_slice() else { panic!("{s:?}") };
        assert_eq!((tags(&a.tag), tags(&a.untag), tags(&a.was.tags)), (vec!["出门"], vec!["早上"], vec!["早上", "电话"]));
        assert_eq!((tags(&b.tag), tags(&b.untag)), (vec!["电话"], Vec::<&str>::new()));
        assert_eq!(tags(&c.tags), vec!["电话"]);
        // Those it has already are no change.
        let same = parse(r#"{"suggestions": [{"number": 1, "tags": ["电话"], "drop_tags": ["出门"], "reason": ""}]}"#, &shown).unwrap();
        assert!(same.is_empty(), "{same:?}");
        let all = json!({"suggestions": [{"number": 2, "tags": (0..11).map(|i| format!("t{i}")).collect::<Vec<_>>()}]});
        assert_eq!(parse(&all.to_string(), &shown).unwrap_err(), "事项 #2 的标签最多 10 个");
        assert!(parse(r#"{"suggestions": [{"number": 5, "tags": ["电话"]}]}"#, &shown).unwrap_err().contains("已完成"));
    }

    #[test]
    fn what_waits_for_a_new_task_left_out_no_longer_does() {
        let (_, shown) = asked_for(&job(), snap(), "me", vec![]);
        let answer = r#"{"suggestions": [{"ref": "h", "title": "每天喝水", "reason": ""}, {"ref": "w", "title": "写周报", "requires": ["h", 1], "reason": ""}]}"#;
        let (left, created) = read(answer, &shown, &BTreeSet::from([0])).unwrap();
        let [Suggestion::Create(week)] = left.as_slice() else { panic!("{left:?}") };
        assert_eq!((week.title.as_str(), week.after.as_slice()), ("写周报", [tid(1)].as_slice()));
        assert_eq!(created.keys().collect::<Vec<_>>(), [&1]);
    }

    #[test]
    fn refuses_what_could_not_be_applied() {
        let (_, shown) = asked_for(&job(), snap(), "me", vec![]);
        let err = |s: &str| parse(&format!(r#"{{"suggestions": [{s}]}}"#), &shown).err().unwrap();
        assert_eq!(err(r#"{"number": 6, "title": "x", "reason": ""}"#), "结果引用了不在该文件夹中的事项 #6");
        let mut dated = snap();
        dated.tasks[0] = task(1, "官网", json!({ "start": "2026-11-10" }));
        let (_, on_a_day) = asked_for(&job(), dated, "me", vec![]);
        assert_eq!(
            parse(r#"{"suggestions": [{"number": 1, "remind": "start 30m", "reason": ""}]}"#, &on_a_day).err().unwrap(),
            "事项 #1：提前多久的提醒需要具体的可做时间（remind）"
        );
        assert_eq!(err(r#"{"number": 1, "requires": [2], "reason": ""}"#), "建议将 #2 设为 #1 的前置，但这样依赖将成环");
        // Turned round, there is no cycle.
        assert_eq!(
            parse(
                r#"{"suggestions": [{"number": 1, "requires": [2], "reason": ""}, {"number": 2, "drop_requires": [1], "reason": ""}]}"#,
                &shown
            )
            .unwrap()
            .len(),
            2
        );
        assert_eq!(err(r#"{"number": 1, "folder": "/别处", "reason": ""}"#), "建议将 #1 移到 /别处，但它不是该文件夹，也不在该文件夹中");
        assert_eq!(err(r#"{"number": 5, "due": "2026-11-20", "reason": ""}"#), "事项 #5 已完成，须先重新打开才能修改");
        // A task deleted takes its dependencies with it: none are suggested for it.
        let deleting = parse(
            r#"{"suggestions": [{"number": 2, "delete": true, "reason": ""}, {"number": 3, "requires": [2], "reason": ""}]}"#,
            &shown,
        );
        assert!(matches!(deleting.unwrap().as_slice(), [Suggestion::Delete(d)] if d.delete == tid(2)));
        assert_eq!(err(r#"{"number": 3, "remind": 10, "reason": ""}"#), "事项 #3：该事项未设截止时间，无法设置提醒（remind）");
        // Due after the last day it would repeat on, a suggestion can't be taken.
        assert_eq!(
            err(r#"{"number": 4, "repeat": "1w", "repeat_until": "2026-11-01", "reason": ""}"#),
            "事项 #4：重复到不能早于截止日期（repeat_until）"
        );
        assert_eq!(
            err(r#"{"title": "新的", "due": "2026-12-20", "repeat": "1d", "repeat_until": "2026-12-19", "reason": ""}"#),
            "新事项“新的”：重复到不能早于截止日期（due）"
        );
        assert_eq!(err(r#"{"title": "新的", "requires": ["b"], "reason": ""}"#), "结果中无 ref 为“b”的新事项");
        assert_eq!(err(r#"{"order": [1, 5], "reason": ""}"#), "调整顺序只能排未完成的事项，#5 已完成");
        assert!(err(r#"{"number": 1, "title": "a", "note": "x"}"#).starts_with("模型返回的结果不符合格式"));
    }

    #[test]
    fn restyles_the_folder_and_those_inside_it() {
        let blue = FolderColor::try_from("blue".to_owned()).unwrap();
        let mut s = snap();
        s.folders[1].color = Some(blue);
        let (chat, shown) = asked_for(&job(), s.clone(), "me", vec![]);
        let input: Value = serde_json::from_str(&chat.user).unwrap();
        assert_eq!(input["looks"], json!([{ "folder": "/官网" }, { "folder": "/官网/文档", "color": "blue" }]));
        let styles = |s: &str| parse(&format!(r#"{{"suggestions": [{s}]}}"#), &shown);
        // Split, and the path written another way, it is one; what it has already is left out.
        let got = styles(
            r#"{"folder": "/官网/文档", "icon": "book", "color": "blue", "reason": "配上图标。"}, {"folder": "官网/文档/", "color": "green", "reason": "改成绿色。"}"#,
        )
        .unwrap();
        let [Suggestion::Style(r)] = got.as_slice() else { panic!("{got:?}") };
        assert_eq!(r.style, s.folders[1].id);
        assert_eq!((r.color.map(|c| c.map(String::from)), r.icon), (Some(Some("green".into())), Some(Some(FolderIcon::Book))));
        assert_eq!((r.was.color, r.was.icon, r.reason.as_str()), (Some(blue), None, "配上图标；改成绿色。"));
        let got = styles(r#"{"folder": "/官网", "clear": ["color"], "icon": "code", "reason": ""}"#).unwrap();
        assert!(matches!(got.as_slice(), [Suggestion::Style(r)] if r.color.is_none() && r.icon == Some(Some(FolderIcon::Code))));
        let got = styles(r#"{"folder": "/官网/文档", "clear": ["color"], "reason": ""}"#).unwrap();
        assert!(matches!(got.as_slice(), [Suggestion::Style(r)] if r.color == Some(None)));
        // Kept with the job, back to the default stays that, apart from leaving it as it is.
        let kept: Vec<Suggestion> = serde_json::from_value(serde_json::to_value(&got).unwrap()).unwrap();
        assert_eq!(kept, got);
        assert!(styles(r#"{"folder": "/官网/文档", "color": "blue", "reason": ""}"#).unwrap().is_empty(), "as it is");
        let err = |s: &str| styles(s).err().unwrap();
        assert_eq!(
            err(r#"{"folder": "/别处", "color": "red", "reason": ""}"#),
            "建议修改 /别处 的颜色和图标，但它不是该文件夹或其中的子文件夹"
        );
        let mixed = "修改文件夹颜色和图标的建议只能包含 folder、color、icon、clear 和 reason";
        assert_eq!(err(r#"{"number": 1, "folder": "/官网", "color": "red", "reason": ""}"#), mixed);
        assert_eq!(err(r#"{"order": [2, 1], "color": "red", "reason": ""}"#), mixed);
        // Not hidden by merging into a suggestion for the same folder.
        assert_eq!(
            err(r#"{"folder": "/官网", "color": "red", "reason": ""}, {"folder": "/官网", "ref": "a", "icon": "book", "reason": ""}"#),
            mixed
        );
        assert_eq!(err(r#"{"icon": "book", "reason": ""}"#), "修改颜色和图标的建议缺少 folder");

        // Shared with the user, the folder itself is its owner's to restyle, and not shown as one to; what
        // is inside it is the user's too. Suggested all the same, it is left out, and the rest kept.
        s.shares = vec![Share { folder_id: s.folders[0].id, owner: "alice".into(), members: vec!["me".into()], viewers: vec![] }];
        s.people = vec![Person { id: "alice".into(), username: "alice".into(), display_name: "Alice".into() }];
        let (chat, shown) = asked_for(&job(), s.clone(), "me", vec![]);
        let input: Value = serde_json::from_str(&chat.user).unwrap();
        assert_eq!(input["looks"], json!([{ "folder": "@alice/官网/文档", "color": "blue" }]));
        let styles = |s: &str| parse(&format!(r#"{{"suggestions": [{s}]}}"#), &shown);
        let got = styles(
            r#"{"folder": "@alice/官网", "icon": "book", "reason": ""}, {"folder": "@alice/官网/文档", "icon": "book", "reason": ""}"#,
        );
        assert!(matches!(got.unwrap().as_slice(), [Suggestion::Style(r)] if r.style == s.folders[1].id));
        assert!(styles(r#"{"folder": "/", "icon": "book", "reason": ""}"#).unwrap().is_empty(), "the root has none");
        // Tidying the root, not what is inside it either: only the user's own.
        let (chat, shown) = asked_for(&AiJob { folder_id: None, ..job() }, s.clone(), "me", vec![]);
        let input: Value = serde_json::from_str(&chat.user).unwrap();
        assert_eq!(input["looks"], json!([{ "folder": "/别处" }]));
        let got = parse(
            r#"{"suggestions": [{"folder": "@alice/官网/文档", "icon": "book", "reason": ""}, {"folder": "/别处", "icon": "book", "reason": ""}]}"#,
            &shown,
        );
        assert!(matches!(got.unwrap().as_slice(), [Suggestion::Style(r)] if r.style == s.folders[2].id));
        // The user's own, shared with others, is theirs.
        s.shares[0] = Share { folder_id: s.folders[0].id, owner: "me".into(), members: vec!["alice".into()], viewers: vec![] };
        let (_, shown) = asked_for(&job(), s, "me", vec![]);
        assert_eq!(parse(r#"{"suggestions": [{"folder": "/官网", "icon": "book", "reason": ""}]}"#, &shown).unwrap().len(), 1);
    }

    #[test]
    fn a_folder_archived_inside_it_is_left_alone() {
        let mut s = snap();
        s.tasks.push(task(7, "写安装说明", json!({ "folder_id": id(101) })));
        s.folders.iter_mut().find(|f| f.name.as_str() == "文档").unwrap().archived_at = Some(1);
        let (chat, shown) = asked_for(&job(), s, "me", vec![]);
        assert!(!chat.user.contains("写安装说明"), "{}", chat.user);
        for suggested in
            [r#"{"number": 1, "folder": "/官网/文档", "reason": ""}"#, r#"{"folder": "/官网/文档", "icon": "book", "reason": ""}"#]
        {
            assert!(parse(&format!(r#"{{"suggestions": [{suggested}]}}"#), &shown).is_err(), "{suggested}");
        }
    }

    #[test]
    fn shows_the_tasks_in_its_folders_of_its_place_only() {
        let mut s = snap();
        s.tasks.push(task(7, "写安装说明", json!({ "folder_id": id(101), "due": { "date": "2026-11-05" } })));
        s.tasks.push(task(8, "列提纲", json!({ "folder_id": id(101), "done_at": 2 })));
        // Alice's numbers are hers: her #1 is not the user's.
        s.folders.push(
            serde_json::from_value(
                json!({ "id": id(103), "parent_id": null, "name": "装修", "sort_key": "a0", "created_at": 0, "updated_at": 0 }),
            )
            .unwrap(),
        );
        s.tasks.push(task(1, "买瓷砖", json!({ "id": id(201), "folder_id": id(103) })));
        // Nor in a folder of the user's own they share, whose tasks can't be linked with the rest.
        s.folders.push(
            serde_json::from_value(
                json!({ "id": id(104), "parent_id": null, "name": "家务", "sort_key": "a0", "created_at": 0, "updated_at": 0 }),
            )
            .unwrap(),
        );
        s.tasks.push(task(9, "交物业费", json!({ "folder_id": id(104) })));
        s.shares = vec![
            Share { folder_id: s.folders[3].id, owner: "alice".into(), members: vec!["me".into()], viewers: vec![] },
            Share { folder_id: s.folders[4].id, owner: "me".into(), members: vec!["alice".into()], viewers: vec![] },
        ];
        s.people = vec![Person { id: "alice".into(), username: "alice".into(), display_name: "Alice".into() }];
        let root = AiJob { folder_id: None, ..job() };
        let (chat, shown) = asked_for(&root, s.clone(), "me", vec![]);
        let input: Value = serde_json::from_str(&chat.user).unwrap();
        let listed = |key: &str| -> Vec<(i64, String)> {
            let folder = |t: &Value| t["folder"].as_str().unwrap_or_default().to_owned();
            input[key].as_array().unwrap().iter().map(|t| (t["number"].as_i64().unwrap(), folder(t))).collect()
        };
        assert_eq!(listed("open_tasks"), [(6, String::new())]);
        let inside = ["/官网", "/官网", "/官网", "/官网", "/官网/文档"].map(str::to_owned);
        assert_eq!(listed("subfolder_tasks"), [1, 2, 3, 4, 7].into_iter().zip(inside).collect::<Vec<_>>());
        assert_eq!(
            input["done_tasks"],
            json!([{ "number": 8, "title": "列提纲", "folder": "/官网/文档" }, { "number": 5, "title": "订机票", "folder": "/官网" }])
        );

        // However many folders come before theirs.
        let mut many = s.clone();
        many.folders.extend((0..FOLDERS_SHOWN as i64).map(|n| {
            serde_json::from_value::<Folder>(
                json!({ "id": id(1000 + n), "parent_id": null, "name": format!("空{n}"), "sort_key": "Zz", "created_at": 0, "updated_at": 0 }),
            )
            .unwrap()
        }));
        let (chat, _) = asked_for(&root, many, "me", vec![]);
        let input: Value = serde_json::from_str(&chat.user).unwrap();
        assert_eq!(input["subfolder_tasks"].as_array().unwrap().len(), 5);

        // Out of a folder into the root, the folder tidied; ordered only among the root's own.
        let got = parse(r#"{"suggestions": [{"number": 7, "folder": "/", "due": "2026-11-07", "reason": ""}]}"#, &shown).unwrap();
        let [Suggestion::Edit(e)] = got.as_slice() else { panic!("{got:?}") };
        assert_eq!((e.folder, e.was.folder_id), (Some(None), Some(FolderId(id(101).parse().unwrap()))));
        assert_eq!(
            parse(r#"{"suggestions": [{"order": [7, 6], "reason": ""}]}"#, &shown).unwrap_err(),
            "调整顺序只能排列该文件夹自身的事项，#7 在 /官网/文档"
        );
        // Tidying a folder, up out of one inside it.
        let (_, shown) = asked_for(&job(), s, "me", vec![]);
        let got = parse(r#"{"suggestions": [{"number": 7, "folder": "/官网", "reason": ""}]}"#, &shown).unwrap();
        let [Suggestion::Edit(e)] = got.as_slice() else { panic!("{got:?}") };
        assert_eq!(e.folder, Some(Some(FolderId(id(100).parse().unwrap()))));
    }

    #[test]
    fn lists_the_colours_and_icons_there_are() {
        let listed = |after: &str| {
            let rest = &SYSTEM[SYSTEM.find(after).unwrap() + after.len()..];
            rest[..rest.find(" 之一").unwrap()].split('、').map(str::to_owned).collect::<Vec<_>>()
        };
        assert_eq!(listed("color 是 "), ColorPreset::ALL.iter().map(|c| c.as_str()).collect::<Vec<_>>());
        assert_eq!(listed("icon 只能是 "), FolderIcon::ALL.iter().map(|i| i.as_str()).collect::<Vec<_>>());
    }

    #[test]
    fn takes_only_a_date_of_its_own_for_a_task_due_some_days_after_its_prerequisites() {
        let tasks = vec![
            task(1, "拿到发票", json!({})),
            task(2, "报销", json!({ "due_after": { "days": 7 } })),
            task(3, "复诊", json!({ "due_after": { "days": 7 }, "unlocked_on": "2026-11-25", "due": { "date": "2026-12-02" } })),
        ];
        let dependencies = vec![Dependency { before: tasks[0].id, after: tasks[1].id, created_at: 0 }];
        let (_, shown) = asked_for(&job(), Snapshot { tasks, dependencies, folders: snap().folders, ..Default::default() }, "me", vec![]);
        let answer = json!({ "suggestions": [
            { "number": 2, "clear": ["due"], "reason": "" },
            { "number": 3, "due": "2026-12-02", "reason": "" },
        ] });
        let dues: Vec<_> = parse(&answer.to_string(), &shown)
            .unwrap()
            .into_iter()
            .map(|s| match s {
                Suggestion::Edit(e) => (e.task, json!(e.due)),
                _ => panic!("edits only"),
            })
            .collect();
        assert_eq!(dues, [(tid(3), json!({ "date": "2026-12-02" }))]);
    }

    #[test]
    fn suggests_no_more_than_one_change_takes() {
        let tasks: Vec<Task> = (1..=50).map(|n| task(n, &format!("t{n}"), json!({}))).collect();
        let (_, shown) = asked_for(&job(), Snapshot { tasks, folders: snap().folders, ..Default::default() }, "me", vec![]);
        // Each task after every one before it: 1225 links, a DAG still.
        let all: Vec<Value> = (2..=50).map(|n| json!({ "number": n, "requires": (1..n).collect::<Vec<_>>(), "reason": "" })).collect();
        assert_eq!(
            parse(&json!({ "suggestions": all }).to_string(), &shown).err().unwrap(),
            "建议的修改过多，无法一次应用，请缩小范围后重试"
        );
    }
}
