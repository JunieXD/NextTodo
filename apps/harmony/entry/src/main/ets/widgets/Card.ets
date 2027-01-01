import {
  AcrossBar, BadgeView, Bar, Block, CardView, DayGroup, DayHead, DayList, DayLists, FolderRow, MonthDay, MonthPage,
  MonthView, MonthWeek, PluginCardButton, PluginCardView, RowTone, TaskRow, TimelineView, TimeRow, Tone, Turns,
  WeeksView, WeekView,
} from './View';

/** Above a day's number in the “月历” card. */
const DAY_TOP = 2;

/** How far the content keeps from the card's sides, and from its top. */
const EDGE = 14;
const TOP = 10;

/** Where the title starts: the circle, and the space after it. */
const CIRCLE = 36;

/** The time grid's hours' column: as wide as `20:00` in bold, and its margin. */
const GUTTER = 34;

let storage = new LocalStorage();

/** The page of the cards of every kind (docs/harmonyos.md#小组件): it draws what the app's process or the
 * extension worked out. Each part is drawn in the light colours and in the dark ones, the two over each
 * other, each as opaque as `in_light` and `in_dark` say, which the system has as it is light or dark: nothing
 * may be running to draw the card again as it turns. They do the same when tapped, the one on top taking the
 * tap. */
@Entry(storage)
@Component
struct Card {
  @LocalStorageProp('view') @Watch('putAway') view: string = '';
  /** The folders the card can be switched to are in place of what it shows: until one is picked, or the card is drawn again. */
  @State picking: boolean = false;
  /** The day picked on the “一周” card, or on the “月历” card without titles, on the day `turnedOn`: past it, today. */
  @State picked: string = '';
  /** How many weeks or months a calendar's card was turned from this one, on the day `turnedOn`: past it, this one again. */
  @State turned: number = 0;
  @State turnedOn: string = '';

  putAway(): void {
    this.picking = false;
  }

  /** Switches the card to the folder `to`, by its ID, none for all it lists. */
  turnTo(to?: string): void {
    this.putAway();
    postCardAction(this, { action: 'message', params: { turn: to ?? '' } });
  }

  /** Opens the app at `url`, `nexttodo://…`, as it opens links. */
  open(url: string): void {
    postCardAction(this, { action: 'router', abilityName: 'EntryAbility', params: { url: url } });
  }

  complete(complete: string): void {
    postCardAction(this, { action: 'call', abilityName: 'EntryAbility', params: { method: 'complete', complete: complete } });
  }

  /** 休 or 班's colours on `d`, the circle's and the letter's, as it is `picked` or not. */
  holidayOf(d: DayHead, dark: boolean, picked: boolean): string[] {
    const tone = dark ? d.dark : d.light;
    return (picked ? tone.picked : tone.holiday) ?? [];
  }

  /** Which of the `count` weeks or months of `t` the card shows. */
  shown(t: Turns, count: number): number {
    return this.turnedOn === t.today ? Math.max(0, Math.min(count - 1, t.at + this.turned)) : t.at;
  }

  shownOf(m: MonthView): number {
    return this.shown(m, m.months.length);
  }

  /** Back to this week or month from another, and to today. */
  backToday(): void {
    this.turnedOn = '';
  }

  /** The calendar's month view on `page`: on today in this month, else on the first; without titles, on the day picked. */
  calendarOf(m: MonthView, page: MonthPage): string {
    return `nexttodo://calendar/month/${m.lists !== undefined ? this.pickedOf(m) : page.first === m.months[m.at].first ? m.today : page.first}`;
  }

  /** Turns to month `to`, should there be one, picking its first day, or today in this one. */
  turn(m: MonthView, to: number): void {
    if (to < 0 || to >= m.months.length) {
      return;
    }
    this.turnedOn = m.today;
    this.turned = to - m.at;
    this.picked = to === m.at ? m.today : m.months[to].first;
  }

  /** The day the “月历” card without titles lists: the one picked while the month shown has it, else today in this month
   * and the first in another. With titles, today, to add to. */
  pickedOf(m: MonthView): string {
    if (m.lists === undefined) {
      return m.today;
    }
    const page = m.months[this.shownOf(m)];
    if (this.turnedOn === m.today && page.weeks.some((w) => w.days.some((d) => d.date === this.picked))) {
      return this.picked;
    }
    return page.first === m.months[m.at].first ? m.today : page.first;
  }

  /** Picks `date`, staying on the week or month of `t` it is turned to. */
  pick(t: Turns, date: string): void {
    if (this.turnedOn !== t.today) {
      this.turnedOn = t.today;
      this.turned = 0;
    }
    this.picked = date;
  }

  /** What `date` lists. */
  listOf(lists: DayLists, date: string): DayList {
    const list = lists.days[date];
    return {
      groups: list.groups.map((g): DayGroup => ({ title: g.title, overdue: g.overdue, rows: g.rows.map((i) => lists.rows[i]) })),
      title: list.title, note: list.note, more: list.more,
    };
  }

  /** The weeks of the “一周” or “时间轴” card, none of another. */
  weeksOf(v: CardView): WeeksView | undefined {
    return v.week ?? v.timeline;
  }

  /** Whether its header turns them. */
  turns(v: CardView): boolean {
    return (this.weeksOf(v)?.weeks.length ?? 0) > 1;
  }

  /** Which of them it shows. */
  weekOf(w?: WeeksView): number {
    return w === undefined ? 0 : this.shown(w, w.weeks.length);
  }

  /** The day picked of the week shown: until one is, and past midnight again, today, or in another week the same day of it. */
  dayOf(w: WeeksView): DayHead {
    const days = w.weeks[this.weekOf(w)];
    return (this.turnedOn === w.today ? days.find((d) => d.date === this.picked) : undefined) ?? days[w.weeks[w.at].findIndex((d) => d.date === w.today)];
  }

