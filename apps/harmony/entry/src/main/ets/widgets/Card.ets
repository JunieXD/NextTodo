import { CardView, DayGroup, DueRow, DueTone, RowTone, TaskRow, Tone } from './View';

/** How far the content keeps from the card's sides, and from its top. */
const EDGE = 14;
const TOP = 10;

/** Where the title starts: the circle, and the space after it. */
const CIRCLE = 36;

let storage = new LocalStorage();

/** The page of the cards of every kind (docs/harmonyos.md#小组件): it draws what the app's process or the
 * extension worked out. Each part is drawn in the light colours and in the dark ones, the two over each
 * other, each as opaque as `in_light` and `in_dark` say, which the system has as it is light or dark: nothing
 * may be running to draw the card again as it turns. They do the same when tapped, the one on top taking the
 * tap. */
@Entry(storage)
@Component
struct Card {
  @LocalStorageProp('view') view: string = '';

  /** Opens the app at `url`, `nexttodo://…`, as it opens links. */
  open(url: string): void {
    postCardAction(this, { action: 'router', abilityName: 'EntryAbility', params: { url: url } });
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
        if (v.title !== undefined || v.refresh || v.add) {
          Stack() {
            Column() {
              this.header(v, v.light)
            }.opacity($r('app.float.in_light'))
            Column() {
              this.header(v, v.dark)
            }.opacity($r('app.float.in_dark'))
          }
          .width('100%')
          .height(v.title !== undefined ? 46 : 36)
        } else {
          Blank().width('100%').height(TOP).onClick(() => this.open(v.opens))
        }
        if (v.note !== undefined) {
          Stack() {
            Column() {
              this.note(v, v.note, v.light)
            }.opacity($r('app.float.in_light'))
            Column() {
              this.note(v, v.note, v.dark)
            }.opacity($r('app.float.in_dark'))
          }
          .width('100%')
          .layoutWeight(1)
        } else {
          List() {
            ForEach(v.rows ?? [], (row: TaskRow, i: number) => {
              ListItem() {
                Stack() {
                  Column() {
                    this.task(v, v.light, row.light, row, i)
                  }.opacity($r('app.float.in_light'))
                  Column() {
                    this.task(v, v.dark, row.dark, row, i)
                  }.opacity($r('app.float.in_dark'))
                }
              }
            }, (row: TaskRow) => row.complete)
            ForEach(v.days ?? [], (day: DayGroup) => {
              ListItem() {
                Stack() {
                  Column() {
                    this.dayTitle(v, day, v.light)
                  }.opacity($r('app.float.in_light'))
                  Column() {
                    this.dayTitle(v, day, v.dark)
                  }.opacity($r('app.float.in_dark'))
                }
              }
              ForEach(day.rows, (row: DueRow, i: number) => {
                ListItem() {
                  Stack() {
                    Column() {
                      this.due(v, v.light, row.light, row, i)
                    }.opacity($r('app.float.in_light'))
                    Column() {
                      this.due(v, v.dark, row.dark, row, i)
                    }.opacity($r('app.float.in_dark'))
                  }
                }
              }, (row: DueRow) => `${row.task} ${row.later !== undefined}`)
            }, (day: DayGroup) => day.title)
            if (v.more !== undefined) {
              ListItem() {
                Stack() {
                  Column() {
                    this.moreRow(v, v.light)
                  }.opacity($r('app.float.in_light'))
                  Column() {
                    this.moreRow(v, v.dark)
                  }.opacity($r('app.float.in_dark'))
                }
              }
            }
          }
          .width('100%')
          .layoutWeight(1)
          .scrollBar(BarState.Off)
          .edgeEffect(EdgeEffect.None)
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

  @Builder
  header(v: CardView, t: Tone) {
    Row() {
      Text(v.title ?? '')
        .fontSize(17 * v.scale)
        .fontWeight(FontWeight.Bold)
        .fontColor(t.text)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .layoutWeight(1)
        .height('100%')
        .padding({ left: EDGE })
        .onClick(() => this.open(v.opens))
      if (v.refresh) {
        SymbolGlyph($r('sys.symbol.arrow_clockwise'))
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
          .onClick(() => this.open('nexttodo://page/?add'))
      }
    }
    .width('100%')
    .height('100%')
    .padding({ top: v.title !== undefined ? TOP : 0 })
  }

  /** In place of the list: tapped, it opens the app. */
  @Builder
  note(v: CardView, note: string, t: Tone) {
    Text(note)
      .fontSize(14)
      .fontColor(t.secondary)
      .width('100%')
      .height('100%')
      .align(Alignment.TopStart)
      .padding({ left: EDGE, right: EDGE, top: 12 })
      .onClick(() => this.open(v.opens))
  }

  /** A task the “接下来” card lists, the `i`th; one ticked off shown done while it is being completed. The
   * circle completes it; the rest of the row opens it. */
  @Builder
  task(v: CardView, t: Tone, r: RowTone, row: TaskRow, i: number) {
    Column() {
      if (i > 0) {
        Divider().strokeWidth(1).color(t.divider).margin({ left: EDGE + CIRCLE, right: EDGE })
      }
      Row() {
        Stack() {
          if (row.ticked) {
            Column().width(22).height(22).borderRadius(11).backgroundColor(r.mark)
            SymbolGlyph($r('sys.symbol.checkmark')).fontSize(14).fontColor([r.onMark])
          } else {
            Column().width(22).height(22).borderRadius(11).border({ width: 2, color: r.mark })
          }
        }
        .width(EDGE + CIRCLE)
        .height('100%')
        .padding({ left: EDGE })
        .align(Alignment.Start)
        .onClick(() => {
          if (!row.ticked) {
            postCardAction(this, { action: 'call', abilityName: 'EntryAbility', params: { method: 'complete', complete: row.complete } });
          }
        })
        Column() {
          Row() {
            Text(row.title)
              .fontSize(15 * v.scale)
              .fontColor(row.ticked ? t.done : t.text)
              .decoration({ type: row.ticked ? TextDecorationType.LineThrough : TextDecorationType.None })
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .layoutWeight(1)
            if (row.step !== undefined && !v.narrow) {
              Text(row.step).fontSize(12 * v.scale).fontColor(t.secondary).maxLines(1).margin({ left: 6 })
            }
            if (v.oneLine && !v.narrow && row.meta !== '') {
              Text(row.meta).fontSize(12 * v.scale).fontColor(r.meta).maxLines(1).margin({ left: 8 })
            }
            if (v.oneLine && !v.narrow && row.late !== undefined) {
              Text(row.late).fontSize(12 * v.scale).fontColor(r.late).fontWeight(FontWeight.Medium).maxLines(1).margin({ left: 6 })
            }
          }
          .width('100%')
          if (!v.oneLine && (row.meta !== '' || row.late !== undefined)) {
            Row() {
              Text(row.meta)
                .fontSize(12 * v.scale)
                .fontColor(r.meta)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .layoutWeight(1)
              if (row.late !== undefined && !v.narrow) {
                Text(row.late).fontSize(12 * v.scale).fontColor(r.late).fontWeight(FontWeight.Medium).maxLines(1).margin({ left: 6 })
              }
            }
            .width('100%')
            .margin({ top: 2 })
          }
        }
        .layoutWeight(1)
        .height('100%')
        .justifyContent(FlexAlign.Center)
        .padding({ right: EDGE })
        .onClick(() => this.open(`nexttodo://task/${row.task}`))
      }
      .width('100%')
      .height((v.oneLine ? 34 : 50) * v.scale)
    }
  }

  /** `今天` over the tasks due today; `已逾期` in red. */
  @Builder
  dayTitle(v: CardView, day: DayGroup, t: Tone) {
    Text(day.title)
      .fontSize(12 * v.scale)
      .fontWeight(FontWeight.Bold)
      .fontColor(day.overdue ? t.overdue : t.secondary)
      .maxLines(1)
      .width('100%')
      .padding({ left: EDGE, right: EDGE, top: 10 * v.scale, bottom: 2 })
      .onClick(() => this.open(v.opens))
  }

  /** A task due on its day, the `i`th of it, and when; it opens the task, the line above it too. */
  @Builder
  due(v: CardView, t: Tone, r: DueTone, row: DueRow, i: number) {
    Column() {
      if (i > 0) {
        Divider().strokeWidth(1).color(t.divider)
      }
      Row() {
        Text(row.title).fontSize(15 * v.scale).fontColor(r.text).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
        if (row.later !== undefined && !v.narrow) {
          Text(row.later).fontSize(12 * v.scale).fontColor(r.secondary).maxLines(1).margin({ left: 6 })
        }
        if (row.time !== undefined && !v.narrow) {
          Text(row.time).fontSize(12 * v.scale).fontColor(r.time).maxLines(1).margin({ left: 8 })
        }
      }
      .width('100%')
      .margin({ top: (v.oneLine ? 6 : 8) * v.scale, bottom: row.folder === undefined ? (v.oneLine ? 6 : 8) * v.scale : 0 })
      if (row.folder !== undefined) {
        Text(row.folder).fontSize(12 * v.scale).fontColor(r.secondary).maxLines(1).width('100%').margin({ bottom: 8 * v.scale })
      }
    }
    .width('100%')
    .padding({ left: EDGE, right: EDGE })
    .onClick(() => this.open(`nexttodo://task/${row.task}`))
  }

  /** Past the tasks listed, how many more there are, which opens the app. */
  @Builder
  moreRow(v: CardView, t: Tone) {
    Column() {
      if (v.rows !== undefined && v.rows.length > 0) {
        Divider().strokeWidth(1).color(t.divider).margin({ left: EDGE + CIRCLE, right: EDGE })
      }
      Text(v.more)
        .fontSize(13 * v.scale)
        .fontColor(t.secondary)
        .maxLines(1)
        .width('100%')
        .height(34 * v.scale)
        .padding({ left: v.rows !== undefined ? EDGE + CIRCLE : EDGE, right: EDGE })
    }
    .onClick(() => this.open(v.opens))
  }

  @Builder
  told(v: CardView, told: string, t: Tone) {
    Text(told)
      .fontSize(12)
      .fontColor(t.secondary)
      .maxLines(2)
      .width('100%')
      .padding({ left: EDGE, right: EDGE, top: 4, bottom: 8 })
      .onClick(() => this.open(v.opens))
  }
}
