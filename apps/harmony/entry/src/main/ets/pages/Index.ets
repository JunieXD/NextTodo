import { Want } from '@kit.AbilityKit';
import { webview } from '@kit.ArkWeb';
import { Bridge } from '../bridge/Bridge';
import { ORIGIN, servePages } from '../shell/Pages';
import { Shell } from '../shell/Shell';

/** Opens `url`, which is not the app's, in the browser: the page stays. */
function openOutside(url: string): boolean {
  if (url.startsWith(`${ORIGIN}/`) || url.startsWith('about:')) {
    return false;
  }
  const want: Want = { action: 'ohos.want.action.viewData', entities: ['entity.system.browsable'], uri: url };
  Shell.context.startAbility(want);
  return true;
}

/** The web app, as on Android and iOS (docs/harmonyos.md#和网页端的桥). */
@Entry
@Component
struct Index {
  private controller: webview.WebviewController = new webview.WebviewController();
  private bridge: Bridge = new Bridge();

  aboutToAppear(): void {
    // Chrome's DevTools reach debug builds' pages (docs/harmonyos.md#测试).
    webview.WebviewController.setWebDebuggingAccess(Shell.context.applicationInfo.debug);
  }

  build() {
    Stack() {
      Web({ src: `${ORIGIN}/`, controller: this.controller })
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .databaseAccess(true)
        .fileAccess(false)
        // Local mode's server is at http://127.0.0.1.
        .mixedMode(MixedMode.All)
        .keyboardAvoidMode(WebKeyboardAvoidMode.RESIZE_CONTENT)
        .javaScriptProxy({
          object: this.bridge,
          name: 'NextTodoHarmony',
          methodList: [],
          asyncMethodList: ['call'],
          controller: this.controller,
        })
        // Before the page at `src` loads.
        .onControllerAttached(() => {
          Shell.attach(this.controller);
          servePages(this.controller);
        })
        .onPageBegin(() => Shell.loading())
        .onPageEnd(() => Shell.writeInsets())
        .onLoadIntercept((event) => openOutside(event.data.getRequestUrl()))
        .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
        .width('100%')
        .height('100%')
    }
  }

  /** The page goes back itself, or leaves the app (`App.minimizeApp`). */
  onBackPress(): boolean {
    Shell.emit('backButton');
    return true;
  }
}