  /** Turns to the week `step` from the one shown, should there be one and no folders be listed, picking the same day of it, as
   * the app's does. */
  turnWeek(v: CardView, step: number): void {
    const w = this.weeksOf(v) as WeeksView;
    const to = this.weekOf(w) + step;
    if (this.picking || to < 0 || to >= w.weeks.length) {
      return;
    }
    const day = w.weeks[to - step].indexOf(this.dayOf(w));
    this.turnedOn = w.today;
    this.turned = to - w.at;
    this.picked = w.weeks[to][day].date;
  }

  /** What the title, the note and the count of more tasks open: another week on its day. */
  opensOf(v: CardView): string {
    const w = this.weeksOf(v);
    return w === undefined || this.weekOf(w) === w.at ? v.opens : `nexttodo://calendar/${v.week !== undefined ? 'week' : 'time'}/${this.dayOf(w).date}`;
  }

  /** A tap on the title: it lists the folders, or puts them away, or opens the app. */
  onTitle(v: CardView): void {
    if (v.folders !== undefined) {
      this.picking = !this.picking;
    } else {
      this.open(this.opensOf(v));
    }
  }

  // Built afresh each time the view changes, keyed by it: a builder's arguments are taken once.
  build() {
    Stack() {
      ForEach(this.view === '' ? [] : [this.view], (view: string) => {
        this.card(JSON.parse(view) as CardView)
      }, (view: string) => view)
    }
    .width('100%')
    .height('100%')
  }

  @Builder
  card(v: CardView) {
    Stack() {
      Column().width('100%').height('100%').backgroundColor(v.light.background).opacity($r('app.float.in_light'))
      Column().width('100%').height('100%').backgroundColor(v.dark.background).opacity($r('app.float.in_dark'))
      Column() {
        if (v.month !== undefined && v.month.months.length > 1) {
          // Its own header, which turns the months.
        } else if (v.title !== undefined || v.refresh || v.add) {
          // Built afresh as another week is shown, as the view is.
          ForEach([this.weekOf(this.weeksOf(v))], (i: number) => {
            Stack() {
              Column() {
                this.header(v, i, v.light)
              }.opacity($r('app.float.in_light'))
              Column() {
                this.header(v, i, v.dark)
              }.opacity($r('app.float.in_dark'))
            }
            .width('100%')
            .height(v.title !== undefined ? 46 : 36)
          }, (i: number) => `${i}`)
        } else if (v.plugin === undefined) {
          Blank().width('100%').height(TOP).onClick(() => this.open(v.opens))
        }
        if (this.picking && v.folders !== undefined) {
          this.folders(v, v.folders)
        } else if (v.note !== undefined) {
          this.note(v, v.note)
        } else if (v.plugin !== undefined) {
          Stack() {
            Column() {
              this.pluginCard(v, v.plugin, v.light, v.plugin.day)
            }.opacity($r('app.float.in_light'))
            Column() {
              this.pluginCard(v, v.plugin, v.dark, v.plugin.night)
            }.opacity($r('app.float.in_dark'))
            if (v.plugin.day !== undefined) {
              ForEach(v.plugin.buttons ?? [], (b: PluginCardButton) => {
                Column()
                  .position({ x: `${b.left * 100}%`, y: `${b.top * 100}%` })
                  .width(`${b.width * 100}%`)
                  .height(`${b.height * 100}%`)
                  .accessibilityText(b.label)
                  .onClick(() => this.open(b.opens))
              })
            }
          }
          .width('100%')
          .layoutWeight(1)
        } else if (v.week !== undefined) {
          this.week(v, v.week)
        } else if (v.timeline !== undefined) {
          this.timeline(v, v.timeline)
        } else if (v.month !== undefined) {
          this.month(v, v.month)
        } else {
          this.groups(v, v.groups ?? [], v.more)
        }
        if (v.told !== undefined) {
          Stack() {
            Column() {
              this.told(v, v.told, v.light)
            }.opacity($r('app.float.in_light'))
            Column() {
              this.told(v, v.told, v.dark)
            }.opacity($r('app.float.in_dark'))
          }
          .width('100%')
        }
      }
      .width('100%')
      .height('100%')
    }
    .width('100%')
    .height('100%')
  }

  /** ‹ or › beside a title, faint where it `turns` nothing. */
  @Builder
  arrow(v: CardView, t: Tone, back: boolean, turns: boolean, says: Resource, tap: () => void) {
    Text(back ? '‹' : '›')
      .fontSize(20 * v.scale)
      .fontColor(turns && !this.picking ? t.text : t.done)
      .width(back ? EDGE + 14 : 28)
      .height('100%')
      .textAlign(TextAlign.Center)
      .padding({ left: back ? EDGE - 4 : 0, right: back ? 0 : 10 })
      .flexShrink(0)
      .accessibilityText(says)
      .onClick(tap)
  }

  /** `今天` after ›, on a card turned to another week or month. */
  @Builder
  toToday(v: CardView, t: Tone) {
    Text($r('app.string.today'))
      .fontSize(13 * v.scale)
      .fontWeight(FontWeight.Medium)
      .fontColor(t.primary)
      .maxLines(1)
      .height('100%')
      .padding({ left: 2, right: 4 })
      .flexShrink(0)
      .onClick(() => this.backToday())
  }

