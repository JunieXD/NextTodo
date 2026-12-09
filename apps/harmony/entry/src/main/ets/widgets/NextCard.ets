import { NextView, TaskRow, Tone } from './View';

/** How far the content keeps from the card's sides, and from its top. */
const EDGE = 14;
const TOP = 10;

/** Where the title starts: the circle, and the space after it. */
const CIRCLE = 36;

let storage = new LocalStorage();

/** The “接下来” card (docs/harmonyos.md#小组件): it draws what the app's process or the extension worked out.
 * Each part is drawn in the light colours and in the dark ones, the two over each other, each as opaque as
 * `in_light` and `in_dark` say, which the system has as it is light or dark: nothing may be running to draw
 * the card again as it turns. They do the same when tapped, the one on top taking the tap. */
@Entry(storage)
@Component
struct NextCard {
  @LocalStorageProp('view') view: string = '';

  /** Opens the app at `url`, `nexttodo://…`, as it opens links. */
  open(url: string): void {
    postCardAction(this, { action: 'router', abilityName: 'EntryAbility', params: { url: url } });
  }

  // Built afresh each time the view changes, keyed by it: a builder's arguments are taken once.
  build() {
    Stack() {
      ForEach(this.view === '' ? [] : [this.view], (view: string) => {
        this.card(JSON.parse(view) as NextView)
      }, (view: string) => view)
    }
    .width('100%')
    .height('100%')
  }

  @Builder
  card(v: NextView) {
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
          Blank().width('100%').height(TOP).onClick(() => this.open('nexttodo://home'))
        }
        if (v.note !== undefined) {
          Stack() {
            Column() {
              this.note(v.note, v.light)
            }.opacity($r('app.float.in_light'))
            Column() {
              this.note(v.note, v.dark)
            }.opacity($r('app.float.in_dark'))
          }
          .width('100%')
          .layoutWeight(1)
        } else {
          List() {
            ForEach(v.rows, (row: TaskRow, i: number) => {
              ListItem() {
                Stack() {
                  Column() {
                    this.task(v, v.light, row, i)
                  }.opacity($r('app.float.in_light'))
                  Column() {
                    this.task(v, v.dark, row, i)
                  }.opacity($r('app.float.in_dark'))
                }
              }
            }, (row: TaskRow) => row.complete)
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
              this.told(v.told, v.light)
            }.opacity($r('app.float.in_light'))
            Column() {
              this.told(v.told, v.dark)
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
  header(v: NextView, t: Tone) {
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
        .onClick(() => this.open('nexttodo://home'))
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
  note(note: string, t: Tone) {
    Text(note)
      .fontSize(14)
      .fontColor(t.secondary)
      .width('100%')
      .height('100%')
      .align(Alignment.TopStart)
      .padding({ left: EDGE, right: EDGE, top: 12 })
      .onClick(() => this.open('nexttodo://home'))
  }

  /** A task, the `i`th; one ticked off shown done while it is being completed. The circle completes it; the
   * rest of the row opens it. */
  @Builder
  task(v: NextView, t: Tone, row: TaskRow, i: number) {
    Column() {
      if (i > 0) {
        Divider().strokeWidth(1).color(t.divider).margin({ left: EDGE + CIRCLE, right: EDGE })
      }
      Row() {
        Stack() {
          if (row.ticked) {
            Column().width(22).height(22).borderRadius(11).backgroundColor(t.rows[i].mark)
            SymbolGlyph($r('sys.symbol.checkmark')).fontSize(14).fontColor([t.rows[i].onMark])
          } else {
            Column().width(22).height(22).borderRadius(11).border({ width: 2, color: t.rows[i].mark })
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
              Text(row.meta).fontSize(12 * v.scale).fontColor(t.rows[i].meta).maxLines(1).margin({ left: 8 })
            }
            if (v.oneLine && !v.narrow && row.late !== undefined) {
              Text(row.late).fontSize(12 * v.scale).fontColor(t.rows[i].late).fontWeight(FontWeight.Medium).maxLines(1).margin({ left: 6 })
            }
          }
          .width('100%')
          if (!v.oneLine && (row.meta !== '' || row.late !== undefined)) {
            Row() {
              Text(row.meta)
                .fontSize(12 * v.scale)
                .fontColor(t.rows[i].meta)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .layoutWeight(1)
              if (row.late !== undefined && !v.narrow) {
                Text(row.late).fontSize(12 * v.scale).fontColor(t.rows[i].late).fontWeight(FontWeight.Medium).maxLines(1).margin({ left: 6 })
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

  /** Past the tasks listed, how many more there are, which opens the app. */
  @Builder
  moreRow(v: NextView, t: Tone) {
    Column() {
      if (v.rows.length > 0) {
        Divider().strokeWidth(1).color(t.divider).margin({ left: EDGE + CIRCLE, right: EDGE })
      }
      Text(v.more)
        .fontSize(13 * v.scale)
        .fontColor(t.secondary)
        .maxLines(1)
        .width('100%')
        .height(34 * v.scale)
        .padding({ left: EDGE + CIRCLE, right: EDGE })
    }
    .onClick(() => this.open('nexttodo://home'))
  }

  @Builder
  told(told: string, t: Tone) {
    Text(told)
      .fontSize(12)
      .fontColor(t.secondary)
      .maxLines(2)
      .width('100%')
      .padding({ left: EDGE, right: EDGE, top: 4, bottom: 8 })
      .onClick(() => this.open('nexttodo://home'))
  }
}