  /** The title and the buttons; on a card of weeks, which shows the week `i` of them, the title between the arrows. */
  @Builder
  header(v: CardView, i: number, t: Tone) {
    Row() {
      // The title lists the folders, should there be any; the space after it opens the app still.
      Flex({ alignItems: ItemAlign.Center }) {
        if (this.turns(v)) {
          this.arrow(v, t, true, i > 0, $r('app.string.previous_week'), () => this.turnWeek(v, -1))
        }
        Text(v.title ?? '')
          .fontSize(17 * v.scale)
          .fontWeight(FontWeight.Bold)
          .fontColor(t.text)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .height('100%')
          .onClick(() => this.onTitle(v))
        if (v.folders !== undefined) {
          SymbolGlyph(this.picking ? $r('sys.symbol.chevron_up') : $r('sys.symbol.chevron_down'))
            .fontSize(16)
            .fontColor([t.secondary])
            .flexShrink(0)
            .height('100%')
            .padding({ left: 4, right: 8 })
            .onClick(() => this.onTitle(v))
        }
        if (this.turns(v)) {
          this.arrow(v, t, false, i < (this.weeksOf(v)?.weeks.length ?? 0) - 1, $r('app.string.next_week'), () => this.turnWeek(v, 1))
          if (i !== this.weeksOf(v)?.at && !this.picking) {
            this.toToday(v, t)
          }
        }
      }
      .layoutWeight(1)
      .height('100%')
      .padding({ left: this.turns(v) ? 0 : EDGE })
      .onClick(() => this.open(this.opensOf(v)))
      if (v.refresh) {
        SymbolGlyph($r('sys.symbol.arrow_2_circlepath'))
          .fontSize(20)
          .fontColor([t.secondary])
          .height('100%')
          .padding({ left: 6, right: v.add ? 6 : EDGE })
          .onClick(() => postCardAction(this, { action: 'message', params: { refresh: true } }))
      }
      if (v.add) {
        SymbolGlyph($r('sys.symbol.plus'))
          .fontSize(22)
          .fontColor([t.secondary])
          .height('100%')
          .padding({ left: 6, right: EDGE })
          // The “一周” card's adds to the day picked, in the calendar, as the “月历” card's without titles, and the others' to today.
          .onClick(() => this.open(v.week !== undefined ? `nexttodo://calendar/week/${this.dayOf(v.week).date}?add` :
            v.timeline !== undefined ? `nexttodo://calendar/time/${v.timeline.today}?add` :
            v.month !== undefined ? `nexttodo://calendar/month/${this.pickedOf(v.month)}?add` :
            v.adds ?? 'nexttodo://page/?add'))
      }
    }
    .width('100%')
    .height('100%')
    .padding({ top: v.title !== undefined ? TOP : 0 })
  }

  /** In place of what the card shows, what it can be switched to, the one shown now ticked. Tapped beside them, they are
   * put away. */
  @Builder
  folders(v: CardView, rows: FolderRow[]) {
    Stack({ alignContent: Alignment.Top }) {
      Column().width('100%').height('100%').onClick(() => this.putAway())
      List() {
        ForEach(rows, (row: FolderRow) => {
          ListItem() {
            Stack() {
              Column() {
                this.folder(v, row, row.light, v.light)
              }.opacity($r('app.float.in_light'))
              Column() {
                this.folder(v, row, row.dark, v.dark)
              }.opacity($r('app.float.in_dark'))
            }
          }
        }, (row: FolderRow) => `${row.id} ${row.shown}`)
      }
      .width('100%')
      .scrollBar(BarState.Off)
      .edgeEffect(EdgeEffect.None)
    }
    .width('100%')
    .layoutWeight(1)
  }

  @Builder
  folder(v: CardView, row: FolderRow, dot: string | undefined, t: Tone) {
    Row() {
      Stack({ alignContent: Alignment.Start }) {
        if (dot !== undefined) {
          Circle({ width: 8, height: 8 }).fill(dot)
        }
      }
      .width(20)
      Text(row.name)
        .fontSize(15 * v.scale)
        .fontWeight(row.shown ? FontWeight.Medium : FontWeight.Normal)
        .fontColor(row.shown ? t.primary : t.text)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .layoutWeight(1)
      if (row.shown) {
        SymbolGlyph($r('sys.symbol.checkmark')).fontSize(18).fontColor([t.primary])
      }
    }
    .width('100%')
    .height(40 * v.scale)
    .padding({ left: EDGE, right: EDGE })
    .onClick(() => this.turnTo(row.id))
  }

  /** The “插件卡片” card's, as Android draws it: the title, the value, the text and the progress, as much as fits; tapped,
   * it opens the plugin. */
  @Builder
  pluginCard(v: CardView, p: PluginCardView, t: Tone, picture?: string) {
    if (picture !== undefined) {
      Image(`memory://${picture}`)
        .objectFit(ImageFit.Fill)
        .width('100%')
        .height('100%')
        .accessibilityText([p.title, p.value, p.text].filter((s) => s !== undefined).join(', '))
        .onClick(() => this.open(v.opens))
    } else {
      this.plainCard(v, p, t)
    }
  }

  @Builder
  plainCard(v: CardView, p: PluginCardView, t: Tone) {
    Column() {
      if (p.title !== undefined) {
        Text(p.title)
          .fontSize(13 * v.scale)
          .fontColor(t.secondary)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      if (p.value !== undefined) {
        Text(p.value)
          .minFontSize(14 * v.scale)
          .maxFontSize(28 * v.scale)
          .fontWeight(FontWeight.Bold)
          .fontColor(t.text)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .margin({ top: 2 })
      }
      if (p.lines > 0) {
        Text(p.text)
          .fontSize(14 * v.scale)
          .fontColor(t.text)
          .maxLines(p.lines)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .margin({ top: 4 })
      }
      Blank()
      if (p.progress !== undefined) {
        // As `<nt-progress>`: the bar, `progress` of it filled in the primary colour.
        Stack({ alignContent: Alignment.Start }) {
          Row().width('100%').height(6).borderRadius(3).backgroundColor(t.divider)
          Row().width(`${p.progress * 100}%`).height(6).borderRadius(3).backgroundColor(t.primary)
        }
        .width('100%')
        .margin({ top: 10 })
      }
    }
    .width('100%')
    .height('100%')
    .alignItems(HorizontalAlign.Start)
    .padding({ left: EDGE, right: EDGE, top: p.padding, bottom: p.padding })
    .onClick(() => this.open(v.opens))
  }

  /** In place of a list, the rest of the card: tapped, it opens the app. */
  @Builder
  note(v: CardView, note: string) {
    Stack() {
      Column() {
        this.noteText(v, note, v.light)
      }.opacity($r('app.float.in_light'))
      Column() {
        this.noteText(v, note, v.dark)
      }.opacity($r('app.float.in_dark'))
    }
    .width('100%')
    .layoutWeight(1)
  }

  /** The “一周” card below its header: the days, and the one picked's tasks, built afresh as another day is
   * picked, as the view is. */
  @Builder
  week(v: CardView, w: WeekView) {
    ForEach([this.dayOf(w)], (d: DayHead) => {
      Stack() {
        Column() {
          this.days(v, w.weeks[this.weekOf(w)], w.today, d.date, '', v.light, false)
        }.opacity($r('app.float.in_light'))
        Column() {
          this.days(v, w.weeks[this.weekOf(w)], w.today, d.date, '', v.dark, true)
        }.opacity($r('app.float.in_dark'))
      }
      .width('100%')
      this.dayList(v, this.listOf(w.lists, d.date))
    }, (d: DayHead) => d.date)
  }

  /** What a day picked lists, in the rest of the card. */
  @Builder
  dayList(v: CardView, d: DayList) {
    if (d.note !== undefined) {
      Stack() {
        Column() {
          this.dayTitle(v, d.title, false, v.light)
        }.opacity($r('app.float.in_light'))
        Column() {
          this.dayTitle(v, d.title, false, v.dark)
        }.opacity($r('app.float.in_dark'))
      }
      .width('100%')
      this.note(v, d.note)
    } else {
      this.groups(v, d.groups, d.more)
    }
  }

  @Builder
  noteText(v: CardView, note: string, t: Tone) {
    Text(note)
      .fontSize(14)
      .fontColor(t.secondary)
      .width('100%')
      .height('100%')
      .align(Alignment.TopStart)
      .padding({ left: EDGE, right: EDGE, top: 12 })
      .onClick(() => this.open(this.opensOf(v)))
  }

  /** A task, the `i`th in its group; one ticked off shown done while it is being completed. The circle, on a card with those,
   * completes it, but one that can't be done now or is only to view; the rest of the row opens it. */
  @Builder
  task(v: CardView, t: Tone, r: RowTone, row: TaskRow, i: number, dark: boolean) {
    Column() {
      if (i > 0) {
        Divider().strokeWidth(1).color(t.divider).margin({ left: row.circle ? EDGE + CIRCLE : EDGE, right: EDGE })
      }
      Row() {
        if (row.circle) {
          Stack() {
            this.circle(row.ticked, row.dashed, r.mark, r.onMark)
          }
          .width(EDGE + CIRCLE)
          .height('100%')
          .padding({ left: EDGE })
          .align(Alignment.Start)
          .onClick(() => {
            if (row.complete === undefined) {
              this.open(`nexttodo://task/${row.task}`);
            } else if (!row.ticked) {
              this.complete(row.complete);
            }
          })
        }
        Column() {
          Row() {
            Text(row.title)
              .fontSize(15 * v.scale)
              .fontColor(r.title)
              .decoration({ type: row.ticked ? TextDecorationType.LineThrough : TextDecorationType.None })
              .maxLines(row.lines)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .layoutWeight(1)
            if (row.step !== undefined) {
              Text(row.step).fontSize(12 * v.scale).fontColor(r.secondary).maxLines(1).margin({ left: 6 })
            }
            this.badges(v, row.badges, dark)
            if (row.beside !== undefined) {
              Text(row.beside).fontSize(12 * v.scale).fontColor(r.due).maxLines(1).margin({ left: 8 })
              if (row.late !== undefined) {
                this.late(v, r, row.late)
              }
            }
          }
          .width('100%')
          if (row.folder !== undefined || row.under !== undefined) {
            // When it is due whole, however long the folder.
            Row() {
              if (row.folder !== undefined) {
                Text(row.folder)
                  .fontSize(12 * v.scale)
                  .fontColor(r.secondary)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .flexShrink(1)
              }
              if (row.under !== undefined) {
                Text(row.folder === undefined ? row.under : ` · ${row.under}`).fontSize(12 * v.scale).fontColor(r.due).maxLines(1).flexShrink(0)
                if (row.late !== undefined) {
                  Blank()
                  this.late(v, r, row.late)
                }
              }
            }
            .width('100%')
          }
        }
        .layoutWeight(1)
        .height('100%')
        .justifyContent(FlexAlign.Center)
        .padding({ left: row.circle ? 0 : EDGE, right: EDGE })
        .onClick(() => this.open(`nexttodo://task/${row.task}`))
      }
      .width('100%')
      .height(row.high)
    }
  }

  /** `晚于后续`, after when a task is due. */
  @Builder
  late(v: CardView, r: RowTone, late: string) {
    Text(late).fontSize(12 * v.scale).fontColor(r.late).fontWeight(FontWeight.Medium).maxLines(1).margin({ left: 6 }).flexShrink(0)
  }

  /** A task's circle: filled and ticked while it is being completed; dashed for one that can't be. */
  @Builder
  circle(ticked: boolean, dashed: boolean, mark: string, onMark: string) {
    if (ticked) {
      Column().width(22).height(22).borderRadius(11).backgroundColor(mark)
      SymbolGlyph($r('sys.symbol.checkmark')).fontSize(14).fontColor([onMark])
    } else {
      Column().width(22).height(22).borderRadius(11).border({ width: 2, color: mark, style: dashed ? BorderStyle.Dashed : BorderStyle.Solid })
    }
  }

  /** A list's tasks in their groups, each under its title should it have one; then how many `more`
   * there are. */
  @Builder
  groups(v: CardView, groups: DayGroup[], more?: string) {
    List() {
      ForEach(groups, (day: DayGroup) => {
        if (day.title !== undefined) {
          ListItem() {
            Stack() {
              Column() {
                this.dayTitle(v, day.title, day.overdue, v.light)
              }.opacity($r('app.float.in_light'))
              Column() {
                this.dayTitle(v, day.title, day.overdue, v.dark)
              }.opacity($r('app.float.in_dark'))
            }
          }
        }
        ForEach(day.rows, (row: TaskRow, i: number) => {
          ListItem() {
            Stack() {
              Column() {
                this.task(v, v.light, row.light, row, i, false)
              }.opacity($r('app.float.in_light'))
              Column() {
                this.task(v, v.dark, row.dark, row, i, true)
              }.opacity($r('app.float.in_dark'))
            }
          }
        }, (row: TaskRow) => row.complete ?? `${row.task} ${row.beside ?? row.under}`)
      }, (day: DayGroup) => day.title ?? '')
      if (more !== undefined) {
        this.moreItem(v, more, groups[0]?.rows[0]?.circle ? EDGE + CIRCLE : EDGE, groups.length > 0)
      }
    }
    .width('100%')
    .layoutWeight(1)
    .scrollBar(BarState.Off)
    .edgeEffect(EdgeEffect.None)
  }

  /** `今天` over the tasks due today; `已逾期` in red. */
  @Builder
  dayTitle(v: CardView, title: string, overdue: boolean, t: Tone) {
    Text(title)
      .fontSize(12 * v.scale)
      .fontWeight(FontWeight.Bold)
      .fontColor(overdue ? t.overdue : t.primary)
      .maxLines(1)
      .width('100%')
      .padding({ left: EDGE, right: EDGE, top: 10 * v.scale, bottom: 2 })
      .onClick(() => this.open(this.opensOf(v)))
  }

  /** The badges plugins put after a task's title (docs/design/plugins/runtime.md), as the app's: each its text in its colour
   * on a faint ground of it; after a title taking the rest of its row, at its end. */
  @Builder
  badges(v: CardView, badges: BadgeView[], dark: boolean) {
    if (badges.length > 0) {
      Row() {
        ForEach(badges, (b: BadgeView) => {
          Text(b.text)
            .fontSize(12 * v.scale)
            .fontWeight(FontWeight.Medium)
            .fontColor(dark ? b.dark.text : b.light.text)
            .backgroundColor(dark ? b.dark.ground : b.light.ground)
            .borderRadius(5)
            .padding({ left: 6 * v.scale, right: 6 * v.scale, top: 1, bottom: 1 })
            .margin({ left: 6 })
            .maxLines(1)
            .flexShrink(0)
        }, (b: BadgeView, i: number) => `${i}`)
      }
    }
  }

  /** The seven days `heads` of the “一周” card, the day `picked` filled, or of the “时间轴” card, after the
   * hours' column, with their `month`: what day of the week, its number, 休 or 班, and a dot for each of up to three tasks due on
   * it. A day tapped is picked, or opens the time grid on it. */
  @Builder
  days(v: CardView, heads: DayHead[], today: string, picked: string, month: string, t: Tone, dark: boolean) {
    Row() {
      if (v.timeline !== undefined) {
        Column() {
          Text(month).fontSize(12 * v.scale).fontColor(t.secondary).maxLines(1)
        }
        .width(GUTTER * v.scale)
        .alignSelf(ItemAlign.Stretch)
        .alignItems(HorizontalAlign.End)
        .padding({ top: 2, right: 4 })
        .onClick(() => this.open(this.opensOf(v)))
      }
      ForEach(heads, (d: DayHead) => {
        Column() {
          Text(d.weekday).fontSize(12 * v.scale).fontColor(t.secondary).maxLines(1)
          Stack() {
            if (d.date === picked) {
              Column().width('100%').height('100%').borderRadius(10).backgroundColor(t.primary)
            }
            Column() {
              Text(d.number)
                .fontSize(15 * v.scale)
                .fontColor(d.date === picked ? t.onPrimary : d.date === today ? t.primary : t.text)
                .fontWeight(d.date === today ? FontWeight.Bold : FontWeight.Normal)
              Row({ space: 3 }) {
                ForEach((dark ? d.dark : d.light).dots, (dot: string) => {
                  Column().width(4).height(4).borderRadius(2).backgroundColor(d.date === picked ? t.onPrimary : dot)
                })
              }
              .height(7)
              .padding({ top: 3 })
            }
            if (d.holiday !== undefined) {
              Column() {
                Text(d.holiday)
                  .fontSize(8 * v.scale)
                  .fontWeight(FontWeight.Bold)
                  .fontColor(this.holidayOf(d, dark, d.date === picked)[1])
                  .backgroundColor(this.holidayOf(d, dark, d.date === picked)[0])
                  .borderRadius(8 * v.scale)
                  .padding({ left: 2.5 * v.scale, right: 2.5 * v.scale, top: 0.5, bottom: 0.5 })
              }
              .width('100%')
              .height('100%')
              .alignItems(HorizontalAlign.End)
              .padding({ top: 2, right: 2 })
            }
          }
          .width('100%')
          .height((v.week !== undefined ? 40 : 32) * v.scale)
          .margin({ top: 2 })
        }
        .layoutWeight(1)
        .padding(2)
        .onClick(() => {
          if (v.week !== undefined) {
            this.pick(v.week, d.date);
          } else {
            this.open(`nexttodo://calendar/time/${d.date}`);
          }
        })
      }, (d: DayHead) => d.date)
    }
    .width('100%')
    .padding({ left: 4, right: 4 })
  }

  /** The “时间轴” card below its header: the days of the week shown, and their hours, a row each; built afresh as another
   * is, as the view is. */
  @Builder
  timeline(v: CardView, tl: TimelineView) {
    ForEach([this.weekOf(tl)], (i: number) => {
      Stack() {
        Column() {
          this.days(v, tl.weeks[i], tl.today, '', tl.months[i], v.light, false)
        }.opacity($r('app.float.in_light'))
        Column() {
          this.days(v, tl.weeks[i], tl.today, '', tl.months[i], v.dark, true)
        }.opacity($r('app.float.in_dark'))
      }
      .width('100%')
      List() {
        ForEach(tl.rows[i], (r: TimeRow) => {
          ListItem() {
            Stack() {
              Column() {
                this.timeRow(v, tl.weeks[i], tl.today, r, v.light, false)
              }.opacity($r('app.float.in_light'))
              Column() {
                this.timeRow(v, tl.weeks[i], tl.today, r, v.dark, true)
              }.opacity($r('app.float.in_dark'))
            }
          }
        }, (r: TimeRow) => r.label)
      }
      .width('100%')
      .layoutWeight(1)
      .scrollBar(BarState.Off)
      .edgeEffect(EdgeEffect.None)
    }, (i: number) => `${i}`)
  }

  /** An hour, or what is due with no time: its label, which opens the time grid, as the title does; and a
   * cell for each day, empty to add to it, at the hour, or with the block of what is due then. */
  @Builder
  timeRow(v: CardView, days: DayHead[], today: string, r: TimeRow, t: Tone, dark: boolean) {
    Row() {
      Text(r.label)
        .fontSize(10 * v.scale)
        .fontColor(r.now ? t.primary : t.secondary)
        .fontWeight(r.now ? FontWeight.Bold : FontWeight.Normal)
        .maxLines(1)
        .textAlign(TextAlign.End)
        .width(GUTTER * v.scale)
        .height('100%')
        .align(Alignment.TopEnd)
        .padding({ right: 4, top: 2 })
        .onClick(() => this.open(this.opensOf(v)))
      ForEach(r.cells, (c: Block | null, i: number) => {
        Stack() {
          if (c !== null) {
            Text(c.text)
              .fontSize(10 * v.scale)
              .fontWeight(c.bold ? FontWeight.Bold : FontWeight.Medium)
              .fontColor((dark ? c.dark : c.light).text)
              .maxLines(c.lines)
              .textOverflow({ overflow: TextOverflow.Clip })
              .textAlign(TextAlign.Center)
              .width('100%')
              .height('100%')
              .padding({ left: 4, right: 4 })
              .borderRadius(6)
              .backgroundColor(c.outline ? Color.Transparent : (dark ? c.dark : c.light).ground)
              .border({ width: c.outline ? 1 : 0, color: (dark ? c.dark : c.light).ground })
              .margin(1)
          }
        }
        .layoutWeight(1)
        .height('100%')
        .backgroundColor(days[i].date === today ? t.todayColumn : Color.Transparent)
        .onClick(() => {
          const date = days[i].date;
          if (c === null) {
            this.open(`nexttodo://calendar/time/${date}?add` + (r.hour === undefined ? '' : `&at=${r.hour}`));
          } else {
            this.open(c.task === undefined ? `nexttodo://calendar/time/${date}` : `nexttodo://task/${c.task}`);
          }
        })
      }, (c: Block | null, i: number) => `${i}`)
    }
    .width('100%')
    .height((r.hour === undefined ? 22 : 40) * v.scale)
    .padding({ left: 4, right: 4 })
    .border({ width: { top: r.hour === undefined ? 0 : 1 }, color: t.divider })
  }

  /** The “月历” card below its header, or with its own: the month shown, built afresh as another is, as the
   * view is. */
  @Builder
  month(v: CardView, m: MonthView) {
    ForEach([this.shownOf(m)], (i: number) => {
      if (m.months.length > 1) {
        Stack() {
          Column() {
            this.monthHeader(v, m, i, v.light)
          }.opacity($r('app.float.in_light'))
          Column() {
            this.monthHeader(v, m, i, v.dark)
          }.opacity($r('app.float.in_dark'))
        }
        .width('100%')
        .height(38)
      }
      if (m.lists !== undefined) {
        this.dotMonth(v, m, m.months[i], m.lists)
      } else {
        Stack() {
          Column() {
            this.weeks(v, m, m.months[i], v.light, false)
          }.opacity($r('app.float.in_light'))
          Column() {
            this.weeks(v, m, m.months[i], v.dark, true)
          }.opacity($r('app.float.in_dark'))
        }
        .width('100%')
        .layoutWeight(1)
      }
    }, (i: number) => `${i}`)
  }

  /** The month without titles, and under it what is due on the day picked, built afresh as another is
   * (docs/android/widgets.md#不显示标题的月历). */
  @Builder
  dotMonth(v: CardView, m: MonthView, page: MonthPage, lists: DayLists) {
    ForEach([this.pickedOf(m)], (picked: string) => {
      Stack() {
        Column() {
          this.dotWeeks(v, m, page, picked, v.light, false)
        }.opacity($r('app.float.in_light'))
        Column() {
          this.dotWeeks(v, m, page, picked, v.dark, true)
        }.opacity($r('app.float.in_dark'))
      }
      .width('100%')
      this.dayList(v, this.listOf(lists, this.pickedOf(m)))
    }, (picked: string) => picked)
  }

  @Builder
  dotWeeks(v: CardView, m: MonthView, page: MonthPage, picked: string, t: Tone, dark: boolean) {
    Column() {
      this.weekdays(v, m, page, t)
      ForEach(page.weeks, (week: MonthWeek) => {
        Row() {
          ForEach(week.days, (d: MonthDay) => {
            this.dotDay(v, m, page, d, d.date === picked, t, dark)
          }, (d: MonthDay) => d.date)
        }
        .width('100%')
        .height(page.row)
      }, (week: MonthWeek) => week.days[0].date)
    }
    .width('100%')
  }

  /** A day of the month without titles: its number, what is written with it where there is room, its dots, and 休 or 班 in
   * its corner; a line around the one `picked`. A tap picks it. */
  @Builder
  dotDay(v: CardView, m: MonthView, page: MonthPage, d: MonthDay, picked: boolean, t: Tone, dark: boolean) {
    Stack({ alignContent: Alignment.Top }) {
      Column() {
        this.dayNumber(v, m, page, d, t, dark)
        if (d.text !== undefined) {
          Text(d.text)
            .fontSize(8 * v.scale)
            .fontColor((dark ? d.dark : d.light).text)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Clip })
            .height(11 * v.scale)
        }
        this.dayDots(d, dark)
      }
      .width('100%')
      if (d.holiday !== undefined) {
        Row() {
          this.holiday(v, d, dark)
        }
        .width('100%')
        .justifyContent(FlexAlign.End)
      }
    }
    .layoutWeight(1)
    .height('100%')
    .padding({ top: DAY_TOP })
    .margin({ left: 1, right: 1 })
    .clip(true)
    .borderRadius(8)
    .border({ width: 1.5, color: picked ? t.primary : Color.Transparent })
    .onClick(() => this.pick(m, d.date))
  }

  /** `‹ 11月 ›`, which turn through the months and open the calendar on it, `今天` back to this month from
   * another, red `逾期 3` when anything is, which opens it on today, and the buttons. */
  @Builder
  monthHeader(v: CardView, m: MonthView, i: number, t: Tone) {
    Row() {
      this.arrow(v, t, true, i > 0, $r('app.string.previous_month'), () => this.turn(m, i - 1))
      Text(m.months[i].title)
        .fontSize(17 * v.scale)
        .fontWeight(FontWeight.Bold)
        .fontColor(t.text)
        .maxLines(1)
        .height('100%')
        .onClick(() => this.open(this.calendarOf(m, m.months[i])))
      this.arrow(v, t, false, i < m.months.length - 1, $r('app.string.next_month'), () => this.turn(m, i + 1))
      if (i !== m.at) {
        this.toToday(v, t)
      }
      Text(m.overdue ?? '')
        .fontSize(12 * v.scale)
        .fontWeight(FontWeight.Medium)
        .fontColor(t.overdue)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Clip })
        .layoutWeight(1)
        .height('100%')
        .padding({ left: 4, right: 4 })
        .onClick(() => this.open(m.overdue !== undefined ? `nexttodo://calendar/month/${m.today}` : this.calendarOf(m, m.months[i])))
      if (v.refresh) {
        SymbolGlyph($r('sys.symbol.arrow_2_circlepath'))
          .fontSize(20)
          .fontColor([t.secondary])
          .height('100%')
          .padding({ left: 6, right: v.add ? 6 : EDGE })
          .onClick(() => postCardAction(this, { action: 'message', params: { refresh: true } }))
      }
      if (v.add) {
        SymbolGlyph($r('sys.symbol.plus'))
          .fontSize(22)
          .fontColor([t.secondary])
          .height('100%')
          .padding({ left: 6, right: EDGE })
          .onClick(() => this.open(`nexttodo://calendar/month/${this.pickedOf(m)}?add`))
      }
    }
    .width('100%')
    .height('100%')
    .padding({ top: 6, bottom: 2 })
  }

  /** The weekdays, then the month's weeks, a line above each. */
  @Builder
  weeks(v: CardView, m: MonthView, page: MonthPage, t: Tone, dark: boolean) {
    Column() {
      this.weekdays(v, m, page, t)
      ForEach(page.weeks, (week: MonthWeek) => {
        Stack({ alignContent: Alignment.TopStart }) {
          Row() {
            ForEach(week.days, (d: MonthDay) => {
              this.monthDay(v, m, page, d, t, dark)
            }, (d: MonthDay) => d.date)
          }
          .width('100%')
          .height('100%')
          ForEach(week.across, (s: AcrossBar) => {
            this.acrossBar(v, page, s, dark)
          }, (s: AcrossBar) => `${s.lane} ${s.a}`)
        }
        .width('100%')
        .layoutWeight(1)
        .border({ width: { top: 1 }, color: t.divider })
      }, (week: MonthWeek) => week.days[0].date)
    }
    .width('100%')
    .height('100%')
    .padding({ bottom: 4 })
  }

  @Builder
  weekdays(v: CardView, m: MonthView, page: MonthPage, t: Tone) {
    Row() {
      ForEach(m.weekdays, (w: string) => {
        Text(w).fontSize(11 * v.scale).fontColor(t.secondary).textAlign(TextAlign.Center).layoutWeight(1)
      }, (w: string) => w)
    }
    .width('100%')
    .height(14 * v.scale)
    .onClick(() => this.open(this.calendarOf(m, page)))
  }

  /** A day's number, today's in a disc. */
  @Builder
  dayNumber(v: CardView, m: MonthView, page: MonthPage, d: MonthDay, t: Tone, dark: boolean) {
    Text(d.number)
      .fontSize(12 * v.scale)
      .fontWeight(d.date === m.today ? FontWeight.Bold : FontWeight.Medium)
      .fontColor(d.date === m.today ? t.onPrimary : (dark ? d.dark : d.light).number)
      .backgroundColor(d.date === m.today ? t.primary : Color.Transparent)
      .borderRadius(12 * v.scale)
      .padding({ left: d.date === m.today ? (d.number.length < 2 ? 4.5 : 1.5) * v.scale : 0,
        right: d.date === m.today ? (d.number.length < 2 ? 4.5 : 1.5) * v.scale : 0 })
      .height(page.number)
  }

  /** 休 or 班, in its circle. */
  @Builder
  holiday(v: CardView, d: MonthDay, dark: boolean) {
    Text(d.holiday)
      .fontSize(8 * v.scale)
      .fontWeight(FontWeight.Bold)
      .fontColor(((dark ? d.dark : d.light).holiday ?? [])[1])
      .backgroundColor(((dark ? d.dark : d.light).holiday ?? [])[0])
      .borderRadius(8 * v.scale)
      .padding({ left: 2.5 * v.scale, right: 2.5 * v.scale, top: 0.5, bottom: 0.5 })
  }

  @Builder
  dayDots(d: MonthDay, dark: boolean) {
    if ((dark ? d.dark : d.light).dots.length > 0) {
      Row({ space: 3 }) {
        ForEach((dark ? d.dark : d.light).dots, (dot: string) => {
          Column().width(5).height(5).borderRadius(2.5).backgroundColor(dot)
        })
      }
      .padding({ top: 2 })
    }
  }

  /** A task across days, over the days of its week: from the first of them there to the last, as wide as they are, its
   * title from the left; rounded and a margin in where it starts or ends, square and to the edge where it goes on
   * from the week before or into the next. A tap goes through to the day under it, as in the app. */
  @Builder
  acrossBar(v: CardView, page: MonthPage, s: AcrossBar, dark: boolean) {
    Row() {
      Text(s.bar.text)
        .fontSize(10 * v.scale)
        .fontWeight(FontWeight.Medium)
        .fontColor((dark ? s.bar.dark : s.bar.light).text)
        .decoration({ type: s.bar.done ? TextDecorationType.LineThrough : TextDecorationType.None })
        .backgroundColor((dark ? s.bar.dark : s.bar.light).ground)
        .borderRadius({ topLeft: s.starts ? 4 : 0, bottomLeft: s.starts ? 4 : 0, topRight: s.ends ? 4 : 0, bottomRight: s.ends ? 4 : 0 })
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Clip })
        .width('100%')
        .height(page.lane)
        .padding({ left: 3, right: 3 })
        .hitTestBehavior(HitTestMode.None)
    }
    .position({ x: `${s.a / 7 * 100}%`, y: DAY_TOP + page.number + s.lane * page.lane })
    .width(`${(s.b - s.a + 1) / 7 * 100}%`)
    .padding({ left: s.starts ? 1 : 0, right: s.ends ? 1 : 0 })
    .hitTestBehavior(HitTestMode.None)
  }

  /** A day: its number, today's in a disc; what is written with it and 休 or 班; under the lanes it keeps for the
   * tasks across days, its titles, how many more, or dots. All of it opens the calendar on that day. */
  @Builder
  monthDay(v: CardView, m: MonthView, page: MonthPage, d: MonthDay, t: Tone, dark: boolean) {
    Column() {
      Row() {
        this.dayNumber(v, m, page, d, t, dark)
        Text(d.text ?? '')
          .fontSize(8 * v.scale)
          .fontColor((dark ? d.dark : d.light).text)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Clip })
          .layoutWeight(1)
          .padding({ left: 2 })
        if (d.holiday !== undefined) {
          this.holiday(v, d, dark)
        }
      }
      .width('100%')
      .height(page.number)
      .padding({ left: 2, right: 2 })
      .margin({ bottom: d.lanes * page.lane })
      ForEach(d.bars, (b: Bar, k: number) => {
        Text(b.text)
          .fontSize(10 * v.scale)
          .fontWeight(FontWeight.Medium)
          .fontColor((dark ? b.dark : b.light).text)
          .decoration({ type: b.done ? TextDecorationType.LineThrough : TextDecorationType.None })
          .backgroundColor((dark ? b.dark : b.light).ground)
          .borderRadius(4)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Clip })
          .width('100%')
          .height(page.lane)
          .padding({ left: 3, right: 3 })
      }, (b: Bar, k: number) => `${k}`)
      if (d.more !== undefined) {
        Text(d.more).fontSize(9 * v.scale).fontColor(t.secondary).maxLines(1).padding({ left: 3, top: 1 })
      }
      this.dayDots(d, dark)
    }
    .layoutWeight(1)
    .height('100%')
    .alignItems(HorizontalAlign.Start)
    .padding({ left: 1, right: 1, top: DAY_TOP })
    .clip(true)
    .backgroundColor(d.date === m.today ? t.todayColumn : Color.Transparent)
    .onClick(() => this.open(`nexttodo://calendar/month/${d.date}`))
  }

  /** Past the tasks listed, how many more there are, `indent` from the side, `divided` from them or not,
   * which opens the app. */
  @Builder
  moreItem(v: CardView, more: string, indent: number, divided: boolean) {
    ListItem() {
      Stack() {
        Column() {
          this.moreText(v, more, indent, divided, v.light)
        }.opacity($r('app.float.in_light'))
        Column() {
          this.moreText(v, more, indent, divided, v.dark)
        }.opacity($r('app.float.in_dark'))
      }
    }
  }

  @Builder
  moreText(v: CardView, more: string, indent: number, divided: boolean, t: Tone) {
    Column() {
      if (divided) {
        Divider().strokeWidth(1).color(t.divider).margin({ left: indent, right: EDGE })
      }
      Text(more)
        .fontSize(13 * v.scale)
        .fontColor(t.secondary)
        .maxLines(1)
        .width('100%')
        .height(34 * v.scale)
        .padding({ left: indent, right: EDGE })
    }
    .onClick(() => this.open(this.opensOf(v)))
  }

  @Builder
  told(v: CardView, told: string, t: Tone) {
    Text(told)
      .fontSize(12)
      .fontColor(t.secondary)
      .maxLines(2)
      .width('100%')
      .padding({ left: EDGE, right: EDGE, top: 4, bottom: 8 })
      .onClick(() => this.open(this.opensOf(v)))
  }
}
